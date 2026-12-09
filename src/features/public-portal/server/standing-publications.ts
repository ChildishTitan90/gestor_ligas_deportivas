import 'server-only';
import {Prisma} from '@prisma/client';
import {z} from 'zod';
import {getPrisma} from '@/server/db/prisma';
import {assertPermission,AuthorizationError} from '@/server/auth/authorization';
import {isTransactionConflict} from '@/server/db/transaction-conflict';
import {projectStandingsForActorInTransaction,prepareStandingForPublicationInTransaction,refreshPublishedStandingsInTransaction} from '@/features/standings/server/service';
import type {StandingPublicationState} from '@/features/standings/types';
import {assertPortalAuthority,portalGrants,portalGrantCoversLeague} from './portal-access';
import {publicationSourceMatches} from './publication-versions';

const command=z.strictObject({groupId:z.uuid(),matchdayId:z.uuid(),fingerprint:z.string().regex(/^[a-f0-9]{64}$/),action:z.enum(['prepare','approve-publish','publish'])});
type Tx=Prisma.TransactionClient;

export async function standingPublicationState(tx:Tx,actorId:string,scope:{leagueId:string;seasonId:string;groupId:string;matchdayId:string},fingerprint:string,preliminary:boolean):Promise<StandingPublicationState> {
  const grants=await portalGrants(tx,actorId);
  const rows=await tx.publications.findMany({where:{type:'STANDINGS',status:{in:['DRAFT','REVIEW','PUBLISHED']},league_id:scope.leagueId,season_id:scope.seasonId,standing_versions:{group_id:scope.groupId,matchday_id:scope.matchdayId,input_fingerprint:fingerprint}},orderBy:{created_at:'desc'},take:1,select:{status:true,created_by:true,users_publications_created_byTousers:{select:{person_id:true}}}});
  const actor=await tx.users.findUniqueOrThrow({where:{id:actorId},select:{person_id:true}});
  const active=await tx.publications.findFirst({where:{type:'STANDINGS',status:'PUBLISHED',league_id:scope.leagueId,season_id:scope.seasonId,standing_versions:{group_id:scope.groupId}},select:{status:true,created_by:true,users_publications_created_byTousers:{select:{person_id:true}}}});
  const row=active??rows[0];
  const differentPublisherRequired=!!row && row.users_publications_created_byTousers.person_id===actor.person_id;
  const can=(action:'CREATE'|'APPROVE'|'PUBLISH')=>grants.some(g=>portalGrantCoversLeague(g,scope.leagueId,action));
  return {groupId:scope.groupId,matchdayId:scope.matchdayId,fingerprint,status:row?.status as StandingPublicationState['status'] ?? null,canPrepare:can('CREATE'),canApprovePublish:can('APPROVE')&&can('PUBLISH'),canPublish:can('PUBLISH'),differentPublisherRequired,preliminary};
}

export async function changeStandingPublication(actorId:string,input:unknown) {
  const parsed=command.parse(input);
  for(let attempt=0;;attempt++){
    try{return await getPrisma().$transaction(tx=>changeStandingPublicationInTransaction(tx,actorId,parsed),{isolationLevel:'Serializable',timeout:60000});}
    catch(error){if(attempt>=3||!isTransactionConflict(error))throw error;}
  }
}

export async function changeStandingPublicationInTransaction(tx:Tx,actorId:string,input:z.infer<typeof command>) {
  const [isolation]=await tx.$queryRaw<{level:string}[]>`SELECT current_setting('transaction_isolation') AS level`;
  if(isolation.level!=='serializable')throw Error('STANDINGS_SERIALIZABLE_REQUIRED');
  const parsed=command.parse(input);
  const group=await tx.groups.findUniqueOrThrow({where:{id:parsed.groupId},select:{season_id:true,name:true,season_categories:{select:{categories:{select:{name:true}}}}}});
  const season=await tx.seasons.findUniqueOrThrow({where:{id:group.season_id},select:{league_id:true,status:true}});
  const scope={leagueId:season.league_id,seasonId:group.season_id};
  if(season.status==='CLOSED')throw Error('CLOSED_SEASON');
  // Mismo bloqueo que la materialización y los cierres/correcciones oficiales.
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtextextended(${parsed.groupId},29))::text`;
  const projection=await projectStandingsForActorInTransaction(tx,actorId,{groupId:parsed.groupId,matchdayId:parsed.matchdayId});
  if(projection.fingerprint!==parsed.fingerprint)throw Error('STANDING_SOURCE_CHANGED');
  const day=await tx.matchdays.findUniqueOrThrow({where:{id:parsed.matchdayId},select:{season_id:true,number:true}});
  if(day.season_id!==group.season_id)throw new AuthorizationError();
  const versions=await tx.standing_versions.findMany({where:{group_id:parsed.groupId,matchday_id:parsed.matchdayId,input_fingerprint:parsed.fingerprint},orderBy:{version_number:'desc'},take:1,select:{id:true}});
  let versionId=versions[0]?.id;
  await assertPortalAuthority(tx,actorId,parsed.action==='prepare'?'CREATE':parsed.action==='approve-publish'?'APPROVE':'PUBLISH',scope);
  if(parsed.action==='approve-publish'){
    await assertPermission(tx,actorId,{module:'competitions',action:'APPROVE',context:scope});
    await assertPortalAuthority(tx,actorId,'PUBLISH',scope);
  }
  if(parsed.action==='prepare')versionId=(await prepareStandingForPublicationInTransaction(tx,actorId,{groupId:parsed.groupId,matchdayId:parsed.matchdayId})).id;
  if(!versionId)throw Error('STANDING_PREPARATION_REQUIRED');
  const teams=await tx.season_teams.findMany({where:{id:{in:projection.rows.map(row=>row.teamId)},season_id:group.season_id,group_id:parsed.groupId},select:{id:true,teams:{select:{name:true}}}});
  const names=new Map(teams.map(team=>[team.id,team.teams.name]));
  if(names.size!==projection.rows.length)throw Error('STANDING_SOURCE_CHANGED');
  const preliminary=projection.rows.some(row=>row.rank===null);
  const snapshot={formatVersion:1,source:{standingVersionId:versionId},preliminary,context:{groupId:parsed.groupId,category:group.season_categories.categories.name,group:group.name,matchday:day.number},standings:projection.rows.map(row=>({position:row.rank,team:names.get(row.teamId)!,pj:row.played,pg:row.won,pe:row.drawn,pp:row.lost,gf:row.scoreFor,gc:row.scoreAgainst,dg:row.difference,points:row.points}))};
  const current=await tx.publications.findFirst({where:{type:'STANDINGS',standing_version_id:versionId,status:{in:['DRAFT','REVIEW','PUBLISHED']}},orderBy:{created_at:'desc'},select:{id:true,status:true,source_ref:true,public_data:true,created_by:true,reviewed_by:true}});
  if(parsed.action==='prepare'){
    if(current)return current.id;
    await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason','Preparar clasificación del corte seleccionado para publicación',true)`;
    await tx.publications.updateMany({where:{type:'STANDINGS',status:{in:['DRAFT','REVIEW']},standing_versions:{group_id:parsed.groupId,matchday_id:parsed.matchdayId}},data:{status:'WITHDRAWN'}});
    return (await tx.publications.create({data:{league_id:scope.leagueId,season_id:scope.seasonId,standing_version_id:versionId,type:'STANDINGS',status:'DRAFT',public_data:snapshot,source_ref:snapshot.source,created_by:actorId},select:{id:true}})).id;
  }
  if(!current)throw Error('STANDING_PREPARATION_REQUIRED');
  if(!publicationSourceMatches(current.source_ref,current.public_data,snapshot))throw Error('STANDING_SOURCE_CHANGED');
  if(current.status==='PUBLISHED')return current.id;
  const people=await tx.users.findMany({where:{id:{in:[actorId,current.created_by]}},select:{person_id:true}});
  if(people.length!==2||people[0].person_id===people[1].person_id)throw Error('STANDING_DIFFERENT_PUBLISHER_REQUIRED');
  await tx.$queryRaw`SELECT set_config('app.user_id',${actorId},true),set_config('app.reason','Aprobar y publicar clasificación oficial del corte seleccionado',true)`;
  if(parsed.action==='approve-publish'){
    // La aprobación de difusión no inventa un desempate. El trigger conserva
    // CALCULATED mientras haya posiciones pendientes; el portal lo etiqueta.
    if(!preliminary)await tx.standing_versions.update({where:{id:versionId},data:{status:'VALIDATED',validated_by:actorId},select:{id:true}});
    await tx.publications.update({where:{id:current.id},data:{status:'REVIEW',reviewed_by:actorId},select:{id:true}});
  }else if(current.status!=='REVIEW'||!current.reviewed_by)throw Error('STANDING_APPROVAL_REQUIRED');
  const version=await tx.standing_versions.findUniqueOrThrow({where:{id:versionId},select:{status:true,validated_by:true}});
  if(preliminary ? version.status!=='CALCULATED' : version.status!=='VALIDATED'||!version.validated_by)throw Error('STANDING_APPROVAL_REQUIRED');
  const previous=await tx.publications.findFirst({where:{type:'STANDINGS',published_at:{not:null},standing_versions:{group_id:parsed.groupId}},orderBy:{published_at:'desc'},select:{id:true}});
  await tx.publications.updateMany({where:{type:'STANDINGS',status:'PUBLISHED',standing_versions:{group_id:parsed.groupId}},data:{status:'WITHDRAWN'}});
  await tx.publications.update({where:{id:current.id},data:{status:'PUBLISHED',published_by:actorId,published_at:new Date(),previous_publication_id:previous?.id ?? null},select:{id:true}});
  await refreshPublishedStandingsInTransaction(tx,actorId,parsed.groupId);
  return current.id;
}

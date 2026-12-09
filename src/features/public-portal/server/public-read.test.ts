import assert from "node:assert/strict";
import test from "node:test";
import { readPublicFootballFrom } from "./public-read";
import { venueForOfficialResult } from "./match-publications";

const uuid = (number: number) => `00000000-0000-4000-8000-${String(number).padStart(12, "0")}`;

test("el filtro de liga se aplica antes del límite global de publicaciones", async () => {
  const wantedLeague = uuid(1), otherLeague = uuid(2), matchId = uuid(3);
  const source = { matchVersion: 1, proposalId: uuid(4), proposalVersion: 1 };
  const target = { id: uuid(5), type: "SCHEDULE", league_id: wantedLeague, season_id: uuid(6), match_id: matchId,
    source_ref: source, published_at: new Date("2025-01-01T00:00:00Z"), leagues: { name: "Liga solicitada" },
    seasons: { name: "Temporada", sports: { code: "SOCCER" } },
    public_data: { formatVersion: 1, source, policy: { venue: false }, match: { id: matchId, category: "Libre", round: "Jornada 1", home: "Local", away: "Visitante", date: null, venue: null, status: "Pendiente" } } };
  const newer = Array.from({ length: 401 }, (_, index) => ({ ...target, id: uuid(index + 100), league_id: otherLeague,
    published_at: new Date("2026-01-01T00:00:00Z") }));
  const all = [...newer, target];
  const db = { publications: {
    findMany: async ({ where, take }: { where: { league_id?: string; seasons?: unknown }; take: number }) => {
      assert.deepEqual(where.seasons, { sports: { code: "SOCCER" } });
      return all.filter(row => !where.league_id || row.league_id === where.league_id).slice(0, take);
    },
    findFirst: async () => null,
  } } as unknown as Parameters<typeof readPublicFootballFrom>[0];
  const result = await readPublicFootballFrom(db, wantedLeague);
  assert.equal(result.kind, "published");
  if (result.kind === "published") assert.deepEqual(result.data.matches.map(match => match.id), [matchId]);
});

test("el resultado oficial conserva la cancha oculta por la programación aprobada", () => {
  assert.equal(venueForOfficialResult("Cancha Central", { policy: { venue: false } }), null);
  assert.equal(venueForOfficialResult("Cancha Central", { policy: { venue: true } }), "Cancha Central");
  assert.equal(venueForOfficialResult("Cancha Central", null), "Cancha Central");
});

test('tabla sin partidos publicados: conserva posiciones pendientes y exige validación',async()=>{
  const source={standingVersionId:uuid(70)};
  const row={id:uuid(71),type:'STANDINGS',league_id:uuid(72),season_id:uuid(73),match_id:null,standing_version_id:source.standingVersionId,standing_versions:{status:'VALIDATED'},source_ref:source,published_at:new Date(),leagues:{name:'Liga sintética'},seasons:{name:'Temporada',sports:{code:'SOCCER'}},public_data:{formatVersion:1,source,context:{groupId:uuid(74),category:'Libre',group:'General',matchday:1},standings:[{position:null,team:'Equipo sin partidos',pj:0,pg:0,pe:0,pp:0,gf:0,gc:0,dg:0,points:0}]}};
  const db={publications:{findMany:async()=>[row],findFirst:async()=>row}} as unknown as Parameters<typeof readPublicFootballFrom>[0];
  const data=await readPublicFootballFrom(db,uuid(72));
  assert.equal(data.kind,'published');
  if(data.kind==='published'){
    assert.equal(data.data.matches.length,0);
    assert.equal(data.data.standings[0].position,null);
    assert.equal(data.data.standingsLabel,'Libre · General · Jornada 1');
  }
  row.standing_versions.status='CALCULATED';
  assert.deepEqual(await readPublicFootballFrom(db,uuid(72)),{kind:'empty'});
  Object.assign(row.public_data,{automatic:true});
  assert.equal((await readPublicFootballFrom(db,uuid(72))).kind,'published','La autorización continua admite el cálculo derivado oficial');
  Object.assign(row.public_data,{automatic:false});
  Object.assign(row.public_data,{preliminary:true});
  const preliminary=await readPublicFootballFrom(db,uuid(72));
  assert.equal(preliminary.kind,'published');
  if(preliminary.kind==='published')assert.equal(preliminary.data.standingsPreliminary,true);
});

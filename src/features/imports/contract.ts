/** PDGLD-171: propuesta de mapeo; «lista» nunca significa registro válido o aplicado. */
export const entities = {
  clubs: { label: 'Clubes', identity: 'Folio de club', fields: [{key:'reference',label:'Folio de club',required:true},{key:'name',label:'Nombre del club',required:true}] },
  teams: { label: 'Equipos', identity: 'Folio de equipo + referencia de club', fields: [{key:'reference',label:'Folio de equipo',required:true},{key:'name',label:'Nombre del equipo',required:true},{key:'club',label:'Folio de club',required:true}] },
  players: { label: 'Jugadores', identity: 'CURP + contexto de inscripción', fields: [{key:'reference',label:'CURP',required:true},{key:'name',label:'Nombre(s)',required:true},{key:'surname',label:'Primer apellido',required:true},{key:'birthDate',label:'Nacimiento (AAAA-MM-DD)',required:true},{key:'team',label:'Folio de equipo',required:true}] },
  venues: { label: 'Canchas', identity: 'Liga + código de cancha', fields: [{key:'reference',label:'Código de cancha',required:true},{key:'name',label:'Nombre de cancha',required:true},{key:'address',label:'Dirección',required:true}] },
  articles: { label: 'Artículos', identity: 'Reglamento + número de artículo', fields: [{key:'reference',label:'Número de artículo',required:true},{key:'name',label:'Descripción',required:true},{key:'sanction',label:'Código de sanción',required:true}] },
} as const;
export type Entity = keyof typeof entities;
export type Mapping = Record<string, string>;
export type Sheet = { headers: string[]; rows: string[][]; rowNumbers: number[]; sheetName: string };
export const limits = { bytes: 2 * 1024 * 1024, expandedBytes: 10 * 1024 * 1024, rows: 500, columns: 50 };
export type RowState = 'ready' | 'error' | 'duplicate' | 'ambiguous';
export const rowLabels: Record<RowState,string> = {ready:'Lista para revisar',error:'Con errores',duplicate:'Duplicada',ambiguous:'Coincidencia ambigua'};
export type PreviewRow = { number: number; state: RowState; original: Record<string,string>; normalized: Record<string,string>; reference: string; issues: string[] };
export type Preview = { version: 'pdgld171-design-v1'; operationId: string; fingerprint: string; entity: Entity; context: {league:string;season:string;category:string;rule:string}; rows: PreviewRow[]; simulated: true; applied: 0 };
export const sampleCsv = 'referencia,nombre,club,direccion,apellido,nacimiento,equipo,sancion\r\nNUEVA-001,Deportivo Horizonte,CLUB-DEMO,Calle Sintética 1,Ejemplo,2000-01-01,EQUIPO-DEMO,SANCION-DEMO\r\nNUEVA-002,Deportivo Encino,CLUB-DEMO,Calle Sintética 2,Ejemplo,2000-01-02,EQUIPO-DEMO,SANCION-DEMO\r\nNUEVA-001,Deportivo Horizonte,CLUB-DEMO,Calle Sintética 1,Ejemplo,2000-01-01,EQUIPO-DEMO,SANCION-DEMO\r\nEXISTENTE-001,Club ya registrado,CLUB-DEMO,Calle Sintética 3,Ejemplo,2000-01-03,EQUIPO-DEMO,SANCION-DEMO\r\n,Sin referencia,CLUB-DEMO,Calle Sintética 4,Ejemplo,2000-01-04,EQUIPO-DEMO,SANCION-DEMO\r\n,Deportivo Central,CLUB-DEMO,Calle Sintética 5,Ejemplo,2000-01-05,EQUIPO-DEMO,SANCION-DEMO\r\nNUEVA-003,,CLUB-DEMO,Calle Sintética 6,Ejemplo,2000-01-06,EQUIPO-DEMO,SANCION-DEMO\r\n';

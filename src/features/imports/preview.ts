import { entities, limits, type Entity, type Mapping, type PreviewRow, type Sheet } from './contract';

export function sheetFromGrid(grid: string[][], sheetName: string): Sheet {
  if (!grid.length || grid.every(r=>r.every(c=>!c.trim()))) throw Error('El archivo está vacío. Agrega encabezados y al menos una fila.');
  const headers = grid[0].map(h=>h.trim());
  if (headers.length>limits.columns || headers.some(h=>!h) || new Set(headers).size!==headers.length) throw Error('Usa hasta 50 encabezados distintos y sin celdas vacías.');
  const records=grid.slice(1).map((row,i)=>({row,number:i+2})).filter(({row})=>row.some(c=>c.trim()));
  const rows=records.map(r=>r.row);
  if (!rows.length) throw Error('Solo encontramos encabezados. Agrega al menos una fila de datos.');
  if(rows.length>limits.rows)throw Error('Esta vista admite hasta 500 filas. Divide el archivo para revisarlo.');
  if(rows.some(r=>r.length>headers.length))throw Error('Hay filas con más columnas que los encabezados. Revisa el separador y las comillas.');
  if(grid.some(r=>r.some(c=>c.length>4000)))throw Error('Una celda supera los 4000 caracteres admitidos por esta vista.');
  return {headers,rows:rows.map(r=>headers.map((_,i)=>r[i]??'')),rowNumbers:records.map(r=>r.number),sheetName};
}
export function parseCsv(text:string): Sheet {
  if(text.includes('\0') || /^\s*</.test(text) || text.startsWith('PK'))throw Error('El contenido no corresponde a un CSV de texto UTF-8.');
  text=text.replace(/^\uFEFF/,'');
  const first=text.split(/\r?\n/,1)[0];const delimiter=(first.match(/;/g)?.length??0)>(first.match(/,/g)?.length??0)?';':',';
  const grid:string[][]=[];let row:string[]=[],cell='',quoted=false,closed=false;
  for(let i=0;i<text.length;i++){
    const c=text[i];
    if(quoted){if(c==='"'){if(text[i+1]==='"'){cell+='"';i++;}else{quoted=false;closed=true;}}else cell+=c;continue;}
    if(c==='"'){if(cell||closed)throw Error('Comillas CSV malformadas.');quoted=true;}
    else if(c===delimiter){row.push(cell);cell='';closed=false;}
    else if(c==='\n'||c==='\r'){if(c==='\r'&&text[i+1]==='\n')i++;row.push(cell);grid.push(row);row=[];cell='';closed=false;}
    else {if(closed)throw Error('Hay contenido después de cerrar comillas CSV.');cell+=c;}
    if(grid.length>limits.rows+1)throw Error('Esta vista admite hasta 500 filas.');
  }
  if(quoted)throw Error('Hay comillas sin cerrar en el CSV.');
  if(cell||row.length){row.push(cell);grid.push(row);}
  return sheetFromGrid(grid,'CSV');
}
export function suggestedMapping(sheet:Sheet, entity:Entity):Mapping {
  const aliases:Record<string,string[]>={reference:['referencia','folio','codigo','curp','numero'],name:['nombre','descripcion'],club:['club'],surname:['apellido'],birthDate:['nacimiento'],team:['equipo'],address:['direccion'],sanction:['sancion']};
  return Object.fromEntries(entities[entity].fields.map(f=>[f.key,sheet.headers.find(h=>aliases[f.key]?.includes(h.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g,'')))??'']));
}
export function validateMapping(entity:Entity,mapping:Mapping):string|null {
  if(entities[entity].fields.some(f=>f.required&&!mapping[f.key]))return 'Asocia todas las columnas obligatorias antes de continuar.';
  const used=Object.values(mapping).filter(Boolean);return new Set(used).size!==used.length?'Una columna de origen no puede cubrir dos campos.':null;
}
/** Catálogo sintético deliberado, nunca una consulta ni validación de identidad real. */
export function previewRows(sheet:Sheet,entity:Entity,mapping:Mapping):PreviewRow[]{
  const error=validateMapping(entity,mapping);if(error)throw Error(error);
  const normalized=sheet.rows.map(row=>Object.fromEntries(entities[entity].fields.map(f=>[f.key,(row[sheet.headers.indexOf(mapping[f.key])]??'').normalize('NFC').trim().replace(/\s+/g,' ')])));
  const counts=new Map<string,number>();for(const n of normalized){const k=n.reference.toUpperCase();if(k)counts.set(k,(counts.get(k)??0)+1);}
  return normalized.map((n,i)=>{
    const issues:string[]=[];let state:PreviewRow['state']='ready';const ref=n.reference.toUpperCase();
    for(const f of entities[entity].fields)if(!n[f.key])issues.push(`Falta ${f.label.toLowerCase()}.`);
    if(Object.values(n).some(v=>/^[=+@-]/.test(v)))issues.push('Contiene una fórmula o un valor no admitido. Usa datos literales.');
    if(entity==='players'){
      if(!/^[A-Z0-9]{18}$/i.test(ref))issues.push('La CURP debe contener 18 caracteres. La validación de identidad definitiva sigue pendiente.');
      if(!/^\d{4}-\d{2}-\d{2}$/.test(n.birthDate))issues.push('Usa nacimiento AAAA-MM-DD.');
    }
    if(['teams','players'].includes(entity)){
      const key=entity==='teams'?'club':'team';if(n[key] && n[key]!== (key==='club'?'CLUB-DEMO':'EQUIPO-DEMO'))issues.push('Referencia no encontrada en el catálogo sintético.');
    }
    if(issues.length)state='error';
    if(!issues.length && ((counts.get(ref)??0)>1||ref==='EXISTENTE-001')){state='duplicate';issues.push(ref==='EXISTENTE-001'?'La referencia ya existe en el catálogo sintético.':'La referencia se repite dentro del archivo; revisa todas sus apariciones.');}
    if(!ref&&n.name?.toLowerCase()==='deportivo central'){state='ambiguous';issues.push('Dos coincidencias sintéticas por nombre. Se necesita una clave verificada; no se fusionarán.');}
    return {number:sheet.rowNumbers[i],state,original:Object.fromEntries(sheet.headers.map((h,c)=>[h,sheet.rows[i][c]])),normalized:n,reference:ref,issues};
  });
}

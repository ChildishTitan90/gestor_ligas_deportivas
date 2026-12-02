import {limits,type Sheet} from './contract';
import {parseCsv,sheetFromGrid} from './preview';

function xml(text:string){
  if(/<!DOCTYPE|<!ENTITY/i.test(text))throw Error('El libro contiene declaraciones XML no admitidas.');
  const doc=new DOMParser().parseFromString(text,'application/xml');
  if(doc.getElementsByTagName('parsererror').length)throw Error('El contenido XML del libro está dañado.');
  return doc;
}
const nodes=(root:Document|Element,name:string)=>Array.from(root.getElementsByTagNameNS('*',name));
/** Solo datos. ZIP limitado; no se evalúan fórmulas, macros ni enlaces externos. */
async function xlsx(bytes:Uint8Array):Promise<Sheet>{
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let end=-1;
  for(let i=bytes.length-22;i>=Math.max(0,bytes.length-65557);i--)if(view.getUint32(i,true)===0x06054b50){end=i;break;}
  if(end<0)throw Error('XLSX inválido: no encontramos un libro ZIP completo.');
  const count=view.getUint16(end+10,true),offset=view.getUint32(end+16,true);
  if(!count||count>100||offset>=bytes.length||view.getUint16(end+4,true)!==0)throw Error('Libro demasiado complejo o ZIP no admitido.');
  const entries=new Map<string,{start:number;size:number;expanded:number;method:number}>();let pos=offset,total=0;
  for(let n=0;n<count;n++){
    if(pos+46>bytes.length||view.getUint32(pos,true)!==0x02014b50)throw Error('Directorio XLSX dañado.');
    const flags=view.getUint16(pos+8,true),method=view.getUint16(pos+10,true),size=view.getUint32(pos+20,true),expanded=view.getUint32(pos+24,true),length=view.getUint16(pos+28,true),extra=view.getUint16(pos+30,true),comment=view.getUint16(pos+32,true),start=view.getUint32(pos+42,true);
    const name=new TextDecoder('utf-8',{fatal:true}).decode(bytes.slice(pos+46,pos+46+length));total+=expanded;
    if(flags&1||![0,8].includes(method)||total>limits.expandedBytes||start+30>bytes.length||/\.\.|^\/|vbaProject|externalLinks/i.test(name)||entries.has(name))throw Error('Libro cifrado, con macros/enlaces o estructura no admitida. Usa un XLSX simple de valores.');
    entries.set(name,{start,size,expanded,method});pos+=46+length+extra+comment;
  }
  async function read(name:string){
    const e=entries.get(name);if(!e)throw Error('Faltan partes obligatorias del XLSX.');
    if(view.getUint32(e.start,true)!==0x04034b50)throw Error('Parte XLSX dañada.');
    const start=e.start+30+view.getUint16(e.start+26,true)+view.getUint16(e.start+28,true);
    if(start+e.size>bytes.length)throw Error('Parte XLSX incompleta.');
    let data:Uint8Array=bytes.slice(start,start+e.size);
    if(e.method===8){
      const reader=new Blob([data as BlobPart]).stream().pipeThrough(new DecompressionStream('deflate-raw')).getReader();
      const chunks:Uint8Array[]=[];let length=0;
      try{for(;;){const {done,value}=await reader.read();if(done)break;length+=value.length;if(length>e.expanded||length>limits.expandedBytes)throw Error('Contenido expandido excede el límite.');chunks.push(value);}}finally{await reader.cancel();}
      data=new Uint8Array(length);let at=0;for(const chunk of chunks){data.set(chunk,at);at+=chunk.length;}
    }
    if(data.length!==e.expanded)throw Error('Tamaño de parte XLSX inconsistente.');
    return xml(new TextDecoder('utf-8',{fatal:true}).decode(data));
  }
  for(const name of entries.keys())if(name.endsWith('.rels')){
    const relations=await read(name);
    if(nodes(relations,'Relationship').some(r=>r.getAttribute('TargetMode')==='External'||/^[a-z]+:/i.test(r.getAttribute('Target')??'')))throw Error('El libro contiene enlaces externos no admitidos.');
  }
  const book=await read('xl/workbook.xml'),sheets=nodes(book,'sheet');
  if(sheets.length!==1)throw Error('Para esta vista, conserva una sola hoja en el XLSX. No elegimos una hoja automáticamente.');
  const id=sheets[0].getAttributeNS('http://schemas.openxmlformats.org/officeDocument/2006/relationships','id');
  const rels=await read('xl/_rels/workbook.xml.rels');const rel=nodes(rels,'Relationship').find(r=>r.getAttribute('Id')===id);
  const target=rel?.getAttribute('Target')?.replace(/^\/xl\//,'');
  if(!target||target.includes('..')||rel?.getAttribute('TargetMode')==='External')throw Error('Referencia de hoja no admitida.');
  const shared=entries.has('xl/sharedStrings.xml')?nodes(await read('xl/sharedStrings.xml'),'si').map(s=>nodes(s,'t').map(n=>n.textContent??'').join('')):[];
  const sheet=await read('xl/'+target);const grid:string[][]=[];
  for(const row of nodes(sheet,'row')){
    const number=Number(row.getAttribute('r'));
    if(!Number.isInteger(number)||number<1||number>limits.rows+1||number<=grid.length)throw Error('Numeración de filas XLSX no admitida.');
    while(grid.length<number-1)grid.push([]);
    const line:string[]=[];
    for(const c of nodes(row,'c')){
      if(nodes(c,'f').length)throw Error('El XLSX contiene fórmulas. Exporta una copia con valores, sin fórmulas.');
      const ref=c.getAttribute('r')??'';const letters=ref.match(/^[A-Z]+/)?.[0];if(!letters)throw Error('Falta referencia de celda.');
      const index=[...letters].reduce((n,l)=>n*26+l.charCodeAt(0)-64,0)-1;
      if(index>=limits.columns)throw Error('El libro supera las 50 columnas admitidas.');
      const value=nodes(c,'v')[0]?.textContent??'';
      line[index]=c.getAttribute('t')==='s'?(shared[Number(value)]??''):c.getAttribute('t')==='inlineStr'?nodes(c,'t').map(n=>n.textContent??'').join(''):value;
    }
    grid.push(Array.from({length:line.length},(_,i)=>line[i]??''));
    if(grid.length>limits.rows+1)throw Error('El libro supera las 500 filas admitidas.');
  }
  return sheetFromGrid(grid,sheets[0].getAttribute('name')??'Hoja 1');
}
export async function readImportFile(file:File):Promise<Sheet>{
  if(file.size>limits.bytes)throw Error('El archivo supera los 2 MiB admitidos en esta vista.');
  if(!file.size)throw Error('El archivo está vacío.');
  const extension=file.name.split('.').at(-1)?.toLowerCase();
  if(!['csv','xlsx'].includes(extension??''))throw Error('Elige un archivo .csv o .xlsx. El formato .xls no está admitido.');
  const bytes=new Uint8Array(await file.arrayBuffer());
  try{
    if(extension==='xlsx')return await xlsx(bytes);
    return parseCsv(new TextDecoder('utf-8',{fatal:true}).decode(bytes));
  }catch(error){if(error instanceof Error && !(error instanceof TypeError)&&!(error instanceof RangeError))throw error;throw Error('No pudimos leer el archivo. Usa CSV UTF-8 o XLSX de valores sin cifrar.');}
}

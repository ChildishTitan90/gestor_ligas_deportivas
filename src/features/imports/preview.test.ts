import assert from 'node:assert/strict';
import test from 'node:test';
import {parseCsv,previewRows,suggestedMapping,validateMapping} from './preview';
import {sampleCsv} from './contract';

test('CSV conserva comillas, saltos y valores originales; normaliza sin alterar el archivo',()=>{
  const sheet=parseCsv('\uFEFFreferencia;nombre\r\nABC;"  Club ""Horizonte""\n Norte  "\r\n');
  assert.equal(sheet.rows[0][1],'  Club "Horizonte"\n Norte  ');
  const [row]=previewRows(sheet,'clubs',suggestedMapping(sheet,'clubs'));
  assert.equal(row.normalized.name,'Club "Horizonte" Norte');assert.equal(row.original.nombre,sheet.rows[0][1]);
});
test('duplicados bloquea todas las apariciones; ambigüedad no fusiona ni se marca lista',()=>{
  const sheet=parseCsv(sampleCsv),rows=previewRows(sheet,'clubs',suggestedMapping(sheet,'clubs'));
  assert.deepEqual(rows.map(r=>r.state),['duplicate','ready','duplicate','duplicate','error','ambiguous','error']);
  assert.equal(rows[1].number,3);assert.equal(rows.filter(r=>r.state==='ready').length,1);
});
test('CSV vacío, malformado, extensión engañosa, exceso y encabezados duplicados no producen vista',()=>{
  for(const input of ['', 'nombre', 'x,x\na,b','nombre,ref\n"incompleto','x\n"a"b','x\na,b','PK fake','<html>','x\n\0'])assert.throws(()=>parseCsv(input));
  assert.throws(()=>parseCsv('x\n'+Array(502).fill('a').join('\n')));
});
test('mapeo ausente o reutilizado bloquea la generación; fórmulas se tratan como errores',()=>{
  assert.ok(validateMapping('clubs',{reference:'x',name:'x'}));assert.ok(validateMapping('clubs',{reference:'x'}));
  assert.throws(()=>previewRows(parseCsv('x\na'),'clubs',{}));
  const sheet=parseCsv('referencia,nombre\nABC,=1+1');
  assert.equal(previewRows(sheet,'clubs',suggestedMapping(sheet,'clubs'))[0].state,'error');
});
test('referencias de equipo/club ajenas al catálogo sintético no pasan a listas',()=>{
  const sheet=parseCsv('referencia,nombre,club\nX,Nombre,OTRO');
  assert.equal(previewRows(sheet,'teams',suggestedMapping(sheet,'teams'))[0].state,'error');
});

test('filas vacías no cambian la referencia a la fila original',()=>{
 const s=parseCsv('referencia,nombre\nA,Uno\n\nB,Dos');
 assert.deepEqual(previewRows(s,'clubs',suggestedMapping(s,'clubs')).map(r=>r.number),[2,4]);
});

test('contrato de confirmación rechaza filas repetidas, campos ajenos y selección vacía',async()=>{
 const {importConfirmationInput,importPreviewInput}=await import('./schemas');
 const base={operationId:'00000000-0000-4000-8000-000000000001',expectedRevision:0,fingerprint:'a'.repeat(64),selectedRows:[2]};
 assert.equal(importConfirmationInput.safeParse(base).success,true);
 for(const extra of [{selectedRows:[]},{selectedRows:[2,2]},{applied:true}])assert.equal(importConfirmationInput.safeParse({...base,...extra}).success,false);
 assert.equal(importPreviewInput.safeParse({entity:'players',context:{leagueId:base.operationId,seasonId:base.operationId}}).success,false);
});

test('contrato de vista previa exige mapeo completo, exclusivo y contexto dependiente',async()=>{
 const {importPreviewInput}=await import('./schemas');
 const id='00000000-0000-4000-8000-000000000001';
 const input={operationId:id,entity:'clubs',context:{leagueId:id,seasonId:id},file:{privateFileId:id,sha256:'a'.repeat(64),format:'csv',bytes:100},mapping:{reference:'folio',name:'nombre'}};
 assert.equal(importPreviewInput.safeParse(input).success,true);
 for(const mapping of [{},{reference:'folio'},{reference:'folio',name:'folio'},{...input.mapping,applied:'oculto'}])assert.equal(importPreviewInput.safeParse({...input,mapping}).success,false);
 const teams={...input,entity:'teams',mapping:{...input.mapping,club:'club'}};
 assert.equal(importPreviewInput.safeParse(teams).success,false);
 assert.equal(importPreviewInput.safeParse({...teams,context:{...input.context,categoryId:id}}).success,true);
});

import test from 'node:test';
import assert from 'node:assert/strict';
import type { Prisma } from '@prisma/client';
import { assertPlayoffsComplete } from './close-season';

const bracket = (number:number) => ({ number, team_a_id:'a', team_b_id:'b', winner_id:'a' });
function fixture(brackets: ReturnType<typeof bracket>[] | null, enabled = true, thirdPlace = false) {
  return { season_categories: { findMany: async () => [{
    competition_rules: { competition_rule_parameters: [{ parameter_value: enabled ? {playoff:{}} : {} }] },
    competition_stages: brackets ? [{format:{kind:'PLAYOFF_8',thirdPlace},brackets}] : [],
  }] } } as unknown as Prisma.TransactionClient;
}
test('el cierre admite liguilla con sus siete ganadores y temporadas sin liguilla',async()=>{
  await assert.doesNotReject(assertPlayoffsComplete(fixture(Array.from({length:7},(_,i)=>bracket(i+1))),'season'));
  await assert.doesNotReject(assertPlayoffsComplete(fixture(null,false),'season'));
});
test('la liguilla nueva exige también el ganador del tercer lugar',async()=>{
  const eight=Array.from({length:8},(_,i)=>bracket(i+1));
  await assert.rejects(assertPlayoffsComplete(fixture(eight.slice(0,7),true,true),'season'),{code:'UNRESOLVED_PLAYOFF'});
  await assert.doesNotReject(assertPlayoffsComplete(fixture(eight,true,true),'season'));
  eight[7].winner_id=null as unknown as string;
  await assert.rejects(assertPlayoffsComplete(fixture(eight,true,true),'season'),{code:'UNRESOLVED_PLAYOFF'});
});
test('el cierre bloquea cuadro ausente, ronda faltante o desempate sin ganador',async()=>{
  const unresolved=Array.from({length:7},(_,i)=>bracket(i+1));
  unresolved[6].winner_id=null as unknown as string;
  for(const tx of [fixture(null),fixture(unresolved.slice(0,6)),fixture(unresolved)])
    await assert.rejects(assertPlayoffsComplete(tx,'season'),{code:'UNRESOLVED_PLAYOFF'});
});

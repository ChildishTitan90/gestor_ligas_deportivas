'use server';
import {revalidatePath} from 'next/cache';
import {redirect} from 'next/navigation';
import {requireOperationalUser} from '@/server/auth/session';
import {changeStandingPublication} from '@/features/public-portal/server/standing-publications';

export async function publishStanding(form:FormData) {
  const actor=await requireOperationalUser();
  const context=new URLSearchParams();
  for(const key of ['competitionId','seasonId','categoryId','groupId','matchdayId']){
    const value=form.get(key);
    if(typeof value==='string')context.set(key,value);
  }
  let result='published';
  try{
    const action=String(form.get('action')??'');
    await changeStandingPublication(actor.id,{groupId:String(form.get('groupId')??''),matchdayId:String(form.get('matchdayId')??''),fingerprint:String(form.get('fingerprint')??''),action});
    if(action==='prepare')result='prepared';
  }catch(error){
    const code=error instanceof Error?error.message:'';
    const technical=error&&typeof error==='object'&&'code' in error&&typeof error.code==='string'?error.code:code;
    console.error('[standing-publication]',{code:/^[A-Z0-9_]{1,80}$/.test(technical)?technical:'UNAVAILABLE'});
    result=['STANDING_SOURCE_CHANGED','STANDING_PREPARATION_REQUIRED','STANDING_DIFFERENT_PUBLISHER_REQUIRED','STANDING_APPROVAL_REQUIRED','CLOSED_SEASON'].includes(code)?code:'not-allowed';
  }
  revalidatePath('/standings');
  revalidatePath('/futbol');
  revalidatePath('/portal/publications');
  context.set('publication',result);
  redirect(`/standings?${context}`);
}

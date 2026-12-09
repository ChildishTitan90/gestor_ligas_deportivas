'use client';
import {useFormStatus} from 'react-dom';
import type {ReactNode} from 'react';
import {ActionLink} from '@/components/ui/action-link';
import {publishStanding} from '../actions';
import type {StandingFilters,StandingPublicationState} from '../types';

function Submit({action,children}:{action:string;children:ReactNode}){
  const {pending}=useFormStatus();
  return <button type="submit" name="action" value={action} disabled={pending} className="primary-action min-h-12 rounded-xl px-5 font-semibold disabled:opacity-60">{pending?'Procesando…':children}</button>;
}
export function StandingPublicationControls({state,filters}:{state:StandingPublicationState;filters:StandingFilters}){
  if(!state.canPrepare&&!state.canApprovePublish&&!state.canPublish)return null;
  const published=state.status==='PUBLISHED';
  return <section aria-label="Publicación de la clasificación" className="space-y-3 rounded-2xl border border-border bg-surface p-5">
    <h2 className="text-lg font-semibold text-primary">Publicar tabla en el portal</h2>
    <p className="text-sm text-muted">Se autoriza una vez la tabla acumulada de este grupo y temporada. Se actualizará automáticamente al confirmar o corregir resultados oficiales. Las jornadas permiten consultar el historial.</p>
    {state.preliminary&&<p className="text-sm text-muted">Se difundirá como tabla preliminar. Publicarla no valida las posiciones pendientes ni resuelve empates.</p>}
    <p role="status" className="text-sm">{published?'Tabla publicada con actualización automática. No requiere otra aprobación por jornada.':state.status==='DRAFT'?'Tabla preparada. Presidencia puede aprobarla y publicarla.':state.status==='REVIEW'?'Tabla aprobada y pendiente de publicación.':'Programación debe preparar la tabla antes de que Presidencia autorice su publicación.'}</p>
    {state.differentPublisherRequired&&!published&&<p className="text-sm text-muted">La persona que publica debe ser distinta de quien preparó la tabla.</p>}
    <form action={publishStanding} className="flex flex-wrap items-center gap-3">
      {Object.entries({...filters,groupId:state.groupId,matchdayId:state.matchdayId}).map(([key,value])=>value&&<input key={key} type="hidden" name={key} value={value}/>)}
      <input type="hidden" name="fingerprint" value={state.fingerprint}/>
      {!published&&!state.status&&state.canPrepare&&<Submit action="prepare">Preparar tabla para publicación</Submit>}
      {!published&&state.status==='DRAFT'&&state.canApprovePublish&&!state.differentPublisherRequired&&<Submit action="approve-publish">{state.preliminary?'Aprobar y publicar tabla preliminar':'Aprobar y publicar tabla'}</Submit>}
      {!published&&state.status==='REVIEW'&&state.canPublish&&!state.differentPublisherRequired&&<Submit action="publish">Publicar tabla aprobada</Submit>}
      <ActionLink href={`/futbol${filters.competitionId?`?liga=${encodeURIComponent(filters.competitionId)}`:''}`} variant="secondary">Ver portal público</ActionLink>
    </form>
  </section>;
}

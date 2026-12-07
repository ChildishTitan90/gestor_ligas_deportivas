import {requireOperationalUser} from "@/server/auth/session";
import {readPlayerCredentialForActor} from "@/features/players/server/credential-service";
import {PlayerCredentialDetail} from "@/features/players/components/player-credential-detail";
import {ManagementPageHeader} from "@/components/layout/management-page-header";
import {AuthorizationError} from "@/server/auth/authorization";
import {ActionLink} from "@/components/ui/action-link";
export const metadata={title:"Credencial del jugador",robots:{index:false,follow:false}};
export default async function Page({params}:{params:Promise<{registrationId:string}>}){
 const actor=await requireOperationalUser();const {registrationId}=await params;
 let data;
 try { data=await readPlayerCredentialForActor(actor.id,registrationId); }
 catch(error) {
   if(!(error instanceof AuthorizationError))throw error;
   return <section className="mx-auto max-w-5xl space-y-6"><ManagementPageHeader title="Credencial no disponible" description="El registro no está disponible o tu cuenta no tiene permiso para consultarlo." back={{href:"/players/registrations",label:"Volver a jugadores"}}/><p role="alert">Vuelve al listado para abrir un jugador de tu contexto autorizado. Si necesitas acceso, solicítalo a la administración de la liga.</p><ActionLink href="/players/registrations" variant="secondary">Volver a jugadores</ActionLink></section>;
 }
 return <section className="mx-auto max-w-5xl space-y-6"><ManagementPageHeader title="Credencial del jugador" description="Una sola fotografía aprobada para identificar al jugador en su credencial y en las consultas autorizadas del partido." back={{href:"/players/registrations",label:"Volver a jugadores"}}/><PlayerCredentialDetail actorId={actor.id} registrationId={registrationId} initial={data}/></section>;
}

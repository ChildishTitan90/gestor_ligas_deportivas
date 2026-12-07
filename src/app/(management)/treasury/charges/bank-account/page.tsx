import { ManagementPageHeader } from "@/components/layout/management-page-header";
import { ChargeAccessDenied } from "@/features/billing/components/charge-access-denied";
import { BankAccountForm } from "@/features/billing/components/bank-account-form";
import { bankWorkspace } from "@/features/billing/server/submission-queries";
import { billingPageQuery } from "@/features/billing/server/page-access";
export const metadata={title:"Cuenta receptora"};
export default async function BankAccountPage(){const leagues=await billingPageQuery(bankWorkspace);if(!leagues)return <ChargeAccessDenied/>;return <section className="mx-auto max-w-3xl space-y-5"><ManagementPageHeader title="Cuenta receptora de transferencias" description="Publica los datos autorizados por la Liga. El sistema no comprueba que seas titular de la cuenta; revisa el banco y el beneficiario antes de guardar." back={{href:"/treasury/charges",label:"Volver a cargos"}}/>{leagues.length?leagues.map(league=><BankAccountForm key={league.id} league={league}/>):<p className="text-primary">No hay ligas autorizadas para configurar una cuenta.</p>}</section>;}

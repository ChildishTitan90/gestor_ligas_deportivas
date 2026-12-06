import { CredentialVerification } from "@/features/players/components/credential-verification";
import { verifyPlayerCredential } from "@/features/players/server/credential-service";
import { PublicShell } from "@/components/layout/public-shell";
export const dynamic = "force-dynamic";
export const metadata = { title: "Verificar credencial deportiva", robots: { index: false, follow: false }, referrer: "no-referrer" as const };
export default async function Page({ params }: { params: Promise<{ token: string }> }) {
  const data = await verifyPlayerCredential((await params).token).catch(() => ({ result: "ERROR" as const, credential: null }));
  return <PublicShell football current={null}><CredentialVerification data={data}/></PublicShell>;
}

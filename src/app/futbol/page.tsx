import type { Metadata } from "next";
import { PublicShell } from "@/components/layout/public-shell";
import { FootballPortal } from "@/features/public-portal/components/football-portal";
import { getCurrentAccount } from "@/features/auth/server/account-presentation";
import { readPublicFootball } from "@/features/public-portal/server/public-read";

export const dynamic = "force-dynamic";

export const metadata: Metadata = {
  title: "Portal público de fútbol",
  description: "Partidos, resultados y posiciones publicados por la Liga Municipal de Fútbol de Morelia. Acceso para espectadores sin cuenta.",
};

export default async function FootballPage() {
  const current = await getCurrentAccount();
  const state = await readPublicFootball().catch(() => ({ kind: "error" as const }));
  return <PublicShell football current={current}><FootballPortal showSignIn={!current} state={state} /></PublicShell>;
}

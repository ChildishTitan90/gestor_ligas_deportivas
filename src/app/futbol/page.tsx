import type { Metadata } from "next";
import { PublicShell } from "@/components/layout/public-shell";
import { FootballPortal } from "@/features/public-portal/components/football-portal";
import { getCurrentAccount } from "@/features/auth/server/account-presentation";
import { listPublicFootballLeagues, readPublicFootball } from "@/features/public-portal/server/public-read";

export const dynamic = "force-dynamic";
export const revalidate = 0;

export const metadata: Metadata = {
  title: "Portal público de fútbol",
  description: "Partidos, resultados y posiciones publicados por la Liga Municipal de Fútbol de Morelia. Acceso para espectadores sin cuenta.",
};

export default async function FootballPage({ searchParams }: { searchParams: Promise<{ liga?: string | string[] }> }) {
  const current = await getCurrentAccount();
  const requestedLeague = (await searchParams).liga;
  const leagueId = typeof requestedLeague === "string" ? requestedLeague : undefined;
  const [state, leagues] = await Promise.all([
    readPublicFootball(leagueId).catch(() => ({ kind: "error" as const })),
    listPublicFootballLeagues().catch(() => []),
  ]);
  return <PublicShell football current={current}><FootballPortal key={leagueId ?? "latest"} showSignIn={!current} state={state} leagues={leagues} selectedLeagueId={leagueId} /></PublicShell>;
}

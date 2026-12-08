/** RF02.7: una reserva por mitad no acredita minutos jugados ni cambia la inscripción. */
export type ParticipationHalf = 1 | 2;
export type HalfBoundaries = { firstStartedAt?: string; firstEndedAt?: string; secondStartedAt?: string; secondEndedAt?: string };
export type HalfContext = {
  seasonId: string; clubId: string; categoryId: string; half?: ParticipationHalf;
  startsAt: Date | null; endsAt: Date | null;
  boundaries?: HalfBoundaries; hasParticipation: boolean;
};
/** a es el encuentro evaluado; b es el antecedente u otra reserva de la persona. */
export function halfCrossingProblem(a: HalfContext, b: HalfContext): string | null {
  const complete = a.startsAt && a.endsAt && b.startsAt && b.endsAt;
  const scheduledCross = !complete || a.startsAt! < b.endsAt! && b.startsAt! < a.endsAt!;
  // Las marcas reales pueden revelar un cruce aunque la programación esté separada.
  const interval = (c: HalfContext) => {
    if (!c.hasParticipation) return null;
    const start = c.half === 2 ? c.boundaries?.secondStartedAt : c.boundaries?.firstStartedAt;
    const end = c.half === 1 ? c.boundaries?.firstEndedAt : c.boundaries?.secondEndedAt;
    return start ? [Date.parse(start), end ? Date.parse(end) : Infinity] : null;
  };
  const left = interval(a), right = interval(b);
  const actualCross = !!left && !!right && left[0] < right[1] && right[0] < left[1];
  if (!scheduledCross && !actualCross) {
    // La programación no demuestra que una participación real terminó a tiempo.
    // Basta una frontera comprobada entre ambos: no exigimos el final del
    // segundo partido, que puede seguir en juego.
    const start = (c: HalfContext) => c.hasParticipation ? Date.parse((c.half === 2 ? c.boundaries?.secondStartedAt : c.boundaries?.firstStartedAt) ?? "") : NaN;
    const end = (c: HalfContext) => c.hasParticipation ? Date.parse((c.half === 1 ? c.boundaries?.firstEndedAt : c.boundaries?.secondEndedAt) ?? "") : NaN;
    const provenApart = end(a) <= start(b) || end(b) <= start(a);
    const incomplete = [a, b].some(c => c.hasParticipation && (!Number.isFinite(start(c)) || !Number.isFinite(end(c))));
    // Iniciar el partido evaluado no exige que ya haya terminado por tener
    // una reserva posterior. Esa reserva no prueba juego ni suple evidencia
    // del antecedente cuando después se intente registrar el traslado.
    const futureReservation = a.hasParticipation && !b.hasParticipation &&
      a.endsAt! <= b.startsAt! && Number.isFinite(start(a)) && start(a) < b.startsAt!.getTime();
    // Una reserva anterior sin participación registrada tampoco exige esperar
    // el final del encuentro actual: su horario ya terminó antes de iniciarlo.
    const pastReservation = a.hasParticipation && !b.hasParticipation &&
      b.endsAt! <= a.startsAt! && Number.isFinite(start(a)) && start(a) >= b.endsAt!.getTime();
    if (incomplete && !provenApart && !futureReservation && !pastReservation) return "PARTICIPATION_CLOCK_REQUIRED";
    return null;
  }
  if (a.seasonId !== b.seasonId || a.clubId !== b.clubId || a.categoryId === b.categoryId) return "PARTICIPATION_CONTEXT_CONFLICT";
  if (!a.half || !b.half) return "PARTICIPATION_HALF_REQUIRED";
  if (a.half === b.half) return "PARTICIPATION_HALF_CONFLICT";
  const first = a.half === 1 ? a : b, second = a.half === 2 ? a : b;
  if (!second.hasParticipation) return null;
  const end = first.boundaries?.firstEndedAt, start = second.boundaries?.secondStartedAt;
  if (!end || !start) return "PARTICIPATION_CLOCK_REQUIRED";
  if (Date.parse(end) > Date.parse(start)) return "PARTICIPATION_REAL_TIME_CONFLICT";
  return null;
}
export const halfBlockerMessages: Record<string, string> = {
  PARTICIPATION_CONTEXT_CONFLICT: "El cruce solo permite categorías distintas del mismo club y temporada.",
  PARTICIPATION_HALF_REQUIRED: "Para compartir horarios indica una mitad distinta en cada cédula. La reserva no autoriza entrar antes del medio tiempo.",
  PARTICIPATION_HALF_CONFLICT: "El jugador ya está reservado para la misma mitad en otro partido coincidente.",
  PARTICIPATION_CLOCK_REQUIRED: "Traslado pendiente de revisión. Comisión debe contrastar las dos cédulas y comprobar las marcas de salida y entrada.",
  PARTICIPATION_REAL_TIME_CONFLICT: "El segundo tiempo comenzó antes de terminar el primero del otro partido; no se autoriza este traslado.",
};

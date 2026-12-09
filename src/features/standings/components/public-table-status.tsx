import { ActionLink } from '@/components/ui/action-link';
import type { PublicStandingStatus } from '../types';

const messages: Record<PublicStandingStatus['state'], { title: string; body: string }> = {
  REGISTRATION_OPEN: { title: 'Se publicará al cerrar las inscripciones',
    body: 'Las inscripciones de equipos siguen abiertas. Al cerrarlas, la tabla de este grupo aparecerá en el portal con sus equipos inscritos en cero y sin posiciones, sin otra aprobación.' },
  PUBLISHED: { title: 'Publicada en el portal',
    body: 'Es la tabla acumulada vigente de este grupo. Se actualiza automáticamente al confirmar una cédula o una incomparecencia, o al corregir un resultado oficial. Un recálculo manual no cambia lo publicado.' },
  WITHDRAWN: { title: 'Retirada del portal',
    body: 'Se retiró de forma expresa. No se muestra a los visitantes ni se actualiza con nuevos resultados.' },
  PENDING: { title: 'Pendiente de publicación',
    body: 'Las inscripciones ya están cerradas, pero este grupo aún no tiene tabla pública. Se generará con el próximo resultado oficial o con la adecuación de temporadas existentes.' },
  NO_TEAMS: { title: 'Sin equipos inscritos en el grupo',
    body: 'La tabla aparecerá cuando el grupo tenga equipos con inscripción válida asignados.' },
};

function formatDate(value: string) {
  return new Intl.DateTimeFormat('es-MX', { dateStyle: 'medium', timeStyle: 'short', timeZone: 'America/Mexico_City' }).format(new Date(value));
}

/** Informa el estado de la tabla pública del grupo. No hay pasos de aprobación en el flujo habitual. */
export function PublicTableStatus({ status }: { status: PublicStandingStatus }) {
  const message = messages[status.state];
  const detail = status.state === 'PUBLISHED' && status.publishedAt
    ? `Última actualización: ${formatDate(status.publishedAt)}${status.matchday === null ? ' · Sin resultados oficiales todavía' : ` · Hasta la jornada ${status.matchday}`}.`
    : null;
  return <section aria-labelledby="public-table-status" className="space-y-3 rounded-2xl border border-border bg-surface p-5">
    <h2 id="public-table-status" className="text-lg font-semibold text-primary">Tabla en el portal público</h2>
    <p role="status" className="text-sm"><strong>{message.title}.</strong> {message.body}</p>
    {detail && <p className="text-sm text-muted">{detail}</p>}
    <p className="text-sm text-muted">Las jornadas de esta pantalla son cortes de consulta e historial; elegir otra jornada no crea otra publicación.</p>
    <ActionLink href={`/futbol?liga=${encodeURIComponent(status.leagueId)}`} variant="secondary">Ver portal público</ActionLink>
  </section>;
}

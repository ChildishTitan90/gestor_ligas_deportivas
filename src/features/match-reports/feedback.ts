const messages: Record<string, string> = {
  PLAYER_CREDENTIAL_CONFIRMATION_REQUIRED: "Abre la credencial vigente de cada convocado y confirma su identidad antes de sellar la alineación. Si cambió una versión, actualiza la consulta; tu captura se conserva.",
  STANDINGS_RULES_INCOMPLETE: "La liga debe aprobar la puntuación y los criterios de desempate antes de confirmar la cédula. El borrador permanece guardado.",
  NO_SHOW_ACTION_REQUIRED: "Usa Registrar incomparecencia para enviar esta captura; o retira la selección para continuar con la cédula normal.",
  NO_SHOW_STATE_INVALID: "La incomparecencia solo puede registrarse antes de iniciar el partido y bloquear las alineaciones.",
  NO_SHOW_CAPTURE_CONFLICT: "No se puede registrar la ausencia con reloj, eventos, tiempos, marcador o firmas de un partido iniciado.",
  NO_SHOW_ABSENT_LINEUP: "Retira de la convocatoria a los jugadores del equipo que indicaste como ausente.",
  NO_SHOW_RESULT_EXISTS: "El partido ya tiene un resultado registrado. Consulta a la autoridad de la liga.",
  STALE_MATCH: "El partido cambió. Recarga la cédula antes de volver a confirmar.",
  STALE_REPORT: "La cédula cambió. Recárgala antes de volver a confirmar.",
  STALE_VERSION: "Cambió la versión del partido o de la cédula. Conservamos tu copia para comparar y revisar antes de continuar.",
  CLOCK_TIME_CONFLICT: "La hora capturada está fuera del intervalo permitido o es anterior al periodo vigente. Conserva la copia para revisión.",
  PARTICIPATION_RETRY_REQUIRED: "Otra captura cambió al mismo tiempo. Conservamos tus datos; vuelve a guardar.",
  PARTICIPATION_HALF_REQUIRED: "Indica mitades distintas en las cédulas de horarios coincidentes.",
  PARTICIPATION_HALF_CONFLICT: "La captura contradice la mitad reservada o repite la del otro partido.",
  PARTICIPATION_CONTEXT_CONFLICT: "El traslado requiere categorías distintas del mismo club y temporada.",
  PARTICIPATION_CLOCK_REQUIRED: "Traslado pendiente de revisión. Comisión debe contrastar el fin del primer tiempo y el inicio del segundo en ambas cédulas. Se requieren marcas comprobadas.",
  PARTICIPATION_REAL_TIME_CONFLICT: "Los tiempos reales se superponen: el otro primer tiempo terminó después de iniciar este segundo tiempo.",
  SECOND_HALF_STARTER: "Quien participa solo en el segundo tiempo debe iniciar en banca.",
  HALFTIME_ENTRY_REQUIRED: "El traslado de partido solo admite entrada al inicio del segundo tiempo, minuto relativo 0 y segundo 0.",
  FIRST_HALF_PLAYER_MUST_LEAVE: "Retira mediante un cambio de descanso a quien reservó solo el primer tiempo, antes de iniciar el segundo.",
  CONFIRMATION_REQUIRES_SAVED_DRAFT: "El cierre no coincidió con el último borrador guardado. Tu captura y tus firmas se conservan; pulsa de nuevo Finalizar y enviar cédula (o Sincronizar en la copia del dispositivo) para guardarla y finalizar.",
  CONFIRMATION_DEPENDENCIES_PENDING: "La confirmación final todavía no está disponible. Guarda el borrador para conservar esta captura y continuar después.",
  BREAK_SUBSTITUTIONS_ONLY: "Durante el descanso solo puedes registrar cambios de jugadores. Los demás eventos se capturan con el tiempo en juego o posteriormente.",
  BREAK_SUBSTITUTION_TIME: "Los cambios del descanso se registran al inicio del segundo tiempo, con segundos en 00.",
  INVALID_EVENT_CLOCK_TIME: "El tiempo del evento no coincide con el periodo y la configuración del reloj. Revisa minutos y segundos.",
  REPLACEMENT_CAPTAIN_REQUIRED: "Al salir el capitán debes elegir al nuevo capitán entre quienes quedan en cancha. Edita el cambio o la expulsión para indicarlo.",
  CLOCK_PHASE_CONFLICT: "El periodo del reloj cambió. Consulta la cédula vigente antes de reintentar.",
  CLOCK_ALREADY_STARTED: "El reloj ya fue iniciado. Consulta la captura actual.",
  CLOCK_STILL_RUNNING: "Termina el segundo tiempo antes de solicitar el cierre de la cédula.",
  PLAYOFF_EXTRA_TIME_REQUIRED: "La serie sigue empatada. Registra los dos tiempos extra antes de confirmar la cédula.",
  PLAYOFF_EXTRA_TIME_NOT_REQUIRED: "El tiempo extra solo se inicia en la última vuelta de una llave empatada cuyo reglamento lo exige.",
  EXTRA_TIME_NOT_ELAPSED: "Cada tiempo extra debe completar 15 minutos, más la compensación que haya indicado el árbitro.",
  CLOCK_NOT_STARTED: "Inicia el reloj del partido antes de registrar esta acción.",
  LINEUPS_LOCKED: "El once inicial ya está guardado y no se puede modificar. Registra los cambios como eventos del partido.",
  LINEUPS_NOT_LOCKED: "Confirma y guarda primero las alineaciones con Continuar antes de registrar el partido.",
  LINEUPS_INCOMPLETE: "Revisa titulares, capitanes, formación y dorsales de ambos equipos antes de guardar el once inicial.",
  INVALID_FORMATION: "Escribe una formación válida: las líneas deben sumar diez jugadores sin contar al portero.",
  KEEPER_KIT_CONFLICT: "El portero debe usar un color principal diferente al del equipo.",
  PREMATCH_LINEUPS_ONLY: "El partido aún no inicia. Puedes guardar alineaciones; los tiempos, eventos, marcador y firmas se registran cuando esté en curso.",
  TACTICS_LINEUP_MISMATCH: "Las posiciones del campo deben coincidir con los titulares iniciales. Revisa la alineación.",
  TACTICS_TEAM_OUT_OF_SCOPE: "La formación no corresponde a los equipos de este partido.",
  TOO_MANY_STARTERS: "Cada equipo puede tener hasta once titulares iniciales en este formato.",
  INVALID_SUBSTITUTION_ORDER: "Revisa el orden de los cambios: quien sale debe estar en cancha y quien entra debe estar en banca. Un jugador sustituido o expulsado no puede volver a entrar.",
  PLAYER_NOT_ELIGIBLE: "Un jugador dejó de estar habilitado. Revisa los motivos de bloqueo y corrige la convocatoria.",
  JERSEY_REQUIRED: "Indica el dorsal del partido de cada jugador convocado.",
  DUPLICATE_JERSEY: "Hay dorsales repetidos dentro de un equipo. Corrígelos antes de guardar.",
  INVALID_CAPTAIN: "El capitán debe pertenecer a los convocados de su equipo.",
  SCORE_EVENTS_MISMATCH: "El marcador debe coincidir con los goles registrados. Revisa los eventos y el cierre.",
  INVALID_PARTICIPATION_TIMES: "Hay tiempos de participación incompatibles. Revisa las entradas, salidas y eventos del mismo periodo.",
  INVALID_SIGNATURE_REFERENCE: "Una firma ya no corresponde a esta captura o no está disponible. Vuelve a capturar las firmas.",
  MATCH_STATE_BLOCKED: "El estado actual del partido no permite guardar esta captura. Consulta el partido actualizado.",
  REPORT_LOCKED: "Esta cédula ya no admite edición normal.",
  CLOSED_SEASON: "La temporada está cerrada. La cédula solo puede consultarse.",
  INVALID_PAYLOAD: "Revisa los datos de la captura antes de volver a guardar.",
};
export function reportErrorMessage(code: string) {
  if (code==="REPORT_OPERATION_TIMEOUT" || code==="OPERATION_UNAVAILABLE") return "El servidor no pudo terminar a tiempo. Conservamos la operación; consulta su acuse antes de reenviarla.";
  return messages[code] ?? "El servidor rechazó la captura. Revisa sus datos y consulta el partido actualizado.";
}

export function preparationErrorMessage(error: unknown) {
  if (error instanceof Error && error.name==="TimeoutError") return "La preparación tardó demasiado. Conservamos tus capturas anteriores. Reintenta con conexión; la copia nueva aún no está lista.";
  const code=error instanceof Error ? error.message : "";
  if (code==="SESSION_EXPIRED") return "Tu sesión venció. Inicia sesión con la misma cuenta y vuelve a preparar el partido.";
  if (code==="REPORT_OPERATION_TIMEOUT" || code==="OPERATION_UNAVAILABLE") return "El servidor no pudo preparar el partido a tiempo. Reintenta; la copia nueva aún no está lista.";
  if (code==="OFFLINE_RESOURCES_INCOMPLETE" || code==="OFFLINE_WORKER_NOT_READY") return "No terminó la descarga de los recursos sin conexión. Conservamos tus capturas. Reintenta con conexión.";
  if (error instanceof Error && error.name==="QuotaExceededError") return "No hay espacio suficiente en este navegador. Libera espacio sin borrar capturas pendientes y vuelve a preparar el partido.";
  if (code==="FORBIDDEN" || code==="PREPARATION_DENIED") return "No tienes acceso para preparar este partido. Revisa tu sesión y la designación arbitral.";
  return "Preparación incompleta. No borres tus capturas. Comprueba la conexión y el almacenamiento del navegador y vuelve a intentarlo.";
}

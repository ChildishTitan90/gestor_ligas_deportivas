# Cierre directo de la cédula arbitral — avance (9 dic 2026, rama `main` local, sin push)

## Causa raíz del 409 `CONFIRMATION_REQUIRES_SAVED_DRAFT`
1. El acuse (`offline/sync.client.ts` → `acknowledge`) guarda en IndexedDB el `fileId` de cada firma subida.
   La pantalla (`report-device-workspace.tsx` → `apply`) conserva su propia copia del reporte y no copia esos `fileId`.
   La siguiente edición se escribe con `writeLocalReport`, que tampoco los conserva: la referencia se pierde.
2. «Finalizar» encolaba `confirm` sin un guardado previo del mismo contenido. Su intento (`prepareReportAttempt`)
   veía firmas sin `fileId`, las volvía a subir con identificadores nuevos y el borrador del cierre ya no coincidía
   con el guardado del servidor.

## Cambios
- `offline/closure.ts`: `bindClosureToSavedDraft` (el cierre reutiliza el borrador acusado y sus firmas si el contenido
  sin firmas coincide), `keepSignatureReferences` y `canonicalJson`.
- `offline/store.client.ts`: `savedDraft` en la copia local; `writeLocalReport` conserva los `fileId` acusados.
- `offline/sync.client.ts`:
  - «Finalizar» encola guardado + cierre cuando hace falta, y no encola dos cierres.
  - El acuse registra `savedDraft`.
  - Antes de enviar, el cierre se enlaza a ese borrador.
  - Ante `CONFIRMATION_REQUIRES_SAVED_DRAFT` hay una sola reconstrucción automática (guardado + cierre), y
    `resolveRejectedClosure` permite reintentar o retirar el cierre sin pasar por «Comparar versiones».
- `report-device-workspace.tsx`:
  - `apply` conserva los `fileId`.
  - Nuevos estados: «Borrador recibido por el servidor», «Cierre pendiente» (bloquea la edición) y «Cédula finalizada».
  - Nuevos botones: «Guardar y finalizar de nuevo» y «Seguir editando la cédula».
- Textos: «Finalizar y enviar cédula», «Sí, finalizar cédula», «Cédula finalizada». Se retiran «Solicitar confirmación» y «sujeto a confirmación».
- El servidor no cambia: se conservan `CONFIRMATION_REQUIRES_SAVED_DRAFT`, las versiones, los permisos y la validación de firmas.

## Validación
- `offline/closure-queue.test.ts` (incluida en `test:match-report-client`) prueba la cola real con IndexedDB en memoria
  y un servidor simulado que aplica la regla del 409. Cubre:
  - guardado con firmas y después finalizar con la copia vieja de la pantalla;
  - finalizar sin guardado previo;
  - finalizar sin conexión y después reconectar;
  - pérdida de la respuesta del cierre;
  - recuperación del 409.
  Pasan las 5. Con el código anterior fallan las 5: la copia vieja borra los `fileId`.
- `test:match-report-client`, `test:match-report-tactics`, `test:match-report-ui` (Chrome con datos sintéticos), `tsc` y ESLint: aprobados.

## Pendiente
- Desplegar el cambio. El dispositivo afectado en producción conserva su cierre rechazado. Con esta versión verá
  «Guardar y finalizar de nuevo»: guarda y finaliza sin volver a firmar si sus firmas siguen en la copia local.
  Si antes usó «Revisar mis eventos y notas», esa acción dejó las firmas vacías y habrá que firmar una vez.
- No se tocó la cédula de producción.

## Sesión «vencida» al iniciar el tiempo (9 dic 2026)
- Causa en código: `refreshIdentityToken` (`src/server/auth/token.ts`) devolvía un token vacío ante cualquier error al
  validar la sesión, y NextAuth 4 escribe ese token y borra la cookie: un fallo transitorio cerraba la sesión.
  En producción el pool tiene `max: 2` (`connection-options.ts`) y la validación esperaba conexión solo 2 s
  (`maxWait` por defecto) mientras el inicio del partido ocupaba otra. No hay logs de producción revisados: falta
  confirmar con `[auth] SESSION_UNAVAILABLE` en los logs del hosting.
- Cambios:
  - Un error transitorio conserva la identidad en la cookie. En esa petición no hay usuario (`unavailable`) y las
    rutas responden 503 `SESSION_UNAVAILABLE`, no 401.
  - Una sesión revocada o vencida se sigue cerrando.
  - `validateIdentitySession` espera hasta 10 s por una conexión.
  - `SessionActivity` reintenta en vez de declarar vencida la cédula. Al volver a iniciar sesión, la cédula retira
    el aviso y envía lo pendiente. El botón pasa a ser «Revisar sesión y enviar pendientes».
- «Capturar en línea sin descargar» está disponible en el listado y en la pantalla de preparación
  (`?modo=en-linea`). No guarda copia en el dispositivo.
- Validación: `token-unavailable.test.ts` (en `test:session-policy`), `test:match-report-client`,
  `test:match-report-ui`, `test:auth` (97 pruebas), `test:pdgld149` y `test:match-report-offline`; además `tsc`
  y ESLint. No se probó en producción.

## Tabla pública: posiciones y flechas en vivo (9 dic 2026)
- Decisión del usuario: posiciones consecutivas del 1 al N según el orden de la tabla publicada, sin posiciones compartidas.
- El cálculo oficial no cambia. Entre equipos empatados en todos los criterios, el número sigue el orden visual y es provisional.
- Las flechas en vivo comparan ese número con el orden proyectado (puntos, DG, GF). Ante igualdad se conserva el orden vigente.
  Ejemplo: Getafe 4.º con 2–0 en vivo → ↑3; Osasuna, Rayo y Real Madrid ↓1.
- Validación: `standings-preview.test.ts` (en `test:standings`) y `test:standings-workspace` con Chrome y PostgreSQL desechable.

## Finalizar en modo en línea sin mensaje (9 dic 2026)
- Causa: en «Capturar en línea sin descargar», «Finalizar» enviaba el cierre con cambios sin guardar (p. ej., observaciones y
  firmas nuevas). El servidor respondía `CONFIRMATION_REQUIRES_SAVED_DRAFT` y la pantalla quedaba con «Reintentar misma
  operación», que repetía el mismo rechazo.
- Corrección (`report-workspace.tsx`): si la captura difiere de la última revisión con acuse, primero se guarda (con firmas)
  y después se finaliza esa revisión. Ante ese mismo 409, el reintento hace guardar y finalizar. Al terminar se muestra
  «Cédula finalizada. El servidor registró el resultado oficial …».
- Validación: `test:match-report-ui` (27) y `test:pdgld149` (integración real con Chrome, confirmación en línea).
  No hay prueba automatizada que firme de nuevo después de editar en modo en línea.

## Constancia al finalizar y requisito del reloj (9 dic 2026)
- En línea, al recibir el acuse del cierre, la captura se sustituye por la constancia «Cédula finalizada». Muestra el
  marcador oficial y dos acciones: «Volver a mis partidos» y «Consultar cédula» (vista sin edición).
- El resumen aplica la misma regla que el servidor (`CLOCK_STILL_RUNNING`): con el reloj iniciado y sin terminar, indica
  «Termina el segundo tiempo…» y no permite finalizar. Antes mostraba «Captura completa» y el rechazo solo aparecía arriba.
- El resultado de Finalizar se repite junto a los botones del pie.
- Sin cierre acreditado, el partido sigue «En curso» en Mis partidos y «En vivo» en el portal: no hay resultado oficial
  y la tabla no cambia. Al acreditarse se recalcula la tabla del grupo (cada cédula, sin esperar al fin de la jornada).
  El portal se refresca cada 15 s.
- Validación: `test:match-report-ui` (27), `test:match-report-client` (11) y `test:pdgld149`. Esta última incluye el
  cierre en línea hasta la constancia y el bloqueo con reloj en curso en Chrome real.

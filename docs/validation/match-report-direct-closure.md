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

## Tabla pública: posiciones compartidas y flechas en vivo (9 dic 2026)
- El cálculo oficial no cambia: un equipo sin posición oficial (`rank` nulo) es uno empatado en todos los criterios.
- La vista pública muestra la posición compartida: 1 + equipos con más puntos, mejor DG o más GF. No inventa desempates. Ejemplo:
  Getafe 1, Osasuna y Rayo 2 (compartida), equipos en cero 4 (compartida). Tabla inicial: todos 1.
- Las flechas en vivo usan esa posición y siempre indican cuántos lugares. Ante igualdad se conserva el orden vigente.
- Implementación: `displayPositions` / `projectedPositionChanges` en `standings-preview.ts`.
- Validación: `standings-preview.test.ts` (en `test:standings`) y `test:standings-workspace` con Chrome y PostgreSQL desechable.

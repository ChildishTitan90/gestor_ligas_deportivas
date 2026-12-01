# PDGLD-161: origen de expediente y reenvío

Fecha: 29/11/2026. Comando ejecutado: `npm run test:standings-confirmation`. Resultado: exit 0.

Entorno: PostgreSQL 15 desechable con migraciones, rol limitado `gestor_ligas_preview` y provisión/RLS del runner. Actores y datos sintéticos. Base demo y servidor del usuario no modificados; contenedor retirado por el runner al finalizar.

Se amplió la cédula firmada del fixture con un incidente SERIOUS_INCIDENT descrito y se confirmó mediante el escritor público real `mutateReport`. No se insertó a mano el expediente para este caso.

Comprobado:
- Confirmación deja cédula CONFIRMED y partido FINISHED.
- El incidente grave genera exactamente un expediente con referencia CEDULA-<eventId>, temporada, actor de apertura, descripción y vínculo a la cédula correctos.
- La expulsión separada genera su propio expediente: dos expedientes totales adicionales, uno por incidencia pertinente.
- Tres confirmaciones concurrentes de la misma operación y un reenvío posterior devuelven el mismo acuse y no duplican expedientes.
- Otro actor no reutiliza la operación. Cambiar contenido o confirmar de nuevo con otra operación se rechaza.
- Un fallo inyectado después de abrir expedientes revierte cédula, eventos, resultado, partido, clasificación, expedientes, auditoría y acuse. La ruta exitosa usa los efectos reales.

Límites: prueba a nivel de servicio con actores reales de la base, no sesión HTTP ni clics en pantalla. Firmas/almacenamiento usan el transporte sintético del runner; no acredita Supabase remoto. No sustituye pruebas de modificaciones, multas/bajas, navegación o vigencia pendientes de la PDGLD-160. No se consultó develop y no se hizo commit ni push.

Archivos: `tests/integration/match-reports.ts` y `tests/integration/standings-confirmation.ts`. Se reutiliza el runner existente; no se agregan proveedores externos.

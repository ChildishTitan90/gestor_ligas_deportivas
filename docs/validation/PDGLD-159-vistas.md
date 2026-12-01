# PDGLD-159: revisión de vistas con datos sintéticos

Fecha: 29/11/2026. Cambios locales sin commit ni push.

## Alcance y resultado

Se ejecutaron en Chrome aislado las pruebas de `CasePreview` y `EvidenceDownloads`, sin tocar datos del servidor de desarrollo del usuario. Ambas pasaron antes del último ajuste visual. Las respuestas, identidades y archivos son sintéticos; no hubo autenticación real, consultas de expedientes ni entrega desde Supabase. El arnés de descargas muestra de forma visible que las respuestas están simuladas.

Comando reproducible: `npm run test:disciplinary-case-ui` (ahora incluye ambos archivos de prueba).

| Componente | Comprobación ejecutada |
| --- | --- |
| Demostración de expedientes | Información disponible, búsqueda vacía, detalle y revisión; error conserva motivo; revocación retira datos y captura; operaciones oficiales deshabilitadas. |
| Descargas | Anexo disponible, lista vacía, error de servicio, acceso denegado y éxito simulado. |
| Teclado | Acceso con Tab, activación con Enter, indicador visible de foco; foco en título al abrir expediente. |
| Tamaños y temas | 1440 y 390 px, claro y oscuro; sin desbordamiento horizontal en los estados capturados. |

## Capturas y revisión visual

Capturas locales en `../../.artifacts/discipline/`: `available-*`, `detail-*`, `review-*`, `error-*`, `denied-*` y `evidence-{available,error,denied,success,empty}-*`.

Se inspeccionaron directamente la bandeja de escritorio en claro, revisión móvil en oscuro y denegación de descarga móvil en oscuro. La demostración conserva el aviso de datos ficticios. Se detectó que el botón de descarga carecía del tamaño y espaciado compartidos; se añadieron altura mínima, bordes redondeados, relleno y estado deshabilitado. No se modificaron estilos globales.

## Pendiente después de la revisión

La ejecución solicitada después del ajuste del botón no fue autorizada. Por ello, el resultado aprobado y las capturas existentes corresponden a la versión ANTERIOR a ese ajuste. También se añadió la captura del estado vacío de la demostración en la última revisión del test; esa captura todavía no se generó. Repetir el comando y revisar las capturas actualizadas antes de cerrar este punto.

No acredita páginas completas con ManagementShell, sesiones reales, lector de pantalla, permisos/RLS remotos, entrega real de archivos ni resolución oficial. El almacenamiento remoto permanece pendiente por bucket inexistente, conforme a la nota para Vic en `../architecture/PDGLD-159-contrato-expediente.md`.

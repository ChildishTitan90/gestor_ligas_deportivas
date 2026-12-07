# PDGLD-161 — Recorrido real con PostgreSQL 15

Fecha: 2026-11-30. Revisión detenida a petición del usuario tras indicar que lo veía bien y solicitar guardar las pruebas.

## Entorno y reproducción

- Aplicación Next.js real en http://localhost:3099, sesiones de autenticación reales y PostgreSQL 15 desechable con migraciones.
- Preparación: `node scripts/discipline-walkthrough.mjs`.
- Datos sintéticos: `tests/integration/disciplinary-walkthrough-seed.ts`. No usar este sembrado en bases compartidas o productivas.
- Directorio de compilación separado mediante AUTH_TEST_RUN; no se sustituyó la conexión de la aplicación habitual.
- Navegador integrado, tamaños 390 × 844 y 1440 × 1000. Tema oscuro observado. Se restauró el tamaño del navegador al terminar.

## Comprobaciones realizadas en pantalla

1. Comisión: inicio de sesión, menú de disciplina, listado de cinco expedientes y consulta de origen, propuesta e historial.
2. Móvil: detalle y formulario visibles sin desbordamiento horizontal (ancho interior 390, scrollWidth 375).
3. Motivo obligatorio: al enviar vacío, el foco pasó a decision-reason y el campo reportó valueMissing.
4. Teclado: desde el motivo, Tab llegó al botón de registro con contorno visible; Enter envió la decisión.
5. Guardado real: se mostró Resuelto y Versión 1 · Propuesta validada, motivo, autoridad, cantidad 2 y acuse. Al recargar permaneció una resolución visible.
6. Capturista con rol de Comisión: pudo consultar otro expediente abierto, pero no apareció el formulario de decisión; se mostró la explicación de separación de funciones.
7. Secretaría: el menú mostró Evidencias autorizadas sin acceso a las decisiones. La bandeja vacía explicó que no había anexos disponibles.
8. URL directa de expediente con Secretaría: mostró Expediente no disponible, sin revelar incidencia ni propuesta.
9. Escritorio: se observaron menú lateral, detalle e historial. Se utilizaron cierre de sesión y nuevo ingreso reales para cambiar de perfil.

Acuse sintético observado: 60fa2b86-6d8b-4315-a99e-f1cf2458ed30. Es referencia de esta ejecución temporal, no un dato productivo ni estable para futuras ejecuciones.

## Alcance y límites

Este recorrido sí usó pantalla, sesión, servicios y PostgreSQL reales. Los datos de negocio son ficticios; no se sustituyeron las respuestas del servidor por simulaciones. Las capturas se mostraron en la conversación, pero no se exportaron como archivos de evidencia; este documento conserva la bitácora del recorrido.

No se completó la matriz visual de todos los perfiles: faltaron Presidencia, delegados, cuenta sin rol y Comisión de otra liga desde navegador. Sus casos de servicio se documentan por separado en PDGLD-161-seguridad.md. Tampoco se probó descarga real (el entorno no tenía anexos), caída de red, versión obsoleta desde dos ventanas, modificación/rechazo desde pantalla ni tema claro. La validación del usuario no convierte estos pendientes en pruebas ejecutadas.

PostgreSQL 17 sigue pendiente para la suite ampliada. Preview/RLS y almacenamiento privado remoto siguen pendientes para Vic. Los consumidores PDGLD-28/88/77/87 se documentan en PDGLD-161-referencias.md.

## Evidencia relacionada

- [Origen del expediente](PDGLD-161-origen-expediente.md)
- [Decisiones](PDGLD-161-decisiones.md)
- [Seguridad](PDGLD-161-seguridad.md)
- [Consistencia](PDGLD-161-consistencia.md)
- [Referencias y consumidores pendientes](PDGLD-161-referencias.md)

Pruebas, scripts y documentación guardados localmente. Sin commit, push ni consulta de develop.

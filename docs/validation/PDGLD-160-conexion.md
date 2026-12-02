# PDGLD-160: conexión cédula, expediente y artículo

Verificación del 29/11/2026. Cambios locales, sin commit ni push.

## Cambios

Se conserva la consulta del reglamento vinculado al grupo/fase, su versión aprobada y el artículo de ese reglamento. Se añadió comprobación de que el equipo de la incidencia sea local o visitante del partido; la huella de propuesta incorpora también incidencia, cédula, partido y descripción, además de las versiones existentes. Los cambios de fuente invalidan el envío previamente preparado.

## Pruebas ejecutadas

`node scripts/test-discipline-isolated.mjs`: 11 pruebas aprobadas en PostgreSQL 15 temporal (10 subpruebas y su contenedor). Datos sintéticos; restricciones y triggers activos. No se deshabilitaron para preparar los escenarios.

- Reglamento en borrador y parámetro pendiente: no generan propuesta ni permiten resolver.
- Artículo perteneciente a otro reglamento: bloqueado.
- Fuente de artículo sin confirmar: PostgreSQL impide aprobar el reglamento; tampoco genera propuesta.
- Reglamento y artículo aprobados: no se modifican en sitio; requieren el mecanismo de nuevas versiones.
- Cambio de versión de cédula: rechaza la propuesta anterior sin crear resolución.
- Cédula sin confirmar o temporada de expediente incompatible: propuesta bloqueada; no expone origen ajeno.
- Otra liga, falta de autoridad y mismo capturista/resolutor: rechazo.
- Se mantienen pruebas de rollback, acuse, concurrencia, historial y descarga con almacenamiento simulado.

TypeScript aprobado sobre el cambio de servicio. Esta evidencia verifica servicios y relaciones persistidas; los expedientes se preparan como fixture. No acredita el recorrido HTTP completo desde el cierre de la cédula, PostgreSQL 17, RLS de Preview ni almacenamiento real. La integración del cierre que abre el expediente debe conservar sus propias pruebas y enlazarse en la verificación final.

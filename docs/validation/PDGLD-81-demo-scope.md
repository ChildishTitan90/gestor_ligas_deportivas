# PDGLD-81: alcance de la demostración local

## Datos y pantallas disponibles

`scripts/seed-premier-demo.sql` carga en `gestor_ligas_dev` una liga llamada
**Premier League · Demostración**. Los nombres de clubes y canchas son
reconocibles; las personas, fechas, encuentros, marcadores y hechos de juego
son ficticios. `scripts/seed-portal-local-demo.mts` crea cuentas sintéticas de
programador, presidencia, Secretaría y árbitro dentro de esa misma liga, junto
con cédulas y resultados de ejemplo. En la última comprobación local había
seis resultados marcados como publicados, uno aprobado pendiente de publicar,
uno en borrador y una tabla ficticia de ocho equipos visible en el portal.

Estas pantallas sirven para revisar diseño, navegación, filtros por fecha,
categoría y equipo, detalle de partido, cronología, alineaciones y tabla. Los
estados `PUBLISHED` de esta base corresponden **solo a la liga ficticia local**;
no representan una aprobación de una liga real ni una publicación remota.

| Evidencia local | Qué permite concluir | Qué no acredita |
| --- | --- | --- |
| Capturas Premier en escritorio o móvil | Apariencia, legibilidad y navegación con datos variados | Origen real de partidos, autorización de campos por una liga real o permisos de Preview |
| Filas ficticias `PUBLISHED` en `gestor_ligas_dev` | La consulta pública puede leer copias con ese estado en la base local | Separación de funciones y RLS con el rol restringido remoto |
| Borrador y revisión ficticios | Se pueden representar los estados para revisar mensajes | Aprobación institucional de contenidos o política de campos por liga |
| Tabla y cédulas de ejemplo | Se ven marcador, cronología, alineación y posiciones | Corrección oficial completa, recálculo validado o actualización automática remota |

## Comprobaciones que quedan para el cierre

1. Recorrido con sesiones reales de programador, presidencia y Secretaría de
   una misma liga: proponer, aprobar, publicar y consultar como visitante.
2. Comprobar con PostgreSQL y el rol restringido de Preview que otra liga no
   puede leer o publicar la copia, y que la página anónima no lee la cédula
   privada. El plan está preparado en `scripts/preview/runtime-plan.mjs`, pero
   aún no se aplicó al Preview remoto por falta de conexión administrativa y CA
   en este equipo.
3. Confirmar una corrección oficial y comprobar en una sola transacción el
   resultado, la clasificación y la nueva versión pública, incluido reenvío y
   reversión ante fallo.
4. Implementar y comprobar la retirada con motivo, autor y fecha. Verificar que
   desaparezca de listado, detalle y caché, también por enlace directo. Una
   captura del estado vacío no demuestra por sí sola esa retirada.

Hasta completar esos puntos, las capturas Premier se citan únicamente como
**evidencia visual de demostración local**. La lista de sancionados permanece
fuera del portal; no se usan datos de expedientes para rellenar estas vistas.

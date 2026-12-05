# PDGLD-188: consulta como invitado en local

Fechas: 2026-12-03 y 2026-12-04. Entorno: aplicación local en `http://localhost:3000/futbol`, PostgreSQL local `gestor_ligas_dev`. Datos de Premier League marcados como demostración.

## Comprobación realizada

- Se abrió el portal sin iniciar sesión. Mostró `Premier League · Demostración`, la temporada `2026/27 · Demo`, seis partidos publicados y la tabla de posiciones.
- En PostgreSQL se compararon las publicaciones de esa liga: seis resultados `PUBLISHED`, un resultado `DRAFT` (Liverpool vs. Chelsea), un resultado `REVIEW` (Aston Villa vs. Manchester City) y una tabla `PUBLISHED`. Los dos encuentros sin publicar no aparecieron entre los seis partidos del invitado.
- La versión visible `e8bcf2d7` coincidió con el identificador de la publicación de resultados más reciente (`e8bcf2d7-cde1-4ec6-922e-1e73191ec149`).
- El filtro por Arsenal mostró únicamente sus dos encuentros. La fecha 2026-11-11 redujo el resultado a Arsenal vs. Newcastle United; 2026-11-15 mostró el estado sin coincidencias. `Limpiar filtros` restauró los seis encuentros. La categoría disponible fue `Primera División`.
- La nueva búsqueda encontró Premier League al escribir `premier`, no devolvió resultados para un nombre sin publicación y permitió abrir `/futbol?liga=fe6ac9e5-cc4b-472a-a588-bdd11b82e8b2`. La vista conservó la liga y versión correspondientes.
- `npm run typecheck` y `git diff --check` pasaron después de los cambios.
- El 4 de diciembre se cargaron publicaciones sintéticas de programación en `DEMO Liga de contraste` y `DEMO Liga de Fútbol Morelia`, solo en la base local. Como invitado, el selector mostró esas dos ligas y Premier League. Se abrió Premier y se comprobó que conserva sus seis resultados y su versión propia. La carga directa de datos sintéticos no acredita el recorrido de aprobación y publicación.
- Se abrió Tottenham Hotspur vs. Arsenal y la pestaña Alineaciones. Los 11 titulares de cada equipo aparecieron en una cancha. Como las copias publicadas antiguas no incluyen posiciones, la pantalla indicó expresamente que la ubicación es ilustrativa. Al seleccionar a Óscar Santos Romero se abrió su ficha con el gol publicado. Las cédulas nuevas que sí incluyen posiciones usan las coordenadas guardadas.
- Se retiró la lista duplicada bajo la cancha. Los goles publicados de Óscar Santos Romero, Bruno Flores García y Daniel Torres Martínez mostraron su símbolo junto al dorsal. Una prueba del componente comprobó también asistencia, amarilla y roja por doble amarilla; los códigos se conservan en las publicaciones nuevas y las copias anteriores usan sus etiquetas conocidas.

## Recálculo de tabla y corrección oficial del marcador (2026-12-04)

Se ejecutó `node --conditions=react-server --import tsx scripts/check-portal-recalculation-correction-local.mts` contra PostgreSQL local `gestor_ligas_dev`. La base Premier de demostración tenía una tabla publicada, pero su reglamento seguía en borrador y sin parámetros. La prueba agregó temporalmente los parámetros de puntos y desempate y lo aprobó **dentro de una transacción que se revirtió**.

- El servicio de recálculo generó la versión interna 1. La publicación de tabla conservó su identificador de versión, estado y copia de datos; no apareció otra publicación de tabla.
- Una corrección autorizada por Secretaría cambió el marcador en la transacción y generó una nueva publicación de resultado con la versión incrementada y referencia a la anterior. La publicación anterior quedó retirada. Reenviar la misma operación devolvió el acuse previo sin duplicar corrección ni publicación.
- Tras revertir la transacción, se comprobó que la consulta pública, las publicaciones y el historial de correcciones seguían exactamente como antes. `npm run typecheck` pasó.

Esta prueba verifica los servicios y sus copias en PostgreSQL local. La corrección exitosa desde la pantalla y la respuesta HTTP pública posterior a una corrección confirmada siguen para el recorrido final; el entorno Preview remoto sigue pendiente de Vic.

## Móvil, teclado y foco (2026-12-04)

Con la aplicación local encendida, se revisó `/futbol` como invitado en un ancho de 390 px. La búsqueda, los filtros, el detalle y la alineación se acomodaron sin desplazamiento horizontal de toda la página; la tabla mantiene su propio desplazamiento dentro de la tarjeta. La búsqueda `contraste` ofreció coincidencias: flecha abajo mantuvo el foco en el campo y marcó la primera opción, Enter abrió `DEMO Liga de contraste` y Escape cerró las sugerencias.

Se detectó que al abrir un partido el foco caía en el cuerpo de la página. Ahora entra en `Volver a partidos`, las flechas cambian entre `Cronología` y `Alineaciones` con el panel anunciado por su pestaña, y al volver el foco regresa al encuentro desde el que se abrió. Se comprobó en el navegador con teclado y contorno visible. No se usó un lector de pantalla en esta revisión.

## Alcance pendiente

La comprobación de alternancia entre ligas solo cubre datos sintéticos locales; no demuestra aislamiento en Preview. La retirada mediante formulario, su efecto inmediato en la consulta pública y la ausencia de enlaces privados se comprobaron localmente el 4 de diciembre, con el alcance descrito en `PDGLD-187-security.md`. El recorrido completo con Storage y permisos de Preview remoto sigue pendiente de esa conexión.

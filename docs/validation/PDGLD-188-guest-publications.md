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

## Alcance pendiente

La comprobación de alternancia entre ligas solo cubre datos sintéticos locales; no demuestra permisos de publicación ni aislamiento en Preview. La publicación y retirada completas, sesiones de los perfiles internos y permisos de Preview remoto se comprobarán en el recorrido integrado final.

# Portal público: estado del partido y resumen de goles y expulsiones

Registro del 9 de diciembre de 2026.

## Decisión

- Cada partido muestra una etiqueta de estado: **En vivo**, con un punto que parpadea solo si no está activado el movimiento reducido, o **Finalizado**. Aparece en la tarjeta del listado y en el detalle. La etiqueta es texto; el color solo la refuerza. Los demás estados (Programado, Pendiente de reprogramar…) se siguen mostrando como texto.
- Cuando el estado tiene más información, como «datos provisionales» o «resultado pendiente de publicación», esa parte se conserva junto a la categoría y la jornada.
- Resumen de goles y expulsiones, solo en el detalle del partido:
  - Goles agrupados por jugador, con sus minutos («Daniel Álvarez 13′, 48′»).
  - El autogol cuenta para el rival y lleva «(p.p.)».
  - Las expulsiones (tarjeta roja) se marcan con un rectángulo rojo.
  - No se incluyen asistencias ni amonestaciones; siguen en la cronología.
- Tarjeta del listado: solo equipos, marcador y etiqueta de estado. Se probó con los goleadores debajo y se retiró a pedido del usuario: la tarjeta se veía saturada.
- Detalle, al estilo de un marcador deportivo:
  - Debajo del marcador, separado por una línea.
  - Los goles del local van alineados a la izquierda, los del visitante a la derecha y el balón en la columna central.
  - Las tarjetas rojas forman un grupo aparte, con el ícono de tarjeta en la columna central.
  - Los nombres no llevan ícono propio.
- Lector de pantalla: las listas del detalle se anuncian como «Goles de <equipo>» y «Tarjetas rojas de <equipo>».
- Se genera automáticamente con los mismos eventos de la cronología: no hay captura aparte. Los datos salen de los eventos ya publicados (en vivo provisional o resultado oficial); no se consulta nada privado. Si un partido finalizado no tiene eventos publicados, no se muestra el resumen.

## Implementación

- `src/features/public-portal/match-highlights.ts`: `matchPhase`, `statusDetail`, `matchHighlights` y `eventTime` (funciones puras).
- `src/features/public-portal/components/match-highlights.tsx`: `MatchPhaseBadge` y `MatchHighlights`.
- `football-portal.tsx` usa la etiqueta en la tarjeta y en el detalle, y el resumen solo en el detalle.

## Verificación

- Pruebas unitarias: `match-highlights.test.ts` y `components/match-highlights.test.tsx` (marcado del detalle y de la etiqueta), ambas en `test:standings`. Cubre los estados, el agrupamiento por jugador, el autogol al rival, la expulsión y la exclusión de asistencias y amarillas.
- Navegador integrado con la base local de desarrollo (datos de demostración) en `/futbol`:
  - Tarjetas «Finalizado» y «En vivo».
  - Detalle en vivo con goleadores bajo su equipo.
  - Tema oscuro y claro.
  - Escritorio (1280 px) y móvil (375 px) sin desplazamiento horizontal.
- `test:standings-workspace` (Chrome y PostgreSQL desechable): aprobado en la segunda ejecución. La primera se detuvo con un error del protocolo de Chrome («Inspected target navigated or closed»).
- Pendiente: no hubo datos con tarjeta roja publicada para revisar el grupo de rojas a ojo; su marcado está cubierto por la prueba de renderizado. Tampoco se probó el recorrido con teclado de las tarjetas, que no cambió (siguen siendo botones).

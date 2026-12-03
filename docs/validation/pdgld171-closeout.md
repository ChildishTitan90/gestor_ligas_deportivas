# PDGLD-171 — Pasos para completar la entrega

Esta lista corresponde únicamente a contrato y vistas. PDGLD-172 implementa la aplicación real y PDGLD-173 valida la integración completa; no se exige incorporarlas a esta subtarea.

## Interpretación de los criterios

PDGLD-171 pide registrar las decisiones que requieran validación y mantener protegida la regla no confirmada. Por tanto, un pendiente documentado no se presenta como aceptado ni obliga a inventar una respuesta para cerrar las vistas. El responsable/revisor debe aceptar el contrato de esta etapa y la frontera exacta con PDGLD-172. El prototipo no acredita autorización operativa, conciliación privada, almacenamiento ni aplicación reales.

La usuaria ya aprobó el diseño, incluido el botón único para elegir CSV/XLSX. La matriz de vistas y el contrato están enlazados abajo. La entrega se prepara como PR en borrador: la usuaria conserva cuándo solicitar revisión, hacer merge y cambiar Jira. No se enviaron mensajes ni solicitudes de revisión a personas mediante herramientas.

## Lo que se deja preparado

- Contrato por entidad, entrada/salida, estados, contexto, identidad, incidencias y autoridad por acción; campos y claves aún propuestos se identifican expresamente.
- Vista aprobada con lectura local real CSV/XLSX, mapeo, incidencias, selección protegida, resumen y confirmación simulada, sin aplicar datos.
- Pruebas unitarias de contrato/parsing/aislamiento y recorrido completo en Next/Chrome. El pipeline llama `npm run test:import-preview` y `npm run test:import-preview-isolated`; el segundo crea/cierra su propio servidor de loopback y no usa PostgreSQL ni credenciales habituales.
- Los mapeos incompletos, repetidos y de campos ajenos quedan rechazados también en el schema del contrato propuesto.
- Evidencia de móvil/escritorio, ambos temas, teclado/foco, archivos positivos y negativos, y descargas cotejadas byte a byte.

## Pasos de la usuaria

1. Abrir el PR en borrador entregado y comprobar su CI. Todavía no marcar la actividad como Hecho.
2. Cuando decida pedir revisión, cambiar el PR a «Ready for review» y solicitar a Víctor la revisión del contrato y de los pendientes protegidos. Esta es la aceptación técnica de la etapa, distinta de la aprobación visual ya dada.
3. Pedir que la revisión quede registrada en el PR. Víctor debe indicar qué propuestas acepta y qué decisiones siguen explícitamente pendientes para PDGLD-172: columnas/claves por entidad, atomicidad y parciales, ventana inicial y retención/permisos/adaptadores. No se necesita pedirle que implemente PDGLD-172 para revisar las vistas. Si solicita cambios en PDGLD-171, aplicarlos y volver a ejecutar los controles afectados.
4. Con revisión aprobada, criterios de etapa aceptados y CI del último commit exitoso, realizar el merge hacia develop. Si develop avanzó, actualizar la rama y repetir controles antes de integrar. El merge no cambia Jira automáticamente.
5. Adjuntar en PDGLD-171: enlace del PR, SHA integrado, CI, contrato/matriz y aceptación del revisor. Marcar **solo PDGLD-171** como Hecho cuando su aceptación quede registrada. PDGLD-39/172/173 mantienen sus condiciones propias.

## Texto breve para la solicitud de revisión

> Víctor, ya aprobé visualmente las vistas de PDGLD-171. ¿Puedes revisar el contrato, los permisos propuestos y la frontera con PDGLD-172 en este PR? Los formatos/claves, atomicidad, ventana inicial y retención que siguen abiertos están identificados y no habilitan efectos. Necesito que registres qué aceptas para esta etapa y qué debe seguir protegido hasta PDGLD-172. La conciliación y confirmación de la vista son simuladas; este PR no aplica registros.

## Evidencia

- [Contrato e inventario de servicios](../architecture/import-preview.md).
- [Matriz y recorrido](pdgld171-preview.md).
- [Aprobación visual y revisión local](pdgld171-commit-review.md).
- `pdgld171/final-unit.txt`, `final-browser.txt`, `final-typecheck.txt` y `final-lint.txt`: comprobaciones previas a publicar; el resultado remoto se registra en el PR, sin confundirlo con pruebas locales.

El resultado del CI remoto y la ausencia de conflictos no sustituyen la revisión independiente ni la aceptación de la etapa. No hay transiciones Jira ni merge efectuados por el agente.

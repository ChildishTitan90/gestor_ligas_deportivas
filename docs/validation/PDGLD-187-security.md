# PDGLD-187 · Seguridad del portal público

## Reglas conectadas en local

| Entrada | Control |
| --- | --- |
| `/futbol` sin sesión | Solo lee publicaciones `PUBLISHED` con tipos `SCHEDULE`, `RESULTS` y `STANDINGS`. Valida esquema estricto, entidad de origen y referencia de versión; no entrega `public_data` completo ni campos de archivos. La página usa lectura dinámica sin caché persistente. |
| `/portal/publications` por URL directa | Exige sesión operativa y una concesión de los perfiles de programación, presidencia, secretaría o superadministración. La Comisión disciplinaria no obtiene borradores deportivos por su permiso `portal:CREATE` para sanciones. |
| Listas de administración | Filtran por liga y perfil. Los partidos pendientes de propuesta se consultan solo con `SCHEDULER`. Los botones de aprobar y publicar se muestran según la concesión de la misma liga. |
| Acciones directas | Proponer exige `SCHEDULER`, aprobar exige presidencia y publicar o retirar exige presidencia, secretaría o superadministración. Cada acción comprueba el recurso, la liga, la temporada, el rol y la persona dentro de la transacción. Una concesión ligada a un club no sirve para estas acciones de liga. |
| Retirada | Exige motivo y guarda responsable y fecha. El portal deja de servir la versión retirada; se invalida `/futbol`. |
| Archivos | El portal no publica rutas ni claves de almacenamiento ni ofrece descarga de firmas, cédulas o evidencias. Las rutas privadas existentes exigen sesión y autorizan de nuevo el archivo y su recurso aun cuando se invoquen por URL directa. |

## Comprobaciones pendientes

- Ejecutar el recorrido local con sesiones reales, URLs directas y los perfiles sin permiso, incluido otro club y otra liga.
- Ejecutar las pruebas de PostgreSQL 15 y 17 con el rol limitado y RLS, incluidos reenvíos y concurrencia. Se dejaron para la revisión final solicitada por el PO.
- Vic debe aplicar `scripts/preview/runtime-plan.mjs` en Preview remoto y comprobar allí lectura, aprobación, publicación, retirada y denegación por URL directa. El cambio local del plan no modifica Preview por sí mismo.
- Verificar las rutas de archivos privados en Preview con Storage real. No se agregaron archivos públicos al portal.

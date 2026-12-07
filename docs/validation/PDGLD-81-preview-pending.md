# Portal público: provisión pendiente de Preview

El plan de `scripts/preview/runtime-plan.mjs` ya incluye las lecturas de copias
publicadas y las escrituras que usan la propuesta, aprobación, publicación y
corrección autorizada del marcador. El acceso sigue pasando por los servicios
del backend y la autorización por liga; esto no concede a visitantes lectura de
cédulas o tablas privadas.

En el equipo actual no existen `PREVIEW_OWNER_URL` ni `PREVIEW_CA_CERT_PATH` en
el proceso. Tampoco existe el certificado de la ruta predeterminada, que
pertenece al equipo de Vic. Por tanto, **no se aplicó ni se comprobó el plan en
Preview remoto**. La base `gestor_ligas_dev` solo contiene datos ficticios para
el recorrido local; no es evidencia de los permisos remotos.

Cuando quien administra Preview proporcione la conexión propietaria y la CA
del proyecto de pruebas por el canal privado del equipo:

1. Configurar `PREVIEW_OWNER_URL` y `PREVIEW_CA_CERT_PATH` solo en el proceso,
   sin copiarlos al repositorio ni al PR.
2. Ejecutar `npm run preview:maintain -- check`. El script exige TLS, el
   proyecto `loaztwwpwsaqzdtdtvvj`, su marcador de pruebas, RLS e historial de
   migraciones consistente.
3. Si existen migraciones pendientes, aplicar el procedimiento de migración
   protegido antes de provisionar permisos. No usar `db push`, `reset` ni
   `migrate resolve` para saltar conflictos.
4. Ejecutar `npm run preview:maintain -- provision --apply loaztwwpwsaqzdtdtvvj`
   y repetir `npm run preview:maintain -- check`.
5. En el recorrido final, usar `gestor_ligas_preview` con RLS para comprobar
   propuesta → aprobación → publicación → consulta anónima y corrección de
   marcador. Registrar también acceso denegado entre ligas y a la cédula
   privada. Este recorrido queda reservado para el cierre, por petición del PO.

La provisión remota requiere la conexión administrativa y su CA; ninguna
cuenta local de demostración sustituye esos datos.

## Correcciones del PR y alcance de la comprobación

- La generación de programación selecciona solo nombre y estado del equipo y
  estado del club; evita solicitar columnas privadas de `teams` al rol Preview.
- El plan permite insertar `reviewed_by`, `published_by`, `published_at` y
  `previous_publication_id` al reemplazar una publicación aprobada.
- `tests/integration/publication-preview-acl.test.mjs` comprobó en la base
  local existente una inserción con esas cuatro columnas mediante un rol
  restringido y RLS, dentro de una transacción revertida.
- `scripts/check-portal-regressions-local.mts` comprobó en la misma base que
  un resultado oficial conserva la cancha oculta y que una liga con una
  publicación anterior sigue visible pese a 401 publicaciones ajenas más
  recientes. La transacción también se revirtió.
- La aceptación de cédula en PostgreSQL 15 y 17 del CI ahora incluye el
  recorrido con rol Preview/RLS: publicación de programación con cancha oculta
  y eventos en vivo, guardado desde Chrome, actualización provisional,
  confirmación y una sola publicación oficial con cancha oculta.
- La prueba de programación `test:scheduling:preview` se ejecuta en el CI con
  PostgreSQL 15 y 17, rol Preview y RLS, para detectar lecturas de columnas
  fuera del plan antes de integrar. No se ejecutó localmente porque crea un
  contenedor y una base nueva, que el PO pidió evitar en su equipo.

Estas pruebas locales no modificaron Preview remoto. El resultado de la nueva
ejecución de CI se debe registrar tras subir este commit.

## Segunda revisión de CI

La ejecución del commit `073cf7c` mostró que la programación con rol Preview y
RLS ya genera y recupera una propuesta en PostgreSQL 15 y 17. Los checks de
migraciones aún fallaron más adelante: el listado de equipos para inscripción
lee `reference_number`, ausente de la ACL de lectura de `teams`. Se agregó
solo esa columna y una lectura explícita en la prueba de Preview.

La aceptación de cédula se detuvo antes del nuevo caso de publicación: una
prueba previa asignaba participación de primera mitad antes de iniciar el
reloj. Ahora sella la alineación, inicia el reloj y luego guarda la
participación. La prueba de migración de distribución ya elige una temporada
que no esté cerrada para su ensayo reversible.

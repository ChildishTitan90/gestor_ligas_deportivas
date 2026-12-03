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

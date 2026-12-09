# Tabla pública acumulada — 9 de diciembre de 2026

La autorización inicial conserva preparación, separación de personas y permisos existentes. Una tabla publicada autoriza su actualización con resultados oficiales del mismo grupo y temporada. Consultar otro corte no pide publicar nuevamente.

La confirmación normal, incomparecencia y corrección oficial llaman al cálculo acumulado dentro de su transacción. Se conserva la publicación anterior y la referencia a la nueva versión. La nueva copia indica `automatic`; esto no valida automáticamente la clasificación deportiva para clasificar a la liguilla. El recálculo manual conserva la copia pública. La retirada usa el candado del grupo y detiene las actualizaciones.

No cambia el esquema ni requiere migración. Usa las columnas del plan de permisos integrado en develop. No se aplicaron cambios a Supabase ni se desplegó en Vercel.

Comprobaciones ejecutadas:

- `node --conditions=react-server --import tsx scripts/check-portal-recalculation-correction-local.mts`: PostgreSQL 15 local existente, corrección oficial, lectura pública actualizada, reenvío sin duplicados, retirada y reversión de todos los datos de prueba.
- `node --conditions=react-server --import tsx --test src/features/public-portal/server/public-read.test.ts`: 3 pruebas aprobadas; lector con cliente simulado.
- `npx tsc --noEmit`: aprobado.

Se amplió `tests/integration/standings-workspace.ts`, ejecutado por el runner existente del CI, con reenvío, retirada y consulta de otro corte. Esa suite completa y el recorrido visual aún no se han repetido en esta revisión. La prueba local ejecutada usa conexión propietaria; no acredita por sí sola permisos del entorno remoto.

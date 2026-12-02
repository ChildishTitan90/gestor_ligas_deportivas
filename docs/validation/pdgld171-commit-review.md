# PDGLD-171 — Preparación de revisión del commit local

02/12/2026. Diseño aprobado por la usuaria mediante «ya lo apruebo», después del ajuste de descarga única CSV/XLSX. Esta aprobación autoriza preparar la entrega local; no se solicitó revisión al equipo, no se abrió PR y no se publicó la rama. Los cambios de estado en Jira siguen a cargo de la usuaria.

## Contenido para revisar

Contrato propuesto, vista de desarrollo `/dev/imports`, lector local CSV/XLSX, mapeo de cinco entidades, vista por fila, selección excluyente de incidencias, resumen recuperable y confirmación simulada. Ejemplos sintéticos descargables desde un solo botón con selección de formato. Reutilización del shell, controles, temas y diálogo del Gestor. No contiene aplicación definitiva de registros.

La revisión local comprobó:

- Guarda de ruta exclusiva de desarrollo y omisión del monitor solo para esa ruta exacta. Producción y las demás rutas mantienen el monitor; ninguna API queda exenta de sesión/autoridad.
- No hay consultas ni escrituras a BD, proveedores o almacenamiento remoto. La vista trabaja con memoria local y catálogos sintéticos señalados en pantalla; no finge un acuse del servidor.
- Límites de archivo/expansión, rechazo de estructuras XLSX no admitidas y fórmulas, errores de mapeo, duplicados y ambigüedades excluidos, selección explícita e invalidación del acuse simulado al cambiar selección.
- Solo se incluyen fixtures sintéticos y evidencia del recorrido. No incluye `.env`, credenciales, `skills-lock.json`, esquema ni migraciones/permisos de producción. El repositorio original permanece intacto.
- La comparación con develop 0c6e7ca conserva la entrega de expediente disciplinario #77 y los cambios previos de MFA/liguilla. No se encontraron bloqueos locales para este alcance de contrato y vistas; esto no equivale a revisión independiente del equipo.

## Verificación

`npm run test:import-preview`: 17 pruebas aprobadas, cero fallos; incluye la regresión del monitor compartido. `test:import-preview-browser` reproduce el recorrido sobre el servidor local de Next: Chrome real, 390/1280 claro/oscuro, foco/teclado, menú móvil y diálogo; descargas CSV/XLSX cotejadas byte a byte. El resultado aprobado está en `pdgld171/download-browser-results.txt` y el código verificado se identifica por SHA-256 en `pdgld171/environment.json`. No se atribuye validez a intentos incompletos anteriores.

Typecheck aprobado. Lint sin errores, con 20 advertencias ya presentes en los archivos de disciplina integrados desde develop. No se ejecutó CI remoto porque no hubo push; los comandos nuevos de prueba no se presentan como suites ya conectadas al pipeline. Véase [matriz y recorrido](pdgld171-preview.md).

## Decisiones y etapas siguientes

Víctor debe concretar columnas/formatos/claves de conciliación, unidad atómica y parciales, excepción inicial de ventana si existe, retención privada, permisos y adaptadores. La importación definitiva corresponde a PDGLD-172 y la aceptación integral a PDGLD-173; la aprobación visual no los acredita. No se propone cerrar PDGLD-39/171 por este commit.

El siguiente paso requiere la indicación de la usuaria para publicar o solicitar revisión al equipo. Hasta entonces, la entrega permanece local y la vista continúa disponible para probarla.

# Operación de Wallet Web Personal

Este documento reúne los procedimientos operativos y las notas de comportamiento detallado
que acompañan al código: entorno local, sandbox con respaldo propio, importadores, migraciones,
sesiones, ingesta de correos y despliegue. Para una presentación de la aplicación y su
arquitectura, ver [README.md](README.md).

Regla general: el código ejecutable y las migraciones versionadas son la fuente de verdad. No
ejecutar migraciones, importaciones, scripts destructivos, deploys ni cambios de variables en
Vercel sin una solicitud explícita, y nunca imprimir valores de secretos.

## Precisión numérica

En todo el repositorio, redondeá los valores numéricos que se presentan al usuario a un
máximo de dos decimales. Aplicá la regla en la interfaz, los reportes y las exportaciones
de consulta. Redondeá una sola vez al presentar el resultado y conservá la precisión
necesaria en los cálculos intermedios, las cotizaciones guardadas y los respaldos
restaurables. Para mostrar importes, usá `formatMoney` de `shared/money.ts`.

## Comportamiento desplegado

La API persiste cuentas, records, categorías, settings, deudas y reglas
recurrentes, tarjetas y sus consumos/pagos, tags, goals y reservas, presupuestos,
inversiones y planes de cuotas. El cliente recarga el estado canónico después de
cada mutación; una falla de recarga se informa sin presentar datos viejos como
una operación completamente actualizada.

Las plantillas reutilizables de movimientos también se guardan en PostgreSQL,
se incluyen en el respaldo y se administran desde Configuración → Gestión de
plantillas. Guardar una
plantilla conserva importe, moneda, destinos, categoría, una etiqueta y notas.
Usarla abre un borrador en Movimientos con fecha y conversiones actuales; el movimiento requiere
confirmación. Los destinos archivados exigen elegir un reemplazo. Un guardado
fallido conserva el formulario para corregirlo o reintentar; los envíos pendientes
siguen protegidos frente a doble clic.

Needs review marca movimientos para verificar y conserva una etiqueta amarilla;
no excluye actividad financiera válida de saldos e informes. Cancelled sí la
excluye. Si falta una conversión, no se supone una relación 1:1: una cotización
primaria congelada de cero indica conversión pendiente y no suma al reporte
en esa moneda. Los importes conocidos de cuenta o tarjeta conservan su impacto.

El contrato vigente y generado está en [`contracts/openapi.yaml`](contracts/openapi.yaml).
`docs/` contiene roadmap y decisiones de producto; no describe por sí solo el
comportamiento desplegado.

## Mejoras de uso

- **Overview** muestra el disponible de la cuenta principal después de las reservas
  y tres totales del período por cierre de estado de cuenta. Debajo se cargan las
  gráficas de saldo y gastos por categoría al abrir la vista. El botón del ojo
  oculta importes, gráficas y detalles hasta volver a mostrar los saldos o salir
  de la vista. El bloqueo de sesión sigue siendo una acción aparte.
- La campanita junto a agregar reúne movimientos por revisar, deudas próximas o
  vencidas y estados de tarjeta cerrados con saldo pendiente, incluidas tarjetas
  archivadas.
- Cuentas: tarjetas de cuenta con sus importes disponibles y reservados;
  guardado de cambios con protección frente a doble clic y reintentos parciales.
- Tarjetas: apertura del estado exacto desde las notificaciones y advertencias
  al 80%/100% del límite.
- Movimientos: cola de revisión global, independiente del período y los filtros;
  un segundo clic, quitar su filtro de estado o elegir Status > All recupera el
  período y los filtros anteriores, incluso Needs review manual y después de
  navegar a otra vista. Clear all y Reset siguen
  limpiando los filtros de forma explícita. Duplicación como
  borrador nuevo, con fecha y cotizaciones actuales, sin copiar pagos de deuda.
- Análisis: Top merchants después de los cuatro bloques originales; diez
  comercios principales, frecuencia e importe medio según el período
  y las preferencias del reporte. Usa gastos WalletRecord con cotizaciones congeladas;
  muestra compras brutas, sin restar devoluciones ni volver a sumar consumos vinculados.
- Metas: importe restante y aportes orientativos diarios/semanales hasta la fecha
  objetivo; distingue metas vencidas, completas y conversiones pendientes. Edición
  y cierre desde el detalle: completar libera las reservas restantes en sus
  cuentas originales, conserva gastos e historial y detiene la captura automática.
  La operación es atómica y se puede cerrar antes de alcanzar el importe objetivo.
- Deudas: filtros por vencidas, próximos 7/30 días y avisos de vencimiento;
  una deuda sin importe definido conserva esa indicación.
- Inversiones: cartera por moneda y actualización persistida de valoración,
  incluido valor cero, preservando coste, moneda y fecha originales.
- Datos: diagnóstico de referencias/conversiones/revisión/categorías desde el
  respaldo completo; vista previa CSV por moneda y respaldos JSON fechados.
  El recibo indica cuándo se solicitó la descarga; comprobar el archivo descargado.
- Ajustes: caducidad automática de sesión y bloqueo manual.
  Bloquear elimina la sesión y la caché financiera del navegador.

Las mejoras se verifican en el sandbox local. Publicarlas y aplicar migraciones
en producción son pasos operativos separados.

TanStack Query mantiene las lecturas por entidad en una caché en memoria por sesión.
Al iniciar la sesión, el provider elimina la clave anterior `wallet-dataset-cache` de
`localStorage`. El arranque siembra la referencia y la primera página de Records;
saldos, metas, reportes y tarjetas consumen agregados completos del servidor. Una
página nunca representa todo el historial. Bloquear aborta solicitudes y borra la
caché de esa sesión.

El repositorio está organizado por agregado bajo `server/db/`; las operaciones
reciben la DB como primer argumento. El router crea como máximo un cliente por
request y rechaza cuerpos de unlock inválidos antes de consultar la base. El
límite de desbloqueo conserva cinco fallos por IP y agrega veinte globales por
ventana de quince minutos. Un desbloqueo válido no borra el contador global.
El perfil por defecto conserva el formato y las sesiones existentes. La revocación
remota sigue desactivada. El archivo financiero está activo de forma independiente.

## Cuotas de tarjeta

La migración `0027_card_installments` agrega metadatos de cuotas y la vista
`spending_records`. La 0028 protege compras pagadas y guarda las condiciones del ciclo.

- Abrí **Records** y creá o editá el gasto por el importe total. Elegí la tarjeta y tocá el
  calendario junto a **Payment type**. El indicador **Installments** aparece al pasar el
  cursor o enfocar el botón. Elegí de 2 a 60 cuotas sin intereses y el primer cierre.
- **Use schedule** copia el plan al borrador. Podés corregir el importe antes de guardar.
  El servidor comprueba el cierre esperado y guarda la compra y el plan en un solo lote.
  Los centésimos sobrantes se distribuyen entre las últimas cuotas.
- El filtro **Installments** busca en todo el período. El indicador **1/3 paid** expresa
  cuántas cuotas están totalmente cubiertas. El cronograma muestra también pagos parciales.
  Desde el resumen, el detalle resalta el número de cuota imputado y conserva el acceso
  a la compra original. **Manual plans** es un contador independiente.
- Una compra usa todo el límite desde el inicio. Los reportes permiten comparar el total
  en la fecha de compra con la suma correspondiente al cierre. El disponible bancario
  respeta el impacto original y evita volver a descontar un importe ya reservado.
- Para reprogramar un plan sin pagos abrí el indicador. **Switch to one charge** y luego
  **Restore single charge** lo devuelven a un cargo único. Se conservan el importe y la
  compra. No se redistribuyen cuotas con pagos o devoluciones. Anulá un pago únicamente
  si corresponde al hecho real. Para un plan ya pagado en parte no hay un reembolso automático.
- Las tarjetas previas a 0028 conservan UTC. Al crear una tarjeta se puede usar
  `America/Montevideo`. Los cambios de regla conservan los cierres y vencimientos ya
  pactados. Dos estados con el mismo cierre pueden tener vencimientos distintos.
  Revisá el calendario antes de confirmar si el banco imputa la compra al cierre siguiente.

## Saldos, deudas y metas

**Accounts** separa disponible a la fecha, reservas y proyección. Una fecha futura se
incluye en la proyección y pasa al saldo efectivo al llegar el día. Una transferencia
o pago en la misma moneda requiere importes equivalentes. Para otra moneda se usa una
conversión válida o se deja explícito que está pendiente. El alta, la edición y la
importación aplican estos controles.

Cuando una deuda tiene pagos, conserva su moneda y dirección. El cambio de saldo requiere
un motivo. **History** muestra el saldo anterior, el nuevo, el motivo y la fecha junto con
el acceso a sus movimientos. Pausar suspende los avisos y permite pagos voluntarios. Un
intento anulado queda identificado y no vuelve a debitar al reintentarlo.

En **Goals → Edit goals** se puede marcar **Also link existing expenses in this range**.
La vista previa cuenta los gastos elegibles y devuelve una huella de la selección. Confirmar
guarda la regla y los vínculos juntos. Si los gastos cambiaron hay que revisar el nuevo
conteo. Se respetan vínculos anteriores y fondos ya reservados. Cancelar la confirmación
conserva el borrador y no escribe.

## Archivo y recuperación

**Settings → Archive** reúne las bajas por fecha y tipo. Los datos se recuperan con sus
identificadores originales. Si una dependencia ya no está disponible, resolvé primero el
motivo que indica la fila. La consulta también informa cuántas referencias históricas de
deuda no tienen un padre localizable, sin intentar asignarlas a otra deuda.

| Elemento                           | Al archivar o anular                                                       | Al recuperar                                                                                 |
| ---------------------------------- | -------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Cuentas, tarjetas y etiquetas      | Salen de los selectores activos. Se conserva el historial.                 | Se validan las referencias y posibles conflictos de nombre.                                  |
| Categorías                         | La vista previa informa las reasignaciones o la fusión del árbol.          | La recuperación no deshace reasignaciones ni una fusión.                                     |
| Deudas                             | Se conserva la relación con sus pagos.                                     | Vuelven a contar en los totales correspondientes.                                            |
| Reglas recurrentes                 | Dejan de generar deuda.                                                    | Vuelven pausadas para revisar las fechas.                                                    |
| Metas y presupuestos               | Archivar una meta libera los fondos y archiva sus presupuestos asociados.  | Se recuperan por separado. Las reservas liberadas no se recrean.                             |
| Inversiones y planes manuales      | Se conservan los importes y el progreso.                                   | La fila vuelve a la vista.                                                                   |
| Movimientos                        | Se excluyen de los cálculos activos.                                       | Solo se permite la recuperación individual si no requiere reproducir operaciones vinculadas. |
| Consumos y devoluciones de tarjeta | Se valida la relación con pagos, devoluciones y registros de Wallet.       | Solo se recuperan movimientos independientes elegibles.                                      |
| Pagos de tarjeta                   | **Void** conserva el comprobante, la clave del intento y las asignaciones. | Se validan el estado de cuenta y el saldo disponible antes de reponer el mismo pago.         |

La eliminación de plantillas, los reemplazos explícitos de conjuntos de vínculos y la
limpieza de datos operativos temporales son diferentes del archivo financiero. Restaurar
un respaldo completo sí reemplaza los datos de la billetera y requiere confirmación.

## Respaldos por partes

En **Data → JSON backup**, la descarga comprueba la huella del conjunto, el tamaño y el
formato. Si los datos cambian durante la exportación se pide reiniciar la descarga. El
recibo local indica qué se preparó. Comprobá que el archivo se guardó efectivamente y
protegelo como información financiera privada. El JSON descargado está en texto claro.

La restauración admite hasta 32 MiB de JSON y valida el contenido antes de habilitar
**Restore confirmed backup**. La casilla de reemplazo es obligatoria. El navegador
comprime y cifra la carga. Las partes quedan asociadas a la sesión en
`wallet_transfer_parts` y vencen a los 30 minutos. Se limpian al procesar nuevas cargas.
La clave se envía al confirmar el conjunto. El servidor verifica las partes, la huella,
las referencias y los cronogramas antes de reemplazar la base en una transacción.

Una carga incompleta o vencida no reemplaza la billetera. Volvé a seleccionar el archivo
si se interrumpió la transferencia. Conservá el respaldo actual antes de reemplazarlo.
El comprobante de éxito incluye cantidades y huella. Las partes y los contadores de acceso
son operativos y quedan fuera del JSON.

## Tipos de categoría

La migración aditiva `0024_category_kind` agrega `categories.kind` y lo
inicializa según los movimientos vigentes y las compras de tarjeta. Una
categoría usada exclusivamente para ingresos o gastos recibe ese tipo. Las
categorías sin evidencia, de uso mixto o de sistema quedan en `both`.

Antes de una aplicación autorizada, ejecutá `npm run db:preflight` con el
archivo de entorno y la huella de endpoint verificados. El preflight debe
reportar únicamente `0024_category_kind` pendiente y
`categoryKindReadyToApply: true`. Desde ese mismo entorno verificado,
`npm run db:migrate` aplica la migración registrada. Volvé a ejecutar el
preflight y comprobá que ya no haya migraciones pendientes.

La app desplegada sigue leyendo y editando categorías durante la transición.
El campo de tipo aparece cuando la base tiene la columna. Los tipos limitan
las opciones en los formularios. Los movimientos previos, los cálculos de
reportes y la ingesta conservan sus reglas. Los respaldos nuevos incluyen
el tipo y los anteriores se pueden restaurar con el valor por defecto.

## Precisión de importes

Los importes se redondean a centésimos antes de validar y guardar movimientos,
pagos, transferencias y demás operaciones monetarias. Los medios centésimos se
redondean alejándose de cero. Las cotizaciones y los cálculos intermedios
conservan la precisión necesaria para obtener el importe final.

`0025_money_precision` fija `record_templates.amount` en `numeric(14, 2)`,
la misma escala usada para los importes históricos. Para aplicarla, verificá
que `npm run db:preflight` liste solo esta migración pendiente y muestre
`moneyPrecisionReadyToApply: true`. Después de `npm run db:migrate`,
comprobá `moneyPrecisionSchemaReady: true` y que no queden migraciones pendientes.

## Funcionalidades nuevas

- Búsqueda global: botón de búsqueda o `Ctrl/Cmd+K` para encontrar cuentas,
  tarjetas, categorías, metas, deudas, inversiones y movimientos, o abrir acciones
  rápidas. Buscar movimientos limpia filtros anteriores y abre todo el historial.
  La búsqueda ignora mayúsculas y acentos; los movimientos se buscan en Records
  mediante filtros paginados del servidor.
- Gestión de categorías en `/settings/categories`: los contadores de uso incluyen
  referencias directas de todas las tablas. La vista de confirmación suma los
  contadores de todo el árbol. Las categorías archivadas se pueden consultar
  con **Show archived** y aparecen en modo de solo lectura.
- Plantillas: gestión en Configuración para guardar, editar, reutilizar y quitar
  configuraciones sin modificar el historial financiero. Los nombres son únicos
  sin distinguir mayúsculas ni espacios exteriores y se admiten hasta 100 plantillas.
- Asistente de presupuestos: en Análisis propone límites mensuales a partir de
  tres meses completos anteriores, incluyendo meses sin gastos, con margen e
  importes editables. Los nuevos presupuestos se aplican todos los meses; el mes
  elegido sólo determina el período de cálculo y no puede ser futuro. Usa los
  gastos WalletRecord y sus cotizaciones congeladas, según las preferencias del
  reporte; excluye compras directas de Tarjetas sin WalletRecord. Agrupa
  subcategorías y bloquea categorías que se superponen con presupuestos activos.
  Guarda cada selección por separado; ante fallos muestra lo confirmado y
  concilia el estado actual antes de reintentar. El lote completo no es atómico.

La tabla de plantillas requiere la migración `0018`. La regla de revisión
informativa y la conciliación de datos existentes requieren `0019` antes de
desplegar esta versión. La migración conserva cancelaciones y eliminaciones;
un saldo de deuda inconsistente se rechaza en vez de ocultarlo con un ajuste.
No se corrigen automáticamente cotizaciones antiguas ambiguas de correos: deben
verificarse manualmente. Tampoco se reconstruyen consumos de reservas antiguos
a partir de intenciones de movimientos en revisión: se conserva el libro de
reservas registrado y cualquier discrepancia histórica requiere revisión.
El estado real de las migraciones en producción debe comprobarse en el destino;
la comprobación de 2026-11-14 confirmó 0000–0022 aplicadas, con hashes CRLF
históricos verificados para 0015–0020. No repetirlas ni modificar el journal;
volver a ejecutar el preflight antes de cualquier ampliación futura.
El sandbox aplica las migraciones sólo a su base local al iniciar.

## Verificación del refactor

`npm run check` incluye formato versionado, lint con tipos, pruebas locales,
build y verificación del contrato generado. `npm run format` aplica Prettier;
`npm run format:check` sólo verifica. El índice usa LF.

Las pruebas usan hasta dos workers aislados. Un clúster `embedded-postgres`
por ejecución corre en un proceso hijo y contiene una plantilla migrada; cada archivo recibe una base
sintética independiente. PGlite sigue cubriendo el sandbox. No se conecta Neon
ni se leen credenciales productivas. Las pruebas de providers usan Testing
Library con jsdom; otras pruebas de vistas conservan temporalmente el renderer.

## Pruebas de navegador

La suite Playwright usa el build de producción local o el servidor de desarrollo, el
router real, PostgreSQL en memoria y un buzón simulado. El host es `127.0.0.1:4175`.
El puerto tiene que estar libre. Las pruebas comprueban la marca de datos sintéticos
antes de escribir. El servidor cierra al terminar y se conservan capturas de fallos
en `test-results/`, fuera de Git y del despliegue.

```powershell
npm ci
npm run check
npx playwright install chromium
$env:WALLET_TEST_DIST="1"
npm run test:e2e
Remove-Item Env:WALLET_TEST_DIST
```

En Windows también se puede usar Chrome instalado en su ubicación habitual. Sin
`WALLET_TEST_DIST` se usa Vite y se omiten solo los casos que miden archivos del build.
CI comprueba la revisión y la huella del archivo principal y ejecuta los recorridos
con Chromium. Incluyen la carga automática de las gráficas en Overview, el regreso
a un reporte, la edición en cuotas, pagos y archivo,
carga de respaldos, bloqueo entre pestañas, metas y avisos desconocidos. Las pruebas
de accesibilidad usan axe en los dos temas y verifican también foco y anchos móviles.

Para diagnosticar demoras de PostgreSQL embebido, ejecutá `npm test -- --reporter=verbose`
con `WALLET_TEST_PROFILE=1` y repetí con `WALLET_TEST_WORKERS=1` para comparar. El modo
normal conserva dos workers. No reutilices bases inicializadas entre corridas.

## Setup Local

Para reproducir el QA con datos completamente sintéticos, sin respaldo personal:

```powershell
npx tsx scripts/sandbox/qa.ts
```

Abrir http://127.0.0.1:4175 y usar `wallet-local-test`. Este entorno aplica las
migraciones a PostgreSQL en memoria y usa la API real. No carga `.env`, no toca
`.local-wallet/` y bloquea conexiones externas. Incluye cuentas, categorías con
scroll, pendientes nuevos/anteriores, tarjetas con/sin estado pendiente y una
meta con gastos fuera de la primera página de Records. Sus
cambios sobreviven a una recarga del navegador y desaparecen al detenerlo:

```powershell
curl.exe -X POST http://127.0.0.1:4175/__qa/stop
```

Para pruebas aisladas con un respaldo personal, usar el sandbox:

```powershell
npm install
npm run sandbox:setup -- --backup "$env:USERPROFILE/Downloads/wallet-backup.json"
npm run sandbox
```

Abrir http://127.0.0.1:4173 y desbloquear con el código de prueba
`wallet-local-test`. El simulador de correo está en
http://127.0.0.1:4173/__sandbox. Permite crear avisos Itaú/Automation Wallet,
configurar destinos, ejecutar `processPendingEmails` y volver un thread a
pendiente para probar reintentos y duplicados. Ejecuta los archivos actuales de
`mail-service/`, no envía correos ni accede a Gmail real.

La API usa el router y repositorio reales, PostgreSQL embebido (PGlite), las
migraciones del proyecto y el driver Neon HTTP con transporte local. Los datos
persisten en `.local-wallet/`, ignorado por Git. No carga `.env` ni credenciales
de producción; bloquea conexiones externas de la API, incluida clasificación
OpenAI. Las conversiones requieren una cotización guardada o un importe convertido explícito.

```powershell
npm run sandbox:stop
npm run sandbox:setup -- --reset
npm run sandbox:check
```

El reset requiere detener el servidor y restaura la copia inicial del respaldo;
conserva la base anterior en `.local-wallet/db-before-reset-*`. Para reemplazar
el snapshot, agregar `--backup <ruta>` al reset. Nunca modifica el archivo
original de Descargas. Si ya existe una base, el setup no la reemplaza sin
`--reset`. Un lock impide abrir la misma base en dos procesos.
La restauración valida e importa una base provisional antes de reemplazar la
activa; si el snapshot falla, conserva la base, el buzón y el respaldo anteriores.
Después de un cierre forzado, verificar que el proceso esté detenido antes de
eliminar `.local-wallet/process.lock`; los locks viejos no se borran automáticamente.

Un snapshot reproduce únicamente los datos que exportó la wallet y nunca incluye
secretos. Un respaldo antiguo puede carecer de reglas privadas de comercios,
eventos de ingesta y filas archivadas; el respaldo completo actual conserva
reglas, claves de procesamiento e historial archivado. PGlite permite probar SQL, persistencia y rollback,
pero usa una sola conexión; las carreras entre varias conexiones deben validarse
posteriormente contra un PostgreSQL de pruebas independiente.

Para el entorno tradicional conectado a una base Neon:

```powershell
npm install
```

Crear `.env.local` con:

```txt
DATABASE_URL="postgresql://..."
API_TOKEN="token-largo"
SESSION_SECRET="secreto-independiente-para-firmar-sesiones"
SESSION_TTL_SECONDS="3888000"
INGEST_API_TOKEN="otro-token-largo"
OPENAI_API_KEY="opcional-para-clasificar-comercios-desconocidos"
OPENAI_MODEL="gpt-6-luna"
```

El archivo `.env.local` esta ignorado por git.

Las nuevas sesiones duran 45 días por defecto (3.888.000 segundos). Las sesiones ya emitidas
conservan su vencimiento; volver a desbloquear la app emite un token con la nueva duración.

## Comandos

```powershell
npm run dev
npm run build
npm run lint
npm run test
npm run check
npm run api:spec
npm run api:spec:check
npm run benchmark:api
npm run db:generate
npm run db:migrate
npm run db:import-wallet-records
npm run db:import-merchant-rules
```

El unlock siempre valida contra `API_TOKEN`; no existe un bypass de desarrollo.
El token maestro se intercambia por una sesión firmada de duración limitada;
el navegador guarda esa sesión, no el token maestro. La ingesta usa un token
independiente y no acepta la sesión de usuario.

Para probar la app completa con endpoints reales en local, usar Vercel Dev:

```powershell
npx vercel dev --listen 3001
```

El CLI puede pedir login la primera vez. Una vez levantado, entrar a
`http://localhost:3001` y desbloquear con `API_TOKEN`.

## Tarjetas de crédito

Cada tarjeta tiene una moneda de límite y una regla de cierre. La fecha de un gasto
sin cuotas usa el calendario del navegador. Para un plan por cierre se usa el día
de facturación pactado, aunque consultes desde otra zona. Las nuevas compras pueden
usar una regla distinta de la de los estados anteriores. Se puede superar el límite
con advertencia. Un pago sin estado asignado conserva su impacto bancario y se
identifica como crédito sin imputar, sin saldar cuotas arbitrariamente.

`GET /api/cards/summaries` devuelve el resumen agrupado. `GET /api/cards/{id}/activity`
pagina compras y pagos sin recortar los totales. La primera página devuelve el resumen y
la proyección. Las siguientes usan `view=history` para traer solo las filas y su avance.
La consulta completa sigue disponible por defecto. `GET /api/cards/{id}/schedule`
resuelve el plan de una sola compra. El gráfico de consumo tiene reintento local.
Para los avisos bancarios consultá la [guía de correo](mail-service/README.md).

## Destino de producción

`vercel.json` fija `npm run build:vercel`, un único router, las reescrituras de
`/api/*` y el límite de 60 segundos. El proyecto necesita `DATABASE_URL`, `API_TOKEN`
y un `SESSION_SECRET` independiente. Para importar correo también necesita
`INGEST_API_TOKEN`. El script de build comprueba el destino antes de compilar en
producción y obtiene la revisión de Git. No cambia la configuración remota.

Para una instalación propia, usá primero una base nueva y comprobá el host y el nombre
de base en el panel del proveedor. En tu copia, reemplazá únicamente la constante
`fingerprint` de `scripts/production-target.ts` por la huella de tu destino confirmado.
El siguiente comando local solo calcula esa huella. No publica ninguna URL. Comprobá que
la terminal no herede otra `DATABASE_URL`, ya que tiene prioridad sobre el archivo.

```powershell
node --env-file=.env.local --import tsx --input-type=module -e "import {productionTargetFingerprint} from './scripts/production-target.ts'; console.log(productionTargetFingerprint(process.env.DATABASE_URL))"
```

La huella combina host sin el sufijo del pooler y ruta de base. Cambiarla en una
instalación existente requiere confirmar por separado la identidad de la base.
Una discrepancia detiene el despliegue. No la sustituyas por la del entorno que acaba
de fallar. En una base vacía, aplicá las migraciones completas con `npm run db:migrate`
usando el entorno de destino. El procedimiento siguiente es para una base ya en 0027.

## Migración 0028 y publicación

1. Verificá el respaldo recuperable y las pruebas, incluido `npm run db:check`.
   El chequeo reconstruye el snapshot de Drizzle en memoria y detecta SQL
   adicional. `0026_card_mail_settings` habilita los avisos de tarjeta y 0027 agrega cuotas.
2. Ejecutá la primera comprobación, que es de solo lectura. Para avanzar deben ser
   verdaderos `targetVerified`, `databaseMatchesConfiguredPath` e `integrityReadyToApply`,
   y `pendingMigrations` debe contener únicamente `0028_wallet_integrity`.
3. Solo con autorización de migración ejecutá la segunda línea. El aplicador bloquea y
   compara el journal, ejecuta el DDL en un lote y verifica el resultado. No repara
   movimientos ni elimina filas históricas.
4. Repetí el preflight. Exigí `integritySchemaReady`, `baselineAlreadyApplied` y
   `pendingMigrations` vacío. Si se pierde la respuesta comprobá primero el estado.
   El aplicador reconoce una migración completa y se detiene ante un estado intermedio.

```powershell
npm run db:preflight -- --production --env-file .env.local
npm run db:migrate:integrity -- --production --apply --env-file .env.local
npm run db:preflight -- --production --env-file .env.local
```

La FK `records.debt_id` usa `NOT VALID` para conservar las referencias antiguas y controlar
las nuevas. Una restauración puede conservar un identificador huérfano en `legacy_debt_id`
sin inventar un padre. La migración agrega controles sobre compras pagadas e importes,
zonas y reglas de facturación, historial de ajustes, preferencias de clasificación y
almacenamiento temporal de respaldos. No activa la revocación de sesiones.

Publicá la revisión probada de `main` con el proyecto Vercel vinculado. CI y la compilación
de producción generan `/version.json` con `commit`, `entry` y `sha256` del JavaScript de
entrada. Cuando Vercel indique que la revisión está lista, ejecutá `npm run release:verify`
desde ese mismo commit. Se comprueban el manifiesto, la carga real del archivo en la página,
su huella y el router público sin enviar credenciales. El origen se fija en
`scripts/verify-deployment.ts` para evitar enviar peticiones a un destino arbitrario. Sin sesión,
`/api/health` y `/api/records/<uuid>` deben devolver 401 y una ruta desconocida de
`/api/` debe devolver 404. Exigí respuesta JSON y `X-Request-Id`. Ante una regresión,
conservá la base y desplegá una revisión compatible con 0028. Una versión que desconoce
las anulaciones y el índice de vencimientos puede interpretar mal los pagos.

## API

Todas las respuestas usan `{ data, error }`. Salvo `POST /api/auth/unlock` y la
ingesta con token dedicado, las rutas requieren la sesión en
`Authorization: Bearer <token>`.

| Método | Ruta                    | Uso                                                              |
| ------ | ----------------------- | ---------------------------------------------------------------- |
| `POST` | `/api/auth/unlock`      | valida el token maestro y crea una sesión                        |
| `GET`  | `/api/health`           | smoke check autenticado                                          |
| `POST` | `/api/wallet/bootstrap` | genera recurrentes y carga el snapshot paginado                  |
| `GET`  | `/api/records`          | pagina records por cursor y filtros                              |
| `GET`  | `/api/wallet`           | snapshot completo para acciones explícitas y clientes anteriores |
| `GET`  | `/api/wallet/backup`    | respaldo consistente, incluyendo historial archivado             |
| `POST` | `/api/records/import`   | hasta 200 records por transacción                                |
| `POST` | `/api/wallet/restore`   | valida y restaura un respaldo completo atómicamente              |

`GET /api/records` acepta `limit`, `cursor`, `from` y `to`; devuelve
`{ items, nextCursor, hasMore }` dentro de `data`. El bootstrap genera las
recurrentes pendientes y devuelve una primera página. El frontend usa
bootstrap-reference y consultas por entidad; las mutaciones invalidan sólo las
lecturas afectadas. El snapshot completo se solicita explícitamente para CSV,
asistente o asociación histórica, sin publicarlo en la caché activa. `PATCH`
modifica únicamente los campos enviados;
los campos opcionales que admiten limpieza se envían como `null`.

En `/data`, CSV conserva la moneda y los importes/tasas congelados, admite
campos entrecomillados con saltos de línea y consulta el historial completo antes
de comprobar duplicados. Los archivos grandes se envían en lotes de hasta 200:
cada lote es atómico, pero el archivo completo no lo es. Ante un error se muestra
el número confirmado y se recarga antes de reintentar. Una respuesta perdida
puede requerir reconciliar el último lote.

La exportación JSON obtiene un snapshot consistente con las entidades archivadas,
sus vínculos, el historial de reservas, las reglas de comercios y las claves de
procesamiento de correos para conservar la protección contra reintentos. Los
respaldos antiguos conservan las reglas actuales cuando sus categorías pueden
remapearse sin ambigüedad; una incompatibilidad rechaza el reemplazo completo.
La restauración JSON valida el
archivo, muestra sus cantidades y exige confirmar el reemplazo de los datos.
Un respaldo de la wallet no incluye credenciales ni configuración externa.

Los pagos de deudas y tarjetas se aplican con transacciones e idempotencia:
un reintento con la misma clave no vuelve a descontar dinero. Los importes de la
cuenta, la moneda original y el importe recibido en una transferencia se guardan
por separado. Una cotización ausente exige revisión o entrada explícita; no se
supone equivalencia entre monedas. La moneda principal queda protegida cuando
existe historial financiero para evitar reinterpretar importes congelados.
La moneda de las cuentas y del límite de las tarjetas también queda protegida
cuando hay saldo inicial o actividad. Los registros `needs_review` conservan el
impacto financiero que permiten sus importes y conversiones conocidos; cancelar
excluye el movimiento sin inventar datos faltantes. Los pagos de deuda se
crean con la acción de pago; CSV no puede insertar nuevos pagos vinculados sin
conciliar la deuda. Para restaurar ese historial se usa el respaldo JSON completo.

Las pruebas de integración ejecutan las migraciones en bases temporales locales.
Las pruebas de concurrencia usan PostgreSQL con conexiones independientes mediante
`embedded-postgres`, sin conectarse a Neon ni leer credenciales de producción.

Vercel despliega una sola Serverless Function: `vercel.json` reescribe todas las
rutas `/api/*` al router consolidado de `api/index.ts`. La API es privada y
pre-1.0; frontend y backend se actualizan juntos y todavía no se garantiza
compatibilidad pública.

## Ingestion de correos

`POST /api/ingest/mail/transactions` recibe eventos normalizados del Apps Script
de `mail-service/` y se autentica exclusivamente con `INGEST_API_TOKEN`. El backend
resuelve comercios, categorias, moneda, destino, idempotencia y duplicados. Los
destinos desconocidos se guardan como `needs_review` sin inventar IDs ni impactos.

El backend resuelve las correcciones, aliases y reglas específicas para obtener
la identidad canónica antes de buscar duplicados. Las compras sin categoría pueden
pasar al clasificador. Las transferencias y los avisos que identifican únicamente
un procesador genérico se resuelven con las reglas locales. Uber, Cabify y Taxi
corrigen el antiguo mapeo a transporte público y Uber Eats conserva su regla de comida.

Archivar un árbol de categorías reasigna sus referencias financieras a
`Category eliminated` y deriva sus reglas de comercio a `Unknown expense`.
Así, la ingesta puede volver a clasificar el comercio y conserva la identidad
que usa para deduplicar correos. Fusionar traslada las reglas al destino.
El uso por categoría cuenta referencias guardadas, incluidas las archivadas,
para anticipar el alcance de la operación.

**Settings → Mail classification → Use local rules only** evita enviar nuevos comercios
al clasificador externo. Siguen funcionando las reglas, las correcciones y la cola manual.
El servicio de cotizaciones opera por separado. Si falta la clave de OpenAI, la pantalla
lo indica y los gastos sin resolver quedan en revisión.

El clasificador usa `gpt-6-luna` por defecto, con razonamiento `none`, hasta 256
tokens de salida y un presupuesto de 10 segundos para la llamada completa.
`OPENAI_MODEL` permite elegir otro modelo. Revisar cualquier valor anterior
configurado al publicar una versión que deba usar Luna.

El prompt versionado recibe un descriptor depurado del comercio y las categorías que en ese
momento están activas, son de gasto o mixtas y no tienen subcategorías activas.
Las categorías de una base anterior a `0024` siguen disponibles si aún no tienen
tipo. La respuesta estructurada devuelve una categoría de la lista o un motivo
para pedir revisión. El servidor vuelve a consultar la categoría antes de guardar
la sugerencia. Respuestas inválidas y errores del proveedor dejan el gasto bajo
revisión con su importe intacto.

La cola muestra **Use AI suggestion** cuando hay una sugerencia vigente. El
gasto cuenta en los informes bajo la categoría provisional `Unknown expense`
hasta que el usuario guarda su elección.
**Apply this category automatically** permite guardar esa corrección para próximos
avisos con el mismo descriptor. Las sugerencias del modelo quedan en el evento de
ingesta durante su retención de 90 días. Las reglas existentes por coincidencia
exacta siguen disponibles en el catálogo y en los respaldos. El modelo sólo
sugiere, por lo que cada compra nueva puede clasificarse sin agregar otra regla
permanente.

Para comparar modelos o versiones del prompt, usar la misma muestra de
descriptores etiquetados, incluyendo casos que deban quedar en revisión. Medir
aciertos, categorías incorrectas, abstenciones, latencia y tokens. La confirmación
de las sugerencias pasa por la cola de revisión.

Los logs de Vercel incluyen el evento `mail_category_classification`, el ID de
ingesta, origen y categoría sugerida, y el diagnóstico de la llamada, que incluye
modelo, versión del prompt, motivo, HTTP, request ID, duración y tokens.
No registran claves, cuerpos de error ni
descriptores financieros. El mismo diagnóstico queda en
`ingestion_events.sanitized_payload.classification` durante la retención de
metadatos existente de 90 días. Los casos sin categoría confirmada muestran un
aviso en el historial del movimiento.

Después de migrar, cargar el catálogo de 254 reglas desde el checkout WSL de
`wallet-automation`:

```powershell
npm run db:import-merchant-rules
```

Se puede pasar una ruta JSON alternativa como argumento directo al script.

## Carga de datos reales

El importador usa `.env.local`, resetea las tablas principales de la wallet y carga
`wallet_records.csv` con una unica cuenta llamada `Banco`.

```powershell
npm run db:migrate
npm run db:import-wallet-records
```

El script crea categorias padre/hija con icono y color inferidos desde
`categories-from-wallet-records.md`, normaliza categorias con espacios sobrantes y
carga los records en Neon.

## Refactor de contrato y baseline aditiva

El router se deriva del contrato y autentica antes de validar entradas privadas.
Cada request comparte una DB lazy y un requestId; el log JSON final contiene
operación, status y duración, sin cuerpo, query string ni parámetros SQL. Las
lecturas de wallet y estados de tarjeta no reparan datos. Abrir Tarjetas dispara
`POST /api/cards/refresh-statements`; las mutaciones sincronizan sus estados
dentro del batch financiero. `GET /api/cards/:id/summary` agrega una sola tarjeta
en SQL. Archivar tarjeta responde `{ archived: true }`; generar recurrentes usa
200 sin altas y 201 cuando crea instancias.

`GET /api/analytics/summary?from=YYYY-MM-DD&to=YYYY-MM-DD` devuelve totales,
categorías (incluidos ancestros), meses y presupuestos sin descargar el historial.
Acepta `accountId` y `timeZone` IANA (America/Montevideo por defecto). Las fechas
son inclusivas en esa zona. Respeta cuentas ocultas y las cotizaciones congeladas;
`needs_review` conserva su impacto y cancelados/eliminados se excluyen. Una
conversión pendiente aparece en `unresolvedRecords`; los presupuestos sin
conversión congelada disponible devuelven importes `null` y estado warning.
El snapshot completo conserva su contrato para clientes anteriores y acciones
explícitas; los reportes actuales consumen los agregados del servidor.

La migración `0022_repository_baseline` agrega índices, singleton de settings,
metadatos y columnas de archivo. No borra ni transforma importes y conserva
`goal_reservations`. Rechaza settings duplicados antes del DDL; no los reconcilia
automáticamente. La 0028 protege referencias nuevas sin validar ni modificar los registros
huérfanos anteriores. No eliminar la tabla histórica `goal_reservations`.

Para estudiar una base anterior fuera de producción, verificá el destino y el journal antes
de decidir el plan de actualización. Estas comprobaciones no aplican DDL remoto.

```bash
npm run db:preflight -- --env-file .env.local --expected-endpoint-sha256 <huella-verificada>
WALLET_TEST_WORKERS=1 npm run check
WALLET_TEST_WORKERS=1 npm run sandbox:check
```

El preflight sólo lee metadata y guards agregados; no aplica migraciones ni
imprime credenciales o filas financieras. La huella SHA-256 corresponde al
hostname normalizado sin `-pooler`, cotejado con un origen independiente del
archivo local. Detenerse si faltan migraciones anteriores, hay hashes desconocidos,
DDL parcial o más de una fila de settings. El journal histórico conserva hashes CRLF de
0015–0020: el preflight acepta sólo sus variantes byte a byte verificadas y fechas
originales, las informa en `legacyCrlfMigrations` y no modifica el journal ni
repite SQL. BOM, otros hashes, fechas alteradas o identidades duplicadas siguen
bloqueando la operación. No marcar migraciones como aplicadas
por suposición ni crear una copia de datos reales para ensayar. Migración antes
del deploy del código que lee sus columnas; rollback de código conservando las
columnas. Los tests restauran un backup sintético antiguo y comprueban rollback
de una migración rechazada. El restore financiero conserva la versión de sesión
y la marca de poda actuales; esos contadores no se importan desde un JSON.

`WALLET_TEST_WORKERS=1` limita Vitest a un worker en la HP; CI usa dos por defecto.

## Sesiones revocables preparadas, sin activar

Por defecto se conserva el formato y validación de sesión actuales.
`GET /api/auth/session` indica `revocable: false`; el botón para cerrar todas las
sesiones no aparece y `POST /api/auth/lock-all` devuelve 503 sin modificar versiones.
La poda de intentos se ejecuta en unlock con una marca persistente como máximo
una vez por hora y borra ventanas con más de 24 horas.

El perfil optativo requiere `SESSION_SECRET` independiente de ambos tokens
maestros, `LEGACY_SESSION_ACCEPT_UNTIL` con una fecha ISO explícita, y
`WALLET_REVOCABLE_SESSIONS=true`. No crear/rotar el secreto ni activar el perfil sin
la aprobación del dueño y sin confirmar 0022, despliegue y recuperación. No
aplicar parcialmente esta configuración. Preparar una ventana que cubra la
caducidad de las sesiones existentes (45 días por defecto) y probar la secuencia
con claves sintéticas. La fecha habilita transitoriamente firmas legacy de los
tokens maestros; después caduca. La activación sin esa ventana rechaza la
configuración en lugar de asumir un corte silencioso.

Los tokens nuevos llevan `ver` y no contienen `sub`; cada request privado
contrasta la versión persistida. El botón Lock all sessions incrementa la versión,
revoca también la pestaña que lo solicita y limpia su sesión local. Un restore
no reduce la versión. `API_TOKEN_PREVIOUS` mantiene el unlock al rotar el maestro;
con firma independiente las sesiones nuevas no dependen de esa rotación. No
rotar SESSION_SECRET como forma de probar revocación: se usa el endpoint explícito.

En la transición desactivada, una fecha legacy explícita permite introducir el
secreto independiente manteniendo las firmas anteriores hasta el plazo. No
desplegar estados intermedios sin haber comprobado esa compatibilidad. El perfil
está probado con dos sesiones sintéticas y queda desactivado hasta aprobación.

### Transporte del cliente durante el refactor

`src/services/api-client.ts` crea los métodos desde `shared/api-contract.ts`.
AuthProvider comparte una instancia estable: el callback de un 401 identifica
la sesión que hizo la llamada y no cierra una sesión posterior. GET reintenta
una vez ante fallos transitorios; las mutaciones no se reintentan. Los backups
conservan su tipo y metadata propios. Las lecturas explícitas de snapshot y
respaldo esperan las escrituras en curso y se abortan al bloquear la sesión.
Restore espera las escrituras anteriores y ordena las posteriores detrás de la
restauración; esa barrera y los reintentos de pagos sobreviven a la navegación.

El contrato también ofrece `GET /api/wallet/reference` y
`POST /api/wallet/bootstrap-reference`: diccionarios sin movimientos y una primera
página separada para sembrar la caché. Al iniciar la aplicación, el POST comprueba
si venció algún cierre mientras estaba cerrada. Solo sincroniza las tarjetas que
tienen cierres pendientes, respetando sus reglas y zonas horarias. Así aparecen
en Inicio y en las notificaciones antes de entrar en Cards. Los GET siguen siendo
de solo lectura. Las rutas anteriores conservan su payload
para pestañas existentes. Las opciones de Query y las políticas de invalidación
están en `src/services/wallet-queries.ts` y `src/services/mutations.ts`. AppShell
muestra carga, refresco y errores de lectura, con reintento de lectura. Las
escrituras devuelven un resultado explícito; ante fallo los formularios conservan
sus drafts y los lotes reintentan sólo las filas sin confirmar. Los pagos de
deuda comparten claves de idempotencia por contenido dentro de la sesión.

`GET /api/analytics/accounts` devuelve saldos y reservas agregados, con corte local
opcional; `GET /api/analytics/goals` devuelve el progreso de las metas. Ambas
lecturas calculan importes en SQL sin enviar historial. Una conversión faltante
se devuelve como `null`, sin asumir una equivalencia entre monedas.

Las lecturas `GET /api/analytics/details` y `GET /api/analytics/balance-trend`
devuelven series de comparación por calendario y comercios agregados. Aceptan la
zona horaria del navegador y mantienen separadas las conversiones congeladas de
los gastos y las cotizaciones históricas usadas por presupuestos en otra moneda.

Cards dispone de `GET /api/cards/agenda` (deuda por resumen y urgencia en la zona
horaria indicada), `GET /api/cards/:id/category-usage` (uso agregado por categoría)
y `GET /api/cards/:id/ledger` (movimientos, resúmenes, pagos y asignaciones de una
tarjeta). Son lecturas sin actualización implícita de estados. El ledger usa un
batch de sólo lectura y no devuelve movimientos globales de Wallet. Las rutas
anteriores siguen disponibles para los consumidores existentes.

## Correo y dominio compartido (paquete 5)

Los parsers TypeScript de Itaú (crédito, débito, transferencia y pago) y Automation
Wallet comparten la normalización con Apps Script. `npm run mail:build` genera
`mail-service/normalization.gs`; `npm run mail:check` comprueba sus bytes en CI.

El 15 de noviembre de 2026 se cotejaron los tres archivos `.gs` guardados en
`wallet-automation` con `mail-service/` del commit `f83a26f` (PR #13). En la pestaña
Activadores se verificó que `processPendingEmails` seguía activo como activador
basado en tiempo. La comprobación fue de solo lectura.

Para actualizar, verificar el backend desplegado y guardar un respaldo
del proyecto correcto antes de copiar los archivos `.gs` versionados. El sandbox
ejecuta esos archivos sin acceder a Gmail.

La migración aditiva `0023_ingestion_policy_state` agrega políticas de categoría y
estado operativo de proveedores. Las políticas usan `systemKey`; los aliases y las
correcciones se buscan en SQL. Se conservan los aliases únicos del catálogo manual y
aprendido: las políticas de fallback tienen su propia colección en el backup.
El backfill asigna claves sólo a categorías canónicas no ambiguas, sin cambiar sus
nombres, padres, asignaciones manuales ni movimientos. Renombrar una categoría
conserva la clasificación. Un procesador sin comercio identificable y una cuenta
bancaria sin mapear quedan en Needs review.
La identidad por clave prevalece sobre el nombre visible, incluso si una categoría
válida se renombra como «Others»; las claves de revisión o eliminación nunca
confirman una clasificación. Los sufijos bancarios conocidos de procesadores se
guardan como políticas SQL y no inventan el comercio subyacente.

Al restaurar un backup antiguo sin claves se conservan primero las identidades
existentes por ID o nombre inequívoco; la misma rutina SQL del backfill completa
las correspondencias canónicas. Las claves explícitas prevalecen. Una identidad
ambigua rechaza toda la restauración y conserva la base anterior.

OpenAI dispone de 10 segundos por llamada y Frankfurter v2 de 4, incluida la lectura
de la respuesta. Tres fallos consecutivos abren un circuito persistente durante
cinco minutos; sólo una llamada prueba su recuperación. Una respuesta tardía no
puede cerrar un circuito más nuevo. Se prefieren las cotizaciones almacenadas;
una respuesta externa debe coincidir con el par solicitado, tener una fecha válida
no posterior a la operación y una tasa finita positiva. La disponibilidad de UYU y
ARS está documentada en el [catálogo de Frankfurter](https://frankfurter.dev/currencies/).
La función consolidada mantiene sus rewrites y tiene `maxDuration: 60`.
La poda de metadatos tiene una marca persistente y se ejecuta como máximo una vez
por hora. Los circuitos y esa marca sobreviven a la restauración financiera; no
contienen datos financieros ni se importan desde un JSON.

Antes de desplegar el código que lee 0023, cotejar la huella del endpoint con un
origen independiente, verificar el journal 0000–0022 y los hashes históricos
permitidos, y probar la migración y el restore con datos sintéticos. No usar
bootstrap ni copiar registros productivos para esta verificación. Aplicar el
DDL y su entrada de journal en una transacción. Recuperación: rollback del código
conservando las tablas, índices y claves agregadas; no ejecutar un down destructivo.
Una versión anterior puede tratar las nuevas claves como categorías protegidas
hasta volver al código actual. El checkpoint del paquete registra si la migración
real y el despliegue ya fueron verificados.

El comando de este rollout verifica el destino y aplica únicamente 0023 en un batch
Neon HTTP, con lock, comprobación del predecesor y una entrada nueva de journal.
Sin `--apply` sólo inspecciona metadatos. Una respuesta perdida se comprueba mediante
el esquema y el journal antes de informar éxito; el comando repetido no reproduce
el DDL ya confirmado. Las referencias históricas de deuda se conservan sin activar FK.

```powershell
npm run db:migrate:ingestion -- --env-file .env.local --expected-endpoint-sha256 <huella-verificada>
npm run db:migrate:ingestion -- --env-file .env.local --expected-endpoint-sha256 <huella-verificada> --apply
```

Los cálculos viven en `dates`, `money`, `balances`, `cards`, `debts`, `analytics`,
`categories`, `goals` y `budgets`; reciben un reloj explícito cuando lo necesitan.
`calculateAccountBalances(dataset, now, cutoff?)` comparte el cálculo corriente e
histórico, incluido el ledger de reservas. Los esquemas están separados por entidad
y `shared/types.ts` infiere sus tipos de Zod. Los patches conservan la semántica de
limpiar campos mediante `null`.

Los importadores se ejecutan con `tsx` mediante npm y usan `process.loadEnvFile`:

```powershell
npm run db:import-wallet-records -- ruta/al/archivo.csv
npm run db:import-merchant-rules -- ruta/al/catalogo.json
```

También admiten `WALLET_RECORDS_PATH`, `WALLET_MERCHANT_RULES_PATH` y un archivo de
entorno explícito en `WALLET_IMPORT_ENV_FILE`. El catálogo admite cualquier cantidad
positiva de reglas validadas y resuelve categorías por claves estables. No hay una
ruta personal predeterminada. Cada importación reemplaza sus colecciones en un único
batch con locks; una falla tardía revierte todo. El CSV se valida antes de escribir,
conserva salarios iguales en fechas distintas y exige una referencia UYU válida
para moneda extranjera. Las transferencias requieren el importador API con cuentas
origen y destino explícitas. Las referencias de otros módulos que impidan un reset
provocan rollback; no se borran para forzar la importación. Respaldar antes de una
importación solicitada expresamente; estos scripts no se ejecutan como parte del
despliegue ni de las pruebas contra producción.
Si se pierde la respuesta HTTP, el resultado del importador queda sin confirmar:
inspeccionar la base antes de repetir el reemplazo. Un error de transporte no
demuestra que la transacción haya revertido.

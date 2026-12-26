<p align="center">
  <img src="public/favicon.svg" width="72" alt="Wallet Web Personal" />
</p>

<h1 align="center">Wallet Web Personal</h1>

<p align="center">
  Tu plata, en tu base de datos, con la app que vos controlás.<br />
  Finanzas personales para una sola persona: cuentas, tarjetas, metas, deudas, inversiones y
  los avisos del banco entrando solos.
</p>

<p align="center">
  <a href="https://github.com/srodriguez-lefebre/wallet-web-personal/actions/workflows/ci.yml"><img alt="CI" src="https://github.com/srodriguez-lefebre/wallet-web-personal/actions/workflows/ci.yml/badge.svg" /></a>
  <img alt="TypeScript" src="https://img.shields.io/badge/TypeScript-5.9-3178c6" />
  <img alt="React" src="https://img.shields.io/badge/React-19-149eca" />
  <img alt="Vercel" src="https://img.shields.io/badge/Vercel-Serverless-000000" />
  <img alt="Neon" src="https://img.shields.io/badge/Neon-PostgreSQL-0d9488" />
</p>

<p align="center">
  <img src="assets/readme/dashboard.webp" width="920" alt="Inicio con cuatro indicadores, saldo de tres períodos y gastos por categoría" />
</p>

---

## ¿Por qué otra wallet?

Wallet reúne en un mismo lugar lo que tenés hoy, lo que vence y lo que ya reservaste.

- **Una sola persona.** Usás tu propia base PostgreSQL y un token personal.
- **Avisos del banco.** Wallet procesa las compras reconocidas y conserva lo que falta revisar. Podés usar solo tus reglas para clasificar comercios.
- **Varias monedas.** Cada movimiento conserva su cotización. Las conversiones sin resolver quedan identificadas.
- **Historial recuperable.** Podés archivar una deuda, anular un pago y revisar qué cambió desde **Settings → Archive**.

## Probala en dos minutos

Sin cuenta, sin base externa, sin credenciales. El entorno de demostración aplica las migraciones
reales sobre un PostgreSQL en memoria y levanta la API y la interfaz reales con datos sintéticos.

```powershell
npm ci
npx tsx scripts/sandbox/qa.ts
```

Abrí <http://127.0.0.1:4175> y entrá con el código `wallet-local-test`. Lo que cambies sobrevive a
una recarga y desaparece cuando detenés el servidor (`Ctrl+C` o `POST /__qa/stop`). Las
conexiones externas están bloqueadas. El [buzón simulado](http://127.0.0.1:4175/__sandbox)
te permite probar avisos de compra sin conectarte a Gmail.

<p align="center">
  <img src="assets/readme/unlock.webp" width="620" alt="Pantalla de desbloqueo con el token personal" />
</p>

### Instalá la tuya

Necesitás una cuenta gratuita en [Vercel](https://vercel.com) y otra en [Neon](https://neon.tech).

1. Creá un proyecto en Neon y copiá la cadena de conexión.
2. Importá este repositorio en Vercel.
3. Configurá las variables de entorno del proyecto:

   | Variable           | Para qué                                                                  |
   | ------------------ | ------------------------------------------------------------------------- |
   | `DATABASE_URL`     | Conexión a Neon.                                                          |
   | `API_TOKEN`        | Tu token personal; es lo que escribís para desbloquear la app.            |
   | `SESSION_SECRET`   | Secreto independiente para firmar las sesiones del navegador.             |
   | `INGEST_API_TOKEN` | Opcional. Token exclusivo para la ingesta de correos.                     |
   | `OPENAI_API_KEY`   | Opcional. Clasifica comercios desconocidos; sin ella quedan para revisar. |

4. Si es una instalación nueva, [prepará tu base y fijá el destino de producción](OPERATIONS.md#destino-de-producción) antes de desplegar.
   Cada copia del proyecto necesita su propia huella de destino.

Por defecto, la sesión firmada dura 45 días. Wallet no guarda el token maestro en el almacenamiento local.
Cinco intentos fallidos por IP en quince minutos bloquean el desbloqueo. El resto de los
procedimientos (sandbox con tu respaldo, importación de datos, migraciones delicadas, rotación de
secretos, Apps Script) está en [OPERATIONS.md](OPERATIONS.md).

## Qué tiene

### Tu día en Overview

Al entrar ves cuatro tarjetas con el disponible de hoy, los ingresos, los gastos y el flujo
del período elegido. El saldo y el flujo pasan de verde a rojo cuando bajan de cero.
Debajo podés comparar el saldo diario de tu cuenta principal con los dos períodos anteriores
y tocar una categoría de gastos para ver sus movimientos.

### Movimientos con cola de revisión

En **Records** buscás movimientos, combinás filtros y podés guardar plantillas. En el teléfono,
**Filters** abre las opciones avanzadas. **Review** muestra los pendientes de cualquier fecha y
**Installments** deja solo las compras en cuotas. Podés volver al informe de origen con el mismo
período. La búsqueda global se abre con `Ctrl/Cmd+K`.

<p align="center">
  <img src="assets/readme/records.webp" width="920" alt="Lista de movimientos agrupada por día con filtros y cola de revisión" />
</p>

### Cuentas en varias monedas

Cada cuenta distingue el disponible de hoy, lo reservado para metas y el saldo previsto con los
movimientos futuros. Podés abrir los movimientos de una cuenta, editarla u ocultarla de los
reportes sin perder su historial.

<p align="center">
  <img src="assets/readme/accounts.webp" width="920" alt="Cuentas con disponible, reservas y saldo previsto" />
</p>

### Tarjetas de crédito con ciclos reales

La agenda muestra primero el resumen impago más antiguo. Un pago puede salir de una cuenta
o registrarse como externo. Wallet tiene en cuenta los importes que ya se descontaron al comprar.
Las devoluciones y los pagos sin asignar se muestran por separado. **Spending details** abre
los gráficos cuando los necesitás.

<p align="center">
  <img src="assets/readme/cards.webp" width="920" alt="Agenda de vencimientos, próximas cuotas y límites de crédito" />
</p>

<p align="center">
  <img src="assets/readme/card-detail.webp" width="920" alt="Detalle de tarjeta con límite, ciclo actual, resumen seleccionado, pago y movimientos" />
</p>

### Cómo pasar una compra a cuotas

1. En **Records** abrí la compra o creá un gasto con tarjeta de crédito.
2. Tocá el calendario junto a **Payment type**. Al pasar el cursor dice **Installments**.
3. Elegí entre 2 y 60 cuotas y el cierre inicial. Revisá importes y vencimientos, y tocá **Use schedule**.
4. Guardá la compra. El importe y el cronograma se guardan juntos. Una vez creado el plan,
   el indicador **1/3 paid** significa que se pagó una de tres cuotas y abre el detalle.

<p align="center">
  <img src="assets/readme/installments.webp" width="920" alt="Vista previa de una compra de 150 pesos en tres cuotas de 50" />
</p>

### Análisis que responde preguntas

Tasa de ahorro, meses de colchón, promedio diario, tendencia de gastos comparada con los dos
períodos anteriores, comparación mensual, gastos por categoría y por cuenta, comercios principales
y evolución del saldo. Todo sale de agregados SQL, así que no hace falta descargar el historial
para ver un reporte. El asistente de presupuestos propone límites mensuales a partir de los tres
meses anteriores y deja editar cada importe antes de guardarlo.

<p align="center">
  <img src="assets/readme/analytics.webp" width="920" alt="Análisis con tasa de ahorro, colchón de emergencia, tendencia y comparación mensual" />
</p>

### Metas, deudas, inversiones y planes manuales

- **Goals** permite reservar fondos y asociar gastos de un período. Si incluís gastos anteriores,
  revisás la cantidad antes de guardar. Las reservas previas se mantienen.
- **Debts** conserva pagos, ajustes con motivo y deudas recurrentes. La pausa suspende avisos
  y admite pagos voluntarios.
- **Investments** muestra costo, valor actual y resultado por moneda.
- **Manual plans** sirve para llevar un conteo a mano. Marcar una cuota allí no cambia el saldo
  bancario ni paga un resumen de tarjeta.

<table>
  <tr>
    <td><img src="assets/readme/goals.webp" alt="Metas con reservas, faltante y aportes sugeridos" /></td>
    <td><img src="assets/readme/debts.webp" alt="Deudas a cobrar y a pagar con pagos parciales" /></td>
  </tr>
  <tr>
    <td><img src="assets/readme/investments.webp" alt="Inversiones por moneda, valor actual y resultado" /></td>
    <td><img src="assets/readme/data.webp" alt="Importación CSV, respaldo JSON y verificación de datos" /></td>
  </tr>
</table>

### Organizá tus categorías

En Ajustes → Manage categories podés buscar en el árbol, revisar el uso de cada categoría y
fusionar o archivar un grupo después de ver cuántas referencias se van a mover. Los formularios
comparten un selector con búsqueda, teclado y categorías recientes. También podés crear una
categoría sin salir del formulario.

### Tus datos entran y salen

Importás un CSV con vista previa, detección de duplicados y lotes atómicos de hasta 200 filas.
En **Data** podés descargar un JSON completo con archivados, reservas, reglas y claves de
procesamiento. La transferencia se hace por partes verificadas. Antes de reemplazar los datos,
Wallet valida el archivo y pide confirmación. El JSON descargado contiene información privada
en texto claro. Guardalo en un lugar seguro.

### Los avisos del banco entran solos

Un Google Apps Script lee en tu Gmail los avisos de compra, débito, transferencia y pago, los
normaliza con el mismo código que usa el servidor y los envía a la API con un token exclusivo. El
servidor reconoce el comercio, descarta duplicados y usa las correcciones y reglas de la billetera
para categorizar. Si una compra queda sin categoría, OpenAI puede sugerir una en la cola de
revisión. El movimiento conserva el importe mientras confirmás la categoría o resolvés un dato
faltante de la cuenta, la tarjeta o la conversión.

Los avisos bancarios que no se pueden interpretar quedan sin leer en **Wallet/Revisar**.
Si el mensaje indica de forma inequívoca cuántas cuotas tiene la compra y su importe total,
Wallet propone esa cantidad para que la confirmes. En **Settings → Mail classification** podés
elegir **Use local rules only**.

En **Cards → Bank notices** se elige la cuenta asociada al aviso y la cotización para
los consumos de crédito en otra moneda. La conexión inicial de Gmail y los mapeos
de débito y transferencias se configuran en Apps Script. [Configuración de correo](mail-service/README.md)

### Claro, oscuro y en el teléfono

<table>
  <tr>
    <td colspan="2"><img src="assets/readme/dashboard-dark.webp" alt="Saldo por día y gastos por categoría en modo oscuro" /></td>
    <td><img src="assets/readme/mobile-dashboard.webp" alt="Tarjetas en dos filas y evolución del saldo en un teléfono" /></td>
    <td><img src="assets/readme/mobile-records.webp" alt="Movimientos y filtros rápidos en un teléfono" /></td>
  </tr>
</table>

### Seguridad pensada para una sola persona

- Ingresás el token maestro para desbloquear la app y recibís una sesión firmada con vencimiento.
- TanStack Query guarda los datos de la billetera en memoria, en una caché por sesión. Bloquear la
  app aborta las solicitudes en curso y borra esa caché.
- Límite de intentos de desbloqueo por IP y global, con poda automática.
- La ingesta de correos usa su propio token y no acepta la sesión del usuario.
- Los logs del servidor registran operación, estado y duración; nunca cuerpos, parámetros SQL ni
  importes.
- El perfil opcional de sesiones revocables está desactivado por defecto.

## Cómo está hecho

### Stack

| Capa          | Tecnología                                                                           |
| ------------- | ------------------------------------------------------------------------------------ |
| Interfaz      | React 19, Vite 7, TypeScript 5.9, Tailwind CSS, Radix UI, Recharts, React Router 7   |
| Estado remoto | TanStack Query 5 con claves por entidad y políticas de invalidación por mutación     |
| Contratos     | Zod 4 en `shared/`, contrato de rutas tipado, OpenAPI generado                       |
| Backend       | Una Serverless Function en Vercel (`api/index.ts`), Node 24                          |
| Base de datos | Neon PostgreSQL, Drizzle ORM, driver Neon HTTP, 29 migraciones versionadas           |
| Ingesta       | Google Apps Script + parsers TypeScript compartidos, OpenAI y Frankfurter opcionales |
| Pruebas       | Vitest, PostgreSQL embebido para integración, PGlite, jsdom y Playwright             |
| Calidad       | Prettier, ESLint con reglas tipadas e `import/order`, `npm run check` en CI          |

### Arquitectura

![Arquitectura: navegador, una Serverless Function con pipeline por contrato, repositorio por agregado, Neon PostgreSQL, ingesta de correos y proveedores externos](assets/readme/architecture.svg)

Tres decisiones explican casi todo lo demás:

1. **El contrato es la fuente de verdad.** `shared/api-contract.ts` declara las 90 operaciones:
   método, ruta, nivel de autenticación, esquemas de entrada y salida y código de éxito. De ahí se
   deriva el router del servidor, el cliente del navegador y `contracts/openapi.yaml`. Agregar una
   operación sin su handler o sin su política de caché no compila.
2. **Una sola función, un pipeline fijo.** Cada request construye un contexto (una conexión lazy,
   `requestId`, una línea de log), encuentra la operación, autentica antes de leer nada privado,
   valida con Zod, ejecuta el handler y responde `{ data, error }`.
3. **El dinero vive en SQL.** Importes en `numeric`, sumas y conversiones en consultas, reportes
   como agregados. Neon HTTP no tiene transacciones interactivas, así que cada mutación de varios
   pasos es un lote o una sola sentencia con CTEs, y los pagos llevan clave de idempotencia.

### Ciclo de una request

```mermaid
flowchart LR
    B["Navegador<br/>api-client.ts"] -->|HTTPS + Bearer| V["vercel.json<br/>/api/* → /api?path=$1"]
    V --> C["RequestContext<br/>db lazy · requestId"]
    C --> R["router.ts<br/>match por contrato"]
    R --> A{operation.auth}
    A -->|session| S["Sesión firmada<br/>+ versión opcional"]
    A -->|ingest| I["INGEST_API_TOKEN"]
    A -->|none| U["unlock + rate limit"]
    S --> Z["Zod: params · query · body"]
    I --> Z
    U --> Z
    Z --> H["handlers.ts → modules/*.ts"]
    H --> D["server/db/*<br/>db como primer argumento"]
    D --> N[(Neon PostgreSQL)]
    H --> O["{ data, error }<br/>X-Request-Id · no-store"]
```

### Datos en el navegador

```mermaid
flowchart TB
    subgraph Query["TanStack Query"]
        REF["[reference]<br/>cuentas, categorías, tarjetas, metas…"]
        REC["[records, filtros]<br/>useInfiniteQuery por cursor"]
        AN["[analytics, …]<br/>summary · details · balances · goals"]
        CA["[cards, …]<br/>summaries · agenda · activity · schedule"]
    end
    V["Vistas y features"] --> Query
    V -->|runAction| M["wallet-actions.ts"]
    M --> MU["mutations.ts<br/>una política por operación"]
    MU -->|invalida sólo las claves afectadas| Query
    Query --> API["api-client.ts generado"]
    API --> S[(API)]
    UI["WalletProvider<br/>sólo selección de UI: período, filtros"] --> V
```

El arranque siembra la referencia y la primera página de movimientos. Ninguna vista trata una
página como si fuera todo el historial; los saldos, metas, reportes y tarjetas consumen agregados
completos del servidor. Los formularios comparten un kit (`Field`, `MoneyInput`, `CurrencySelect`,
`AccountSelect`, `CategoryField`, `ConfirmDialog`, `FormDialog`) y los hooks `useDraftFields` y
`useConfirmDialog`.

### De un correo a un movimiento

```mermaid
sequenceDiagram
    participant G as Gmail
    participant S as Apps Script<br/>(normalization.gs generado)
    participant A as POST /api/ingest/mail/transactions
    participant P as server/ingestion
    participant X as OpenAI / Frankfurter
    participant DB as PostgreSQL

    G->>S: aviso de compra, débito, transferencia o pago
    S->>S: parser por tipo de aviso<br/>(shared/mail-normalization.ts)
    S->>A: evento normalizado + INGEST_API_TOKEN
    A->>P: idempotencia, duplicados, destino
    P->>DB: comercio y alias aprendidos, merchant_category_rules
    alt comercio o cotización desconocidos
        P->>X: consulta con presupuesto (10 s / 4 s) y circuit breaker
        X-->>P: categoría válida / tasa válida
        P->>DB: aprende la regla en la misma transacción
    end
    P->>DB: movimiento cleared, o needs_review si algo falta
    A-->>S: { data, error }
```

### Reglas del dominio que no se negocian

- `needs_review` conserva el impacto financiero de lo que se sabe; `cancelled` lo excluye. Nunca se
  supone una relación 1:1 entre monedas: una cotización de cero significa "pendiente".
- Soft delete en cuentas, categorías, etiquetas, tarjetas, movimientos, pagos, deudas,
  presupuestos, inversiones y planes de cuotas. El historial financiero es durable.
- La moneda principal, la de las cuentas y la del límite de las tarjetas quedan protegidas cuando
  ya hay historial, para no reinterpretar importes congelados.
- Las lecturas no escriben. Los ciclos de tarjeta se actualizan dentro de las mutaciones de
  tarjetas y con un endpoint explícito que el cliente llama al abrir Tarjetas.
- Pagos de deudas y tarjetas y movimientos de reservas llevan clave de idempotencia: un reintento
  no descuenta dos veces.
- Las tablas nuevas se agregan al respaldo y a la restauración; el estado operativo (circuitos,
  contadores de autenticación) no se restaura desde un JSON.

### Mapa del repositorio

```text
api/index.ts            Pipeline de la Serverless Function
server/api/             router, context, auth, sesiones, errors, modules/*.ts (handlers)
server/db/              Repositorio por agregado + mappers, patch, batch, fx, pg-error
server/ingestion/       parsers/, providers/ (category, rates, circuit), reglas de comercios
shared/                 api-contract.ts, schemas/ (Zod), cálculos de dominio, mail-normalization
src/features/           Inicio, movimientos, tarjetas, cuentas, metas, deudas, inversiones y ajustes
src/views/              dashboard, accounts, analytics, goals, debts, investments, data, settings
src/services/           api-client.ts (generado), wallet-queries.ts, mutations.ts, wallet-actions.ts
src/components/ui/form  Kit de formulario compartido
drizzle/migrations/     0000 → 0028 con historial verificado
mail-service/           Apps Script (Code.gs, EmailProcessors.gs, normalization.gs generado)
scripts/sandbox/        Sandbox, QA sintético, PostgreSQL embebido para tests
contracts/openapi.yaml  Generado desde el contrato, verificado en CI
```

### Verificación

```powershell
npm run check
```

Comprueba formato, lint con tipos, Apps Script generado, esquema, pruebas, build y OpenAPI.
Los tests con PostgreSQL embebido clonan una base por archivo. CI también ejecuta Playwright
sobre el build y la base sintética. Podés repetir los [recorridos de navegador](OPERATIONS.md#pruebas-de-navegador)
y las verificaciones de despliegue sin entregar las credenciales de tu billetera.

### Límites actuales

- Las referencias antiguas a deudas inexistentes siguen disponibles para revisión. La base
  controla las referencias nuevas desde la migración 0028.
- El respaldo por partes admite hasta 32 MiB de JSON. Las descargas locales quedan a cargo
  de quien usa Wallet.
- Los controles automáticos de accesibilidad se complementan con una revisión manual.

El detalle operativo (sandbox con respaldo propio, importadores, preflight de migraciones,
activación de sesiones revocables, despliegue del Apps Script) está en
[OPERATIONS.md](OPERATIONS.md).

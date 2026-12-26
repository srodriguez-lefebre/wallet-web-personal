# Mail service (Google Apps Script)

Ejecutar `npm run mail:build` y copiar `normalization.gs`, `EmailProcessors.gs` y
`Code.gs` al proyecto de Google Apps Script vinculado a la cuenta de Gmail.
`normalization.gs` se genera desde los parsers y normalizadores TypeScript compartidos;
no se edita a mano. `npm run mail:check` verifica que esté actualizado y el sandbox
ejecuta los tres archivos reales. Conservar las propiedades y los triggers existentes.

En Apps Script, abrir **Configuración del proyecto → Propiedades del script**.

- `WALLET_INGEST_URL`: `https://<dominio>/api/ingest/mail/transactions`
- `WALLET_INGEST_TOKEN`: el mismo valor que `INGEST_API_TOKEN` en Vercel
- `WALLET_TARGETS_JSON`: mapeos opcionales de tarjetas de crédito, débito y cuentas bancarias

## Configurar avisos de crédito en Wallet

Creá o elegí una tarjeta en **Cards** y abrí **Bank notices**. Elegí **Itaú email** o
**Automation Wallet** según el tipo de aviso. Wallet usa la terminación de la ficha
de la tarjeta o el alias configurado cuando el correo no trae dígitos. Si el consumo
también se debe imputar a una cuenta, elegila por nombre.
Cuando Apps Script manda el ID de una tarjeta configurada, Wallet aplica la cuenta
y la cotización guardadas para esa tarjeta. Un conflicto entre dos tarjetas queda en revisión.

En **Exchange rate** podés elegir Itaú LINK o pizarra, BROU eBROU o pizarra,
Santander Supernet o pizarra, o la referencia de Frankfurter. El perfil se aplica a
las conversiones de avisos de esa tarjeta. Las tasas bancarias requieren que
una de las monedas sea UYU y que la pizarra elegida publique la otra moneda.
LINK y eBROU cotizan USD. Si faltan datos o la tasa es posterior al movimiento
o anterior por más de cuatro días, Wallet pide revisar la conversión. Al conciliar
un gasto, podés cargar los importes del extracto en **Records**.

La pantalla requiere la migración `0026_card_mail_settings`. Para pasar una
configuración existente a Wallet, elegí la misma tarjeta y cuenta que asigna el
JSON y comprobá la imputación con un aviso sintético. Después podés quitar la entrada
de esa tarjeta en `cards`. Conservar los mapeos de débito, cuentas y tarjetas que
todavía usan el JSON. El respaldo completo incluye los ajustes guardados en Wallet.

## Mapeos en Apps Script

```json
{
  "defaultAccountId": "uuid-opcional",
  "cards": {
    "1234": {
      "creditCardId": "uuid-card",
      "accountId": "uuid-account-opcional"
    },
    "INTERNACIONAL": { "creditCardId": "uuid-card" }
  },
  "debitCards": {
    "2468:UYU": { "accountId": "uuid-cuenta-pesos" },
    "2468:USD": { "accountId": "uuid-cuenta-dolares" }
  },
  "bankAccounts": {
    "1357:USD": { "accountId": "uuid-cuenta-origen" },
    "ITAU:9876540:USD": { "accountId": "uuid-cuenta-propia-destino" }
  }
}
```

Todos los ejemplos son ficticios. Usá `bank-account-targets.example.json` para ver el formato.
Guardá los valores reales únicamente en la propiedad de Apps Script `WALLET_TARGETS_JSON`.
Al combinar `bankAccounts` y `debitCards`, conservá `cards`, `defaultAccountId` y los otros destinos.
El archivo privado local `bank-account-targets.json` queda excluido de Git y del despliegue.
El script solo lee sus propiedades.

En `debitCards`, la referencia son los últimos cuatro
dígitos de la tarjeta de débito. En `bankAccounts`, la cuenta origen usa los últimos cuatro
dígitos informados por el banco. La cuenta destino requiere `BANCO:referenciaCompleta:moneda`,
por ejemplo `ITAU:9876540:USD` o `MIDINERO:9876540:UYU`: los números pueden repetirse entre bancos.
El nombre del banco se normaliza a mayúsculas, sin tildes ni el prefijo `Banco `.
Se prefiere `referencia:moneda` (UYU, USD, etc.); `referencia` sola es un fallback explícito para
origen/débito, y `BANCO:referencia` lo es para destino. Un destino sin banco explícito nunca se
usa para acreditar una cuenta propia.
Configurar una cuenta destino solamente si se verificó que pertenece al usuario. No deducir
propiedad por el banco ni asignar cuentas por defecto. Débito y transferencias consultan solo
sus propios mapas: nunca `cards` ni `defaultAccountId`. Estos últimos mantienen la compatibilidad
de crédito existente. Una referencia sin configurar se envía sin cuenta y queda para revisión.
Si el destino está confirmado como propio pero falta el origen, el mensaje queda pendiente
con un error de configuración hasta asignar esa cuenta: no se inventa un gasto entre cuentas propias.

Se reconocen avisos de consumo aprobado de crédito y débito y de transferencia realizada desde
el remitente exacto `comunicaciones@itau.com.uy`, también con nombre visible. Los asuntos se
comparan sin diferencias de mayúsculas ni tildes. El consumo de débito admite `Pesos` (UYU) y
`Dolares`/`Dólares` (USD); las transferencias admiten códigos de moneda, incluido `URGP` de Itaú como alias de `UYU`, y `$` para UYU. El formato
Automation Wallet conserva su reconocimiento por campos y el mapeo de crédito por alias.
También se reconoce el asunto exacto `Pago realizado` del mismo remitente Itaú, cuando el cuerpo
confirma que el pago fue realizado con éxito e incluye origen, importe/moneda y destinatario.
Se registra como salida bancaria con método transferencia, usando `bankAccounts` para el origen
y sin generar actividad de tarjeta. La nota conserva el detalle original, por ejemplo
`Payment to: SISTARBANC · UYU 1050.55 · from ****9073`.
Un origen sin mapear queda para revisión. Un aviso reconocido incompleto o un importe ambiguo
permanece pendiente y sin leer. Las notificaciones ya archivadas como procesadas no se reimportan
automáticamente; el nuevo formato se aplica a los mensajes que el script encuentre pendientes.
Los avisos de crédito Itaú conservan siempre el texto original de `Comercio` en la nota
como `Merchant: MERPAGO*MGOML MONTE`, incluso si se normaliza el nombre de la contraparte.
Esto se aplica tanto al movimiento de Wallet como al consumo de Cards, sin cambiar categorías,
estados ni los flujos de débito, transferencias y Automation Wallet.
Las transferencias incluyen referencias para el mapeo. La contraparte muestra los últimos
cuatro dígitos; la nota conserva banco y cuenta destino completos, por ejemplo
`Destination: Banco Itau · 0123929`. La API sigue enmascarando los metadatos de auditoría.
El parser admite los saltos de línea y los asteriscos de negrita que Gmail agrega al convertir
los avisos de Itaú a texto plano, conservando los asteriscos del nombre del comercio.

Usá un solo activador periódico de `processPendingEmails`. Cada ejecución informa el
total de entregas, descartes conocidos, pendientes de revisión y reintentos. Los logs por
mensaje contienen un identificador de diagnóstico, tipo, estado y duración.

- Una entrega válida requiere JSON con `error: null` y un estado reconocido. Un 201
  admite `created` o `needs_review`. Un 200 admite `already_processed`, `duplicate`
  o `ignored`. HTML, una respuesta incompleta y errores técnicos conservan el aviso
  sin leer en `Wallet/Pendiente`.
- Un formato desconocido del remitente bancario queda sin leer en `Wallet/Revisar`.
  Revisá el mensaje y el movimiento antes de reponer `Wallet/Pendiente`. Un boletín
  reconocido sin señales de compra, una devolución conocida o un pago recibido se
  pueden descartar sin crear movimientos.
- En un hilo mixto, una entrega confirmada marca leído solo ese mensaje. Un error
  técnico mantiene el hilo pendiente. Si además hay un aviso por revisar se conserva
  esa etiqueta. `Wallet/Procesado` se reserva para los hilos resueltos.
- El reintento usa la misma clave `gmail:<fuente>:<messageId>`. Un duplicado confirmado
  no crea otra compra. Una línea explícita como `Cuotas: 6` o `Cantidad de cuotas: 6`
  puede proponer un plazo de 2 a 60 en una compra de crédito. Verificá si se informó el
  importe total antes de usar el calendario de **Payment type**. Las líneas de cuota
  individual o los datos ambiguos no crean planes automáticamente.

La búsqueda incluye todos los threads pendientes, sin límite de antigüedad ni exclusión de
`Wallet/Procesado`. Esto permite procesar mensajes nuevos de un thread que conserva esa etiqueta.
Cada ejecución atiende hasta 100 threads; posteriores ejecuciones continúan con los restantes.

Para publicar estos cambios, primero habilitar en la API `paymentType: debit | transfer` y
`destinationAccountId`, después actualizar el script y configurar únicamente mapeos verificados.
Una transferencia entre dos cuentas propias mapeadas se registra atómicamente por la API.
Un destino externo se registra como salida con método transferencia y estado confirmado
cuando el origen está mapeado y las conversiones necesarias están disponibles. No se pide
revisión por el banco/cuenta destino ni por una categoría genérica de transferencia. Un
origen desconocido o una conversión faltante conserva la revisión. Los avisos de
débito nunca generan consumos de tarjeta de crédito.

La simulación local ejecuta los archivos `.gs` reales y conserva el estado `isRead` por mensaje.
Verificar sin Gmail ni despliegues remotos con:

```powershell
npm exec vitest run scripts/sandbox/mail.test.ts
```

Cada ejecución registra la cantidad de threads encontrados, los mensajes reconocidos o
ignorados, el estado HTTP de la wallet y el resultado final de cada thread. Los logs nunca
incluyen `WALLET_INGEST_TOKEN`.

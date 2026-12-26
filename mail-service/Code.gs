const CONFIG = {
  pendingLabelName: 'Wallet/Pendiente',
  processedLabelName: 'Wallet/Procesado',
  reviewLabelName: 'Wallet/Revisar',
  maxThreads: 100
};

const INTEGRATION_NAME = 'gmail_apps_script';
const INTEGRATION_VERSION = 'wallet-web-personal-v1';

function processPendingEmails() {
  const context = buildRuntimeContext();
  const threads = GmailApp.search(`label:"${CONFIG.pendingLabelName}"`, 0, CONFIG.maxThreads);
  const totals = { delivered: 0, ignored: 0, review: 0, retry: 0 };
  threads.forEach(thread => {
    let retry = false;
    let review = false;
    const messages = thread.getMessages();
    messages.forEach(message => {
      const start = Date.now();
      const request = Utilities.getUuid();
      let type = 'unknown';
      let status = 'ignored';
      try {
        const consumption = parseConsumptionEmail(message);
        if (consumption) {
          type = consumption.source;
          status = sendWalletIngestionEvent(
            context,
            buildWalletIngestionPayload(thread, message, consumption, context.targets)
          );
          if (status === 'ignored') totals.ignored++;
          else totals.delivered++;
        } else if (WalletMail.unrecognizedBankNotice(asMailMessage(message))) {
          status = 'review';
          review = true;
          totals.review++;
          return;
        } else {
          totals.ignored++;
        }
        message.markRead();
      } catch (error) {
        retry = true;
        totals.retry++;
        status = error && error.code === 'SOURCE_REQUIRED' ? 'falta origen, queda pendiente' : 'queda pendiente';
      } finally {
        console.log(JSON.stringify({ request, type, status, durationMs: Date.now() - start }));
      }
    });

    // Gmail labels are per thread. A transport failure must not strand the
    // successful messages or move an unknown bank notice to Processed.
    if (review) {
      thread.addLabel(context.reviewLabel);
      thread.removeLabel(context.processedLabel);
    }
    if (retry || messages.length !== thread.getMessageCount()) return;
    if (!review) {
      thread.addLabel(context.processedLabel);
      thread.removeLabel(context.reviewLabel);
    }
    thread.removeLabel(context.pendingLabel);
  });
  console.log(JSON.stringify(totals));
}

function buildRuntimeContext() {
  const props = PropertiesService.getScriptProperties();
  const ingestUrl = props.getProperty('WALLET_INGEST_URL');
  const ingestToken = props.getProperty('WALLET_INGEST_TOKEN');
  if (!ingestUrl || !ingestToken) throw new Error('Faltan WALLET_INGEST_URL o WALLET_INGEST_TOKEN.');
  let targets = {};
  try { targets = JSON.parse(props.getProperty('WALLET_TARGETS_JSON') || '{}'); }
  catch (_) { throw new Error('WALLET_TARGETS_JSON no es JSON válido.'); }
  return {
    ingestUrl,
    ingestToken,
    targets,
    reviewLabel: getOrCreateLabel(CONFIG.reviewLabelName),
    pendingLabel: getOrCreateLabel(CONFIG.pendingLabelName),
    processedLabel: getOrCreateLabel(CONFIG.processedLabelName)
  };
}

function resolveDestination(consumption, targets) {
  if (consumption.source === 'itau_payment') {
    const origin = String(consumption.accountNumber || '').replace(/\D/g, '').slice(-4);
    return { accountId: resolveBankTarget(targets.bankAccounts, origin, consumption.currency) };
  }
  if (consumption.paymentType === 'debit') {
    const digits = String(consumption.cardNumber || '').replace(/\D/g, '').slice(-4);
    return { accountId: resolveBankTarget(targets.debitCards, digits, consumption.currency) };
  }
  if (consumption.paymentType === 'transfer') {
    const origin = String(consumption.accountNumber || '').replace(/\D/g, '').slice(-4);
    const accountId = resolveBankTarget(targets.bankAccounts, origin, consumption.currency);
    const bank = normalizeCardAlias(consumption.destinationBank).replace(/\s+/g, ' ').replace(/^BANCO /, '');
    const destinationAccountId = resolveBankTarget(targets.bankAccounts, `${bank}:${consumption.destinationAccountNumber}`, consumption.currency);
    if (destinationAccountId && !accountId) {
      const error = new Error('Falta la cuenta origen.');
      error.code = 'SOURCE_REQUIRED';
      throw error;
    }
    return {
      accountId,
      destinationAccountId
    };
  }
  const cards = targets.cards || {};
  const digits = String(consumption.cardNumber || '').replace(/\D/g, '');
  const lastFour = digits.length >= 4 ? digits.slice(-4) : '';
  const alias = normalizeCardAlias(consumption.cardAlias || '');
  const match = cards[lastFour] || cards[alias] || {};
  return {
    creditCardId: match.creditCardId || undefined,
    accountId: match.accountId || targets.defaultAccountId || undefined
  };
}

function resolveBankTarget(mapping, reference, currency) {
  if (!mapping || !reference) return undefined;
  const target = mapping[`${reference}:${currency}`] || mapping[reference];
  return target ? target.accountId || undefined : undefined;
}

function buildWalletIngestionPayload(thread, message, consumption, targets) {
  return {
    idempotencyKey: `gmail:${consumption.source}:${message.getId()}`,
    integration: { name: INTEGRATION_NAME, version: INTEGRATION_VERSION },
    email: {
      provider: 'gmail',
      messageId: message.getId(),
      threadId: thread.getId(),
      subject: message.getSubject() || '',
      from: message.getFrom() || '',
      date: message.getDate().toISOString()
    },
    transaction: {
      source: consumption.source,
      sourceLabel: consumption.sourceLabel || '',
      occurredAt: consumption.date.toISOString(),
      amount: consumption.amount,
      suggestedInstallments: consumption.suggestedInstallments,
      currency: consumption.currency,
      merchantRaw: consumption.merchant,
      cardAlias: consumption.cardAlias || '',
      cardBrand: consumption.cardBrand || '',
      cardNumber: consumption.cardNumber || '',
      paymentType: consumption.paymentType || 'credit_card',
      accountNumber: consumption.accountNumber || undefined,
      destinationAccountNumber: consumption.destinationAccountNumber || undefined,
      destinationBank: consumption.destinationBank || undefined
    },
    destination: resolveDestination(consumption, targets)
  };
}

function sendWalletIngestionEvent(context, payload) {
  const response = UrlFetchApp.fetch(context.ingestUrl, {
    method: 'post',
    contentType: 'application/json',
    headers: { Authorization: `Bearer ${context.ingestToken}`, Accept: 'application/json' },
    payload: JSON.stringify(payload),
    muteHttpExceptions: true
  });
  const code = response.getResponseCode();
  const headers = response.getHeaders();
  const key = Object.keys(headers).find(k => k.toLowerCase() === 'content-type');
  const mime = key && String(headers[key]).split(';')[0].trim().toLowerCase();
  if ((code !== 200 && code !== 201) || mime !== 'application/json') {
    throw new Error('Entrega sin confirmar.');
  }
  const envelope = JSON.parse(response.getContentText());
  const status = envelope && envelope.data && envelope.data.status;
  const expected = code === 201
    ? ['created', 'needs_review']
    : ['already_processed', 'duplicate', 'ignored'];
  if (!envelope || envelope.error !== null || expected.indexOf(status) === -1) {
    throw new Error('Respuesta de Wallet sin confirmar.');
  }
  return status;
}

function getOrCreateLabel(name) {
  return GmailApp.getUserLabelByName(name) || GmailApp.createLabel(name);
}

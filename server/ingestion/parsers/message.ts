import {
  normalizeText,
  htmlToText,
  normalizeCardAlias,
} from "../../../shared/mail-normalization.js";

import type { MailMessage } from "./types.js";
export function messageBody(message: MailMessage) {
  return normalizeText(message.plainBody || htmlToText(message.htmlBody));
}
function isBankSender(message: MailMessage) {
  const from = String(message.from || "").trim();
  const address = from.match(/<([^<>]+)>\s*$/);
  return (address ? address[1]!.trim() : from).toLowerCase() === "comunicaciones@itau.com.uy";
}

// Called only when none of the parsers accepted the notice. Restrict the
// allowlist to known non-purchase messages, never guess a transaction.
export function unrecognizedBankNotice(message: MailMessage) {
  if (!isBankSender(message)) return false;
  const subject = normalizeCardAlias(message.subject);
  if (subject === "BENEFICIOS DEL MES" || subject === "NEWSLETTER") {
    // A familiar subject must not suppress a transaction with a changed format.
    return /\b(?:IMPORTE|MONTO|COMERCIO)\s*:|\b(?:CONSUMO APROBADO|TRANSFERENCIA REALIZADA|PAGO REALIZADO)\b/i.test(
      messageBody(message),
    );
  }
  return !["AVISO DE DEVOLUCION", "PAGO DE TARJETA RECIBIDO"].includes(subject);
}
export function messageMatchesItau(message: MailMessage) {
  if (!isBankSender(message)) return null;
  const subject = normalizeCardAlias(message.subject);
  if (subject.includes("AVISO DE CONSUMO APROBADO CON TARJETA DE CREDITO")) return "credit_card";
  if (subject.includes("AVISO DE CONSUMO APROBADO CON TARJETA DE DEBITO")) return "debit";
  if (subject.includes("TRANSFERENCIA REALIZADA")) return "transfer";
  if (subject === "PAGO REALIZADO") return "payment";
  return null;
}
export function messageMatchesAutomationWallet(body: string) {
  return (
    /Tarjeta\s*\/\s*Pase\s*:/i.test(body) &&
    /Nombre\s*\/\s*Contraparte\s*:/i.test(body) &&
    /Monto\s*:/i.test(body)
  );
}

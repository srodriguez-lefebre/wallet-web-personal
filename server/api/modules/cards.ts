import { schedulePurchase } from "../../db/cards/installments.js";
import { getCardActivity, getCardSchedule } from "../../db/cards/activity.js";
import { getCreditCardSummaries, getCreditCardSummary } from "../../db/cards/summary.js";
import { getCardMailSettings, replaceCardMailSettings } from "../../db/cards/mail-settings.js";
import {
  getCardCategoryUsage,
  getCardLedger,
  getCardStatementAgenda,
} from "../../db/cards/read-models.js";
import {
  archiveCreditCard,
  createCreditCard,
  createCreditCardPayment,
  createCreditCardRecord,
  deleteCreditCardPayment,
  deleteCreditCardRecord,
  ensureCreditCardStatements,
  listCreditCardRecords,
  listCreditCards,
  listCreditCardStatements,
  payCreditCardStatement,
  updateCreditCard,
  updateCreditCardRecord,
} from "../../db/index.js";
import { deleted, found } from "./helpers.js";

import type { HandlerMap } from "../handler-types.js";
export const cardsHandlers = {
  "cards.agenda": (ctx, { query }) => getCardStatementAgenda(ctx.db, query, ctx.now),
  "cards.categoryUsage": (ctx, { params }) => getCardCategoryUsage(ctx.db, params.id, ctx.now),
  "cardRecords.installments": (ctx, { params, body }) =>
    schedulePurchase(ctx.db, params.id, params.recordId, body),
  "cards.schedule": async (ctx, { params, query }) =>
    found(await getCardSchedule(ctx.db, params.id, query, ctx.now), "Purchase"),
  "cards.activity": (ctx, { params, query }) =>
    getCardActivity(ctx.db, params.id, query.offset, ctx.now, query.view),
  "cards.ledger": (ctx, { params }) => getCardLedger(ctx.db, params.id),
  "cards.refreshStatements": async (ctx) => {
    await ensureCreditCardStatements(ctx.db, ctx.now);
    return { refreshed: true };
  },
  "cards.list": (ctx) => listCreditCards(ctx.db),
  "cards.mailSettings": (ctx, { params }) => getCardMailSettings(ctx.db, params.id),
  "cards.replaceMailSettings": (ctx, { params, body }) =>
    replaceCardMailSettings(ctx.db, params.id, body.settings),
  "cards.create": (ctx, { body }) => createCreditCard(ctx.db, body),
  "cards.patch": async (ctx, { params, body }) =>
    found(await updateCreditCard(ctx.db, params.id, body), "Credit card"),
  "cards.delete": async (ctx, { params }) => {
    deleted(await archiveCreditCard(ctx.db, params.id), "Credit card");
    return { archived: true };
  },
  "cards.summaries": (ctx) => getCreditCardSummaries(ctx.db, ctx.now),
  "cards.summary": async (ctx, { params }) =>
    found(await getCreditCardSummary(ctx.db, params.id, ctx.now), "Credit card"),
  "cardRecords.list": (ctx, { params }) => listCreditCardRecords(ctx.db, params.id),
  "cardRecords.create": (ctx, { params, body }) => createCreditCardRecord(ctx.db, params.id, body),
  "cardRecords.patch": async (ctx, { params, body }) =>
    found(await updateCreditCardRecord(ctx.db, params.id, params.recordId, body), "Card movement"),
  "cardRecords.delete": async (ctx, { params }) =>
    deleted(await deleteCreditCardRecord(ctx.db, params.id, params.recordId), "Card movement"),
  "cardRecords.refund": (ctx, { params, body }) =>
    createCreditCardRecord(ctx.db, params.id, { ...body, kind: "refund" }),
  "cardPayments.create": (ctx, { params, body }) =>
    createCreditCardPayment(ctx.db, params.id, body),
  "cardPayments.delete": async (ctx, { params }) =>
    deleted(await deleteCreditCardPayment(ctx.db, params.id, params.paymentId), "Payment"),
  "cardStatements.list": (ctx, { params }) => listCreditCardStatements(ctx.db, params.id),
  "cardStatements.pay": (ctx, { params, body }) =>
    payCreditCardStatement(ctx.db, params.id, params.statementId, body),
} satisfies Pick<
  HandlerMap,
  | "cards.refreshStatements"
  | "cards.agenda"
  | "cards.categoryUsage"
  | "cardRecords.installments"
  | "cards.ledger"
  | "cards.schedule"
  | "cards.activity"
  | "cards.list"
  | "cards.mailSettings"
  | "cards.replaceMailSettings"
  | "cards.create"
  | "cards.patch"
  | "cards.delete"
  | "cards.summary"
  | "cards.summaries"
  | "cardRecords.list"
  | "cardRecords.create"
  | "cardRecords.patch"
  | "cardRecords.delete"
  | "cardRecords.refund"
  | "cardPayments.create"
  | "cardPayments.delete"
  | "cardStatements.list"
  | "cardStatements.pay"
>;

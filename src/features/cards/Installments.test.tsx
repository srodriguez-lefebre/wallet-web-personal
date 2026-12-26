// @vitest-environment jsdom
import { cardRecordResponseSchema, creditCardSchema } from "@shared/schemas";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, test, vi } from "vitest";

import { InstallmentButton } from "./Installments";

import { createActionToastRunner } from "@/lib/action-toast-runner";

const save = vi.fn();
const id = "fa223201-e58d-4ecd-81fe-266c29c9baf3";
const card = {
  id,
  ...creditCardSchema.parse({
    name: "Sample",
    issuer: "Bank",
    lastFour: "1234",
    creditLimit: 5000,
    limitCurrency: "USD",
    closingDay: 31,
    dueDay: 10,
    color: "#2563eb",
    icon: "credit-card",
    isActive: true,
  }),
};
const row = cardRecordResponseSchema.parse({
  id,
  creditCardId: id,
  walletRecordId: id,
  amount: 1200,
  amountInLimitCurrency: 1200,
  exchangeRateToLimitCurrency: 1,
  currency: "USD",
  categoryId: id,
  occurredAt: "2026-12-25T13:00:00.000Z",
});
vi.mock("@/hooks/wallet-entities", () => ({
  useCardSchedule: () => ({
    data: { parts: [{ movement: row, paid: 0, remaining: 1200 }], lockedReason: null },
  }),
}));
vi.mock("@/providers/wallet-query-provider", () => ({
  useWalletData: () => ({ mutations: { "cardRecords.installments": save } }),
}));
afterEach(() => {
  cleanup();
  save.mockClear();
});
test("an edited credit amount is previewed and returned to its form with no independent write", async () => {
  const submitRecord = vi.fn(),
    apply = vi.fn();
  render(
    <form onSubmit={submitRecord}>
      <InstallmentButton
        card={card}
        walletId={id}
        runAction={createActionToastRunner(vi.fn())}
        draft={{
          name: "Sample purchase",
          amount: 150,
          currency: "USD",
          occurredAt: row.occurredAt,
          hint: 3,
          apply,
        }}
      />
    </form>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Installments" }));
  expect(screen.getByText(/Bank notice suggests 3/)).toBeTruthy();
  expect(screen.getByText(/150/)).toBeTruthy();
  expect(screen.getAllByText(/50/).length).toBeGreaterThanOrEqual(3);
  fireEvent.click(screen.getByRole("button", { name: "Use schedule" }));
  expect(submitRecord).not.toHaveBeenCalled();
  expect(save).not.toHaveBeenCalled();
  expect(apply).toHaveBeenCalledExactlyOnceWith({
    count: 3,
    deferred: false,
    expectedClose: "2026-12-31T23:59:59.999Z",
  });
});
test("preview a deferred purchase from Records and submit once", async () => {
  const submitRecord = vi.fn();
  render(
    <form onSubmit={submitRecord}>
      <InstallmentButton card={card} walletId={id} runAction={createActionToastRunner(vi.fn())} />
    </form>,
  );
  fireEvent.click(screen.getByRole("button", { name: "Installments" }));
  fireEvent.click(screen.getByRole("button", { name: "12" }));
  fireEvent.click(screen.getByRole("button", { name: "Jan 2027" }));
  fireEvent.click(screen.getByText(/Payment schedule/));
  expect(screen.getByText("Due 10 Feb 2027")).toBeTruthy();
  expect(screen.getByText("Due 10 Jan 2028")).toBeTruthy();
  fireEvent.click(screen.getByRole("button", { name: "Save installments" }));
  await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  expect(submitRecord).not.toHaveBeenCalled();
  expect(save).toHaveBeenCalledExactlyOnceWith({
    params: { id, recordId: id },
    body: { count: 12, total: 1200, deferred: true, expectedClose: "2027-01-31T23:59:59.999Z" },
  });
});

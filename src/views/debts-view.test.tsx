// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, beforeEach, expect, test, vi } from "vitest";
import { mockWalletData } from "@shared/mock-data";

import { createActionToastRunner } from "../lib/action-toast-runner";
import { DebtsView } from "./debts-view";

const update = vi.hoisted(() => vi.fn());
const archive = vi.hoisted(() => vi.fn());

import { createDebtPayment, createDebtSettlement } from "@/lib/debt-settlement";
import { withWalletMetadata } from "@/test/legacy-wallet-view";

const payment = vi.hoisted(() => vi.fn());
const reportedToast = vi.hoisted(() => vi.fn());

let dataset = structuredClone(mockWalletData);
let settle: ReturnType<typeof createDebtSettlement>;
let partial: ReturnType<typeof createDebtPayment>;
vi.mock("@/providers/wallet-provider", () => ({
  useWallet: () => ({
    ...withWalletMetadata({
      dataset,
      recordDebtPayment: partial,
      settleDebt: settle,
      updateDebt: update,
      deleteDebt: archive,
    }),
    debtRecordCounts: { [dataset.debts[0]!.id]: 1 },
  }),
}));
vi.mock("@/lib/use-action-toast", () => ({
  useActionToast: () => ({
    toast: null,
    runAction: createActionToastRunner(reportedToast),
  }),
}));
vi.mock("@/components/ui/form/category-combobox", () => ({
  CategoryCombobox: () => null,
}));

beforeEach(() => {
  vi.stubGlobal("IS_REACT_ACT_ENVIRONMENT", true);
  update.mockClear();
  archive.mockClear();
  payment.mockReset().mockResolvedValue(undefined);
  settle = createDebtSettlement((input) => payment(input.params.id, input.body));
  partial = createDebtPayment((input) => payment(input.params.id, input.body));
  reportedToast.mockClear();

  dataset = structuredClone(mockWalletData);
  dataset.debts = [
    {
      ...dataset.debts[0]!,
      direction: "payable",
      originalAmount: 200,
      pendingAmount: 200,
      status: "active",
      accountId: dataset.accounts[0]!.id,
    },
  ];
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
async function pay(path: "partial" | "settle") {
  if (!screen.queryByRole("dialog"))
    fireEvent.click(screen.getByRole("button", { name: path === "partial" ? "Partial" : "Pay" }));
  await act(async () => {
    fireEvent.click(within(screen.getByRole("dialog")).getByRole("button", { name: "Pay" }));
  });
}
test("a payment locks identity and a balance correction sends the old amount and reason", async () => {
  render(<DebtsView />);
  fireEvent.click(screen.getByRole("button", { name: "Edit debt" }));
  const modal = within(screen.getByRole("dialog"));
  expect(modal.getByLabelText("Currency").hasAttribute("disabled")).toBe(true);
  expect(modal.getByRole("button", { name: "They owe me" }).hasAttribute("disabled")).toBe(true);
  fireEvent.change(modal.getByLabelText("Outstanding balance"), { target: { value: "155" } });
  fireEvent.click(modal.getByRole("button", { name: "Save adjustment" }));
  expect(update).not.toHaveBeenCalled();
  fireEvent.change(modal.getByLabelText("Reason for adjustment"), {
    target: { value: "Credit note" },
  });
  await act(async () => {
    fireEvent.click(modal.getByRole("button", { name: "Save adjustment" }));
  });
  expect(update).toHaveBeenCalledWith(
    dataset.debts[0]!.id,
    expect.objectContaining({
      pendingAmount: 155,
      expectedPendingAmount: 200,
      adjustmentReason: "Credit note",
    }),
  );
});
test("archiving shows the linked record count and cancellation leaves the debt intact", () => {
  render(<DebtsView />);
  fireEvent.click(screen.getByRole("button", { name: "Archive debt" }));
  const modal = within(screen.getByRole("dialog"));
  expect(modal.getByText(/linked records \(1\)/)).toBeDefined();
  fireEvent.click(modal.getByRole("button", { name: "Cancel" }));
  expect(archive).not.toHaveBeenCalled();
});
test.each(["partial", "settle"] as const)(
  "%s payments retire confirmed keys for a new identical payment",
  async (path) => {
    render(<DebtsView />);
    await pay(path);
    const firstKey = payment.mock.calls[0]![1].idempotencyKey;
    await pay(path);
    expect(payment.mock.calls[1]![1].idempotencyKey).not.toBe(firstKey);
  },
);

test("an uncertain partial payment keeps its key for the retry", async () => {
  render(<DebtsView />);
  payment.mockRejectedValueOnce(new Error("connection lost after server commit"));
  await pay("partial");
  expect(reportedToast).toHaveBeenCalledWith("error", "Could not save payment");
  const firstKey = payment.mock.calls[0]![1].idempotencyKey;
  await pay("partial");
  expect(payment.mock.calls[1]![1].idempotencyKey).toBe(firstKey);
});

test.each(["partial", "settle"] as const)(
  "%s payment retains the key when the action reports failure",
  async (path) => {
    render(<DebtsView />);
    payment.mockRejectedValueOnce(new Error("reload failed after payment"));
    await pay(path);
    const firstKey = payment.mock.calls[0]![1].idempotencyKey;
    await pay(path);
    expect(payment.mock.calls[1]![1].idempotencyKey).toBe(firstKey);
  },
);

vi.mock("@/hooks/wallet-entities", async () => {
  const { legacyEntityHooks } = await import("@/test/legacy-wallet-view");
  const { useWallet } = await import("@/providers/wallet-provider");
  return legacyEntityHooks(useWallet);
});

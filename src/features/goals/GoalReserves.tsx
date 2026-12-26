import { formatMoney } from "@shared/money";
import { Plus, PiggyBank } from "lucide-react";

import type { useGoalEditor } from "./use-goal-editor";

import { Card, CardHeader, CardTitle, CardContent } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Field, MoneyInput, NativeSelect } from "@/components/ui/form";
import { finishAction } from "@/lib/async-event";

export function GoalReserves({ model }: { model: ReturnType<typeof useGoalEditor> }) {
  const {
    reservationGoals,
    accountReads,
    goalId,
    accountId,
    reserveAmount,
    setGoalId,
    setAccountId,
    setReserveAmount,
    isWorking,
    handleReserve,
  } = model;
  const accounts = accountReads.balances.filter((a) => a.account.isActive && a.account.isVisible);
  const balance = accounts.find((b) => b.account.id === accountId);
  return (
    <Card className="min-w-0">
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <PiggyBank size={18} />
          Reserve money
        </CardTitle>
      </CardHeader>
      <CardContent>
        {!reservationGoals.length ? (
          <p className="text-sm text-muted-foreground">
            Create or reopen a visible goal to reserve money.
          </p>
        ) : accountReads.metrics.isError ? (
          <p role="alert">Account balances unavailable. Try reloading.</p>
        ) : (
          <>
            <p className="mb-4 text-sm text-muted-foreground">
              Reservations reduce the available balance. Completing the goal releases the remainder
              to the original accounts.
            </p>
            <form className="space-y-4" onSubmit={(e) => finishAction(handleReserve(e))}>
              <fieldset disabled={isWorking} className="contents">
                <Field label="Goal" htmlFor="reserve-goal">
                  <NativeSelect
                    id="reserve-goal"
                    value={goalId}
                    onChange={(e) => setGoalId(e.target.value)}
                  >
                    {!goalId && <option value="">Choose a goal</option>}
                    {reservationGoals.map((g) => (
                      <option key={g.id} value={g.id}>
                        {g.name}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field
                  label="Account"
                  htmlFor="reserve-account"
                  description={
                    balance
                      ? "Available today · " +
                        formatMoney(balance.freeBalance, balance.account.currency)
                      : undefined
                  }
                >
                  <NativeSelect
                    id="reserve-account"
                    value={accountId}
                    onChange={(e) => {
                      setAccountId(e.target.value);
                      setReserveAmount("");
                    }}
                  >
                    {(!balance || !accountId) && <option value="">Choose an account</option>}
                    {accounts.map(({ account: a }) => (
                      <option key={a.id} value={a.id}>
                        {a.name} · {a.currency}
                      </option>
                    ))}
                  </NativeSelect>
                </Field>
                <Field
                  label={balance ? "Amount · " + balance.account.currency : "Amount"}
                  htmlFor="reserve-amount"
                >
                  <MoneyInput
                    required
                    id="reserve-amount"
                    placeholder="0"
                    value={reserveAmount}
                    onValueChange={setReserveAmount}
                  />
                </Field>
                <Button
                  className="w-full"
                  type="submit"
                  disabled={!goalId || !balance || !(Number(reserveAmount) > 0)}
                >
                  <Plus size={16} />
                  Reserve
                </Button>
              </fieldset>
            </form>
          </>
        )}
      </CardContent>
    </Card>
  );
}

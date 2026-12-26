import { goalStatusLabels } from "@shared/constants";
import { formatMoney } from "@shared/money";
import { CalendarDays, ChevronRight, Flag } from "lucide-react";

import type { GoalProgress } from "@shared/types";

import { GoalFundingPlan } from "@/components/wallet/goal-funding-plan";
import { GoalProgressBar } from "@/components/wallet/goal-progress-bar";
import { Card } from "@/components/ui/card";
import { Badge } from "@/components/ui/badge";
import { formatCalendarDate } from "@/lib/utils";
import { readableForeground } from "@/lib/palette";

export function GoalCard({ item, open }: { item: GoalProgress; open: () => void }) {
  const { goal } = item;
  return (
    <Card className="min-w-0 space-y-4 p-4 sm:p-5">
      <button
        type="button"
        className="group flex w-full min-w-0 items-center gap-3 rounded-md text-left outline-none focus-visible:ring-2 focus-visible:ring-ring"
        onClick={open}
      >
        <span
          aria-hidden
          className="grid size-10 shrink-0 place-items-center rounded-xl"
          style={{ backgroundColor: goal.color, color: readableForeground(goal.color) }}
        >
          <Flag size={17} />
        </span>
        <span className="min-w-0 flex-1 [overflow-wrap:anywhere]">
          <strong className="block group-hover:text-primary">{goal.name}</strong>
          <span className="block text-xs text-muted-foreground">
            Target {formatMoney(goal.targetAmount, goal.currency)}
          </span>
        </span>
        <ChevronRight size={17} />
      </button>
      <GoalProgressBar progress={item} />
      {item.hasMissingExchangeRate ? (
        <p className="text-sm text-muted-foreground">
          An exchange rate is needed to calculate these totals.
        </p>
      ) : (
        <dl className="grid grid-cols-2 gap-2 text-sm">
          <div className="rounded-xl bg-muted/70 p-3">
            <dt className="text-muted-foreground">Reserved</dt>
            <dd className="font-semibold">{formatMoney(item.reserved, goal.currency)}</dd>
          </div>
          <div className="rounded-xl bg-muted/70 p-3">
            <dt className="text-muted-foreground">Spent</dt>
            <dd className="font-semibold">{formatMoney(item.spent, goal.currency)}</dd>
          </div>
        </dl>
      )}
      <GoalFundingPlan progress={item} />
      <div className="flex flex-wrap gap-2">
        <Badge variant={goal.status === "active" ? "success" : "muted"}>
          {goalStatusLabels[goal.status]}
        </Badge>
        {!goal.isVisible && <Badge variant="muted">Hidden</Badge>}
        {goal.autoCaptureEnabled && <Badge variant="info">Automatic capture</Badge>}
        {goal.deadline && (
          <Badge variant="muted">
            <CalendarDays className="mr-1" size={13} />
            <time dateTime={goal.deadline}>{formatCalendarDate(goal.deadline)}</time>
          </Badge>
        )}
      </div>
    </Card>
  );
}

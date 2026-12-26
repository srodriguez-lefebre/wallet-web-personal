import { billingDate } from "@shared/card-cycle";
import { formatMoney } from "@shared/money";
import { ArrowRight, ChevronRight, Inbox } from "lucide-react";
import { Link } from "react-router-dom";

import type { CardAgenda } from "@shared/card-read-contract";

import { cn, formatCalendarDate } from "@/lib/utils";
import { useWallet } from "@/providers/wallet-provider";
import { Card } from "@/components/ui/card";

export function StatementAgenda({
  entries,
  overview = false,
}: {
  entries: CardAgenda;
  overview?: boolean;
}) {
  const { recordSummary, openReviewQueue } = useWallet();
  const review = recordSummary?.review ?? 0;
  const visible = overview ? entries.slice(0, 3) : entries;
  return (
    <Card className="min-w-0 p-4 sm:p-5">
      <div className="flex items-center justify-between gap-2">
        <h2 className="font-semibold tracking-tight">Up next</h2>
        {overview ? (
          <Link
            to="/cards"
            className="inline-flex min-h-8 items-center gap-1 text-sm font-medium text-primary"
          >
            Cards
            <ChevronRight size={16} />
          </Link>
        ) : (
          <span className="text-xs text-muted-foreground">{entries.length} pending</span>
        )}
      </div>
      <div className="mt-2 divide-y">
        {!visible.length && (
          <p className="py-4 text-sm text-muted-foreground">No closed statement pending</p>
        )}
        {visible.map((entry) => {
          const { card, statement, urgency, daysUntilDue } = entry;
          const due = billingDate(statement.dueAt, statement.billingTimeZone);
          const closed = billingDate(statement.cycleEnd, statement.billingTimeZone);
          const overdue = urgency === "overdue";
          const when = overdue
            ? "Overdue · " + Math.abs(daysUntilDue) + (daysUntilDue === -1 ? " day" : " days")
            : urgency === "today"
              ? "Due today"
              : overview
                ? "Due " + formatCalendarDate(due, "short")
                : daysUntilDue === 1
                  ? "Due tomorrow"
                  : "Due in " + daysUntilDue + " days";
          return (
            <Link
              key={statement.id}
              className="group grid min-w-0 grid-cols-[auto_minmax(0,1fr)_auto_auto] items-center gap-2 rounded-sm py-3 text-sm sm:gap-3"
              to={entry.href}
            >
              <time
                dateTime={due}
                aria-hidden="true"
                className={cn(
                  "grid h-11 w-10 place-content-center rounded-xl text-center text-sm font-bold leading-4",
                  overdue
                    ? "bg-red-500/10 text-red-800 dark:text-red-300"
                    : "bg-primary/10 text-primary",
                )}
              >
                <span className="text-[10px] font-semibold uppercase">
                  {new Date(due).toLocaleDateString("en-US", { timeZone: "UTC", month: "short" })}
                </span>
                {due.slice(8)}
              </time>
              <div className="min-w-0 [overflow-wrap:anywhere]">
                <p className="font-semibold group-hover:text-primary">
                  {card.name} · {card.lastFour}
                </p>
                <p
                  className={cn(
                    "mt-0.5 text-xs",
                    overdue ? "text-red-800 dark:text-red-300" : "text-muted-foreground",
                  )}
                >
                  {when}
                  {entry.paidAmountInLimitCurrency > 0 ? " · Partial" : ""}
                </p>
                {!overview && (
                  <time
                    dateTime={closed}
                    aria-label={"Statement closed " + formatCalendarDate(closed)}
                    className="mt-1 block text-xs text-muted-foreground"
                  >
                    Closed {formatCalendarDate(closed, "short")}
                  </time>
                )}
              </div>
              <span className="text-right">
                <strong className="tabular-nums">
                  {formatMoney(entry.dueAmountInLimitCurrency, card.limitCurrency)}
                </strong>
                {!overview && (
                  <time
                    dateTime={due}
                    aria-label={"Due " + formatCalendarDate(due)}
                    className="mt-1 block text-xs text-muted-foreground"
                  >
                    {formatCalendarDate(due, "short")}
                  </time>
                )}
              </span>
              <ChevronRight
                size={15}
                aria-hidden
                className="text-muted-foreground group-hover:text-primary"
              />
            </Link>
          );
        })}
      </div>
      {review > 0 && (
        <Link
          to="/records"
          onClick={() => openReviewQueue()}
          className="mt-2 flex items-center gap-2 rounded-xl bg-primary/[0.07] p-3 text-sm font-medium text-primary"
        >
          <Inbox aria-hidden size={17} />
          {review} {review === 1 ? "record needs" : "records need"} review
          <ArrowRight aria-hidden size={16} className="ml-auto" />
        </Link>
      )}
    </Card>
  );
}

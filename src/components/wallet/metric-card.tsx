import type { LucideIcon } from "lucide-react";

import { cn } from "@/lib/utils";

const tones = {
  default: "text-foreground",
  success: "text-emerald-700 dark:text-emerald-300",
  danger: "text-red-600 dark:text-red-300",
};

type MetricCardProps = {
  label: string;
  value: string;
  detail: string;
  icon: LucideIcon;
  tone?: keyof typeof tones;
  onClick: () => void;
};

export function MetricCard({
  label,
  value,
  detail,
  icon: Icon,
  tone = "default",
  onClick,
}: MetricCardProps) {
  return (
    <button
      type="button"
      className="group flex min-w-0 flex-col rounded-2xl border bg-card p-3 text-left shadow-soft transition [container-type:inline-size] hover:border-primary/40 hover:shadow-md sm:p-4 xl:p-5"
      onClick={onClick}
    >
      <span className="flex w-full items-center justify-between gap-1 text-[0.6875rem] font-semibold uppercase tracking-wider text-muted-foreground sm:text-xs">
        {label}
        <span className="grid size-7 shrink-0 place-items-center rounded-lg bg-muted transition-colors group-hover:bg-primary/10 group-hover:text-primary sm:size-8 sm:rounded-xl">
          <Icon className="size-4 sm:size-[18px]" aria-hidden />
        </span>
      </span>
      <strong
        className={cn(
          "mt-1 max-w-full font-semibold leading-tight tracking-tight tabular-nums [overflow-wrap:anywhere]",
          value.length > 12
            ? "text-[clamp(0.9375rem,10cqi,1.5rem)]"
            : "text-[clamp(1.0625rem,13cqi,1.75rem)]",
          tones[tone],
        )}
      >
        {value}
      </strong>
      <span className="mt-1.5 max-w-full text-xs leading-4 text-muted-foreground [overflow-wrap:anywhere] sm:text-[0.8125rem] sm:leading-5">
        {detail}
      </span>
    </button>
  );
}

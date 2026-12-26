import * as ProgressPrimitive from "@radix-ui/react-progress";

import type { CSSProperties } from "react";

import { cn } from "@/lib/utils";

interface ProgressProps {
  value: number;
  label: string;
  valueText?: string;
  className?: string;
  indicatorClassName?: string;
  indicatorStyle?: CSSProperties;
}

export function Progress({
  value,
  label,
  valueText,
  className,
  indicatorClassName,
  indicatorStyle,
}: ProgressProps) {
  const actual = Number.isFinite(value) ? value : 0;
  const percent = Math.min(100, Math.max(0, actual));
  const display = Number(actual.toFixed(2)) + "%";
  return (
    <ProgressPrimitive.Root
      value={percent}
      aria-label={label}
      getValueLabel={() => valueText ?? (actual > 100 ? display + " · over target" : display)}
      className={cn("relative h-2 w-full overflow-hidden rounded-full bg-muted", className)}
    >
      <ProgressPrimitive.Indicator
        className={cn("h-full bg-primary transition-all", indicatorClassName)}
        style={{
          ...indicatorStyle,
          transform: `translateX(-${100 - percent}%)`,
        }}
      />
    </ProgressPrimitive.Root>
  );
}

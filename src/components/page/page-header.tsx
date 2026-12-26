import type { PropsWithChildren } from "react";

interface PageHeaderProps extends PropsWithChildren {
  eyebrow?: string;
  title: string;
  description?: string;
}

export function PageHeader({ eyebrow, title, description, children }: PageHeaderProps) {
  return (
    <div className="mb-5 flex min-w-0 flex-wrap items-center justify-between gap-x-3 gap-y-1.5 sm:mb-6 sm:gap-y-3">
      <div className="contents min-w-0 flex-1 basis-40 [overflow-wrap:anywhere] sm:block">
        {eyebrow && eyebrow !== title ? (
          <p className="basis-full text-sm font-medium text-primary">{eyebrow}</p>
        ) : null}
        <h1 className="min-w-0 flex-1 basis-32 text-2xl font-bold tracking-tight text-foreground sm:mt-1 sm:text-[1.75rem]">
          {title}
        </h1>
        {description ? (
          <p className="order-last max-w-2xl basis-full text-xs leading-5 text-muted-foreground sm:mt-1 sm:text-sm">
            {description}
          </p>
        ) : null}
      </div>
      {children ? <div className="flex min-w-0 max-w-full flex-wrap gap-2">{children}</div> : null}
    </div>
  );
}

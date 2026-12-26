import { useMemo, useState, type PropsWithChildren } from "react";
import {
  BarChart3,
  Banknote,
  CalendarDays,
  ListChecks,
  CreditCard as CreditCardIcon,
  Download,
  Flag,
  LayoutGrid,
  LineChart,
  Ellipsis,
  Plus,
  ReceiptText,
  Settings,
  WalletCards,
} from "lucide-react";
import { NavLink, useNavigate, useLocation } from "react-router-dom";
import { monthKey } from "@shared/dates";

import { WalletQueryStatus } from "./wallet-query-status";

import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogDescription,
} from "@/components/ui/dialog";
import { DateInput, NativeSelect } from "@/components/ui/form";
import { Button } from "@/components/ui/button";
import { GlobalSearch } from "@/components/wallet/global-search";
import { WalletNotifications } from "@/components/wallet/wallet-notifications";
import { usePagePosition } from "@/hooks/use-page-position";
import { useWallet } from "@/providers/wallet-provider";
import { cn } from "@/lib/utils";

const navItems = [
  { label: "Overview", href: "/", icon: LayoutGrid },
  { label: "Records", href: "/records", icon: ReceiptText },
  { label: "Cards", href: "/cards", icon: CreditCardIcon },
  { label: "Accounts", href: "/accounts", icon: WalletCards },
  { label: "Analytics", href: "/analytics", icon: BarChart3 },
  { label: "Goals", href: "/goals", icon: Flag },
  { label: "Debts", href: "/debts", icon: Banknote },
  { label: "Investments", href: "/investments", icon: LineChart },
  { label: "Manual plans", href: "/plans", icon: ListChecks },
  { label: "Data", href: "/data", icon: Download },
  { label: "Settings", href: "/settings", icon: Settings },
];

export function AppShell({ children }: PropsWithChildren) {
  const navigate = useNavigate();
  const { pathname, key } = useLocation();
  const {
    dataset,
    availableMonths,
    selectedMonth,
    selectedPeriodMode,
    customDateRange,
    setSelectedMonth,
    setAllPeriod,
    setCustomDateRange,
    requestNewRecord,
    isReviewQueueOpen,
  } = useWallet();
  usePagePosition(key + (pathname === "/records" && isReviewQueueOpen ? ":review" : ""));
  const [isMobileNavOpen, setIsMobileNavOpen] = useState(false);
  const monthOptions = useMemo(
    () =>
      Array.from(new Set([selectedMonth, ...availableMonths, monthKey(new Date())]))
        .sort()
        .reverse(),
    [availableMonths, selectedMonth],
  );
  const periodSelectValue =
    selectedPeriodMode === "custom"
      ? "custom"
      : selectedPeriodMode === "all"
        ? "all"
        : selectedMonth;

  function formatMonthLabel(month: string) {
    return new Intl.DateTimeFormat("en-US", {
      month: "short",
      year: "numeric",
      timeZone: "UTC",
    }).format(new Date(`${month}-01T00:00:00.000Z`));
  }

  function openNewRecord() {
    requestNewRecord();
    void navigate("/records");
    setIsMobileNavOpen(false);
  }

  function handlePeriodChange(value: string) {
    if (value === "all") {
      setAllPeriod();
      return;
    }

    if (value === "custom") {
      setCustomDateRange(customDateRange);
      return;
    }

    setSelectedMonth(value);
  }

  function links(from: number, to?: number) {
    return navItems.slice(from, to).map(({ href, label, icon: Icon }) => (
      <NavLink
        key={href}
        to={href}
        end={href === "/"}
        onClick={() => setIsMobileNavOpen(false)}
        className={({ isActive }) =>
          cn(
            "flex min-h-11 min-w-0 items-center gap-3 rounded-xl px-3 py-2.5 text-sm font-medium text-muted-foreground transition-colors hover:bg-secondary hover:text-foreground",
            isActive && "bg-primary/[0.09] font-semibold text-primary",
          )
        }
      >
        <Icon size={18} aria-hidden />
        {label}
      </NavLink>
    ));
  }
  const groups = [
    { title: "Everyday", from: 0, to: 4 },
    { title: "Planning", from: 4, to: 9 },
  ];
  const moreActive = !navItems
    .slice(0, 3)
    .some(
      (item) =>
        pathname === item.href || (item.href !== "/" && pathname.startsWith(item.href + "/")),
    );
  return (
    <div className="min-h-dvh bg-background text-foreground">
      <a
        href="#main"
        className="sr-only focus:not-sr-only focus:fixed focus:left-4 focus:top-2 focus:z-50 focus:rounded-lg focus:bg-card focus:p-3"
      >
        Skip to content
      </a>
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-[13.75rem] overflow-y-auto border-r bg-card px-3 py-6 lg:flex lg:flex-col">
        <div className="mb-8 flex items-center gap-2.5 px-3">
          <span className="grid size-9 place-items-center rounded-xl bg-primary text-primary-foreground shadow-sm">
            <WalletCards size={20} />
          </span>
          <span className="text-xl font-bold tracking-tight">Wallet</span>
        </div>
        <nav aria-label="Main" className="flex flex-1 flex-col gap-6">
          {groups.map((group) => (
            <div key={group.title}>
              <p className="mb-2 px-3 text-[11px] font-semibold uppercase tracking-widest text-muted-foreground">
                {group.title}
              </p>
              {links(group.from, group.to)}
            </div>
          ))}
          <div className="mt-auto border-t pt-3">{links(9)}</div>
        </nav>
      </aside>
      <div className="min-w-0 lg:pl-[13.75rem]">
        <div className="mx-auto max-w-[1500px] px-4 lg:px-7 xl:px-10">
          <header className="relative z-20 flex min-w-0 flex-wrap items-center gap-2 py-3 lg:py-5">
            <div className="relative mr-auto min-w-0 flex-1 sm:max-w-[10.5rem]">
              <CalendarDays
                size={16}
                aria-hidden
                className="pointer-events-none absolute left-3 top-3 text-muted-foreground"
              />
              <NativeSelect
                value={periodSelectValue}
                onChange={(event) => handlePeriodChange(event.target.value)}
                aria-label="Period"
                className="rounded-xl bg-card pl-9 text-sm font-medium shadow-sm"
              >
                {monthOptions.map((month) => (
                  <option key={month} value={month}>
                    {formatMonthLabel(month)}
                  </option>
                ))}
                <option value="all">All history</option>
                <option value="custom">Custom range</option>
              </NativeSelect>
            </div>
            {selectedPeriodMode === "custom" && (
              <div className="order-last grid w-full grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)] items-center gap-2 lg:order-none lg:mr-auto lg:max-w-[22rem]">
                <DateInput
                  aria-label="Start date"
                  className="min-w-0 bg-card px-2"
                  value={customDateRange.from}
                  max={customDateRange.to}
                  onChange={(e) => {
                    if (e.target.value && e.target.value <= customDateRange.to)
                      setCustomDateRange({ ...customDateRange, from: e.target.value });
                  }}
                />
                <span className="text-xs text-muted-foreground">to</span>
                <DateInput
                  aria-label="End date"
                  className="min-w-0 bg-card px-2"
                  value={customDateRange.to}
                  min={customDateRange.from}
                  onChange={(e) => {
                    if (e.target.value && e.target.value >= customDateRange.from)
                      setCustomDateRange({ ...customDateRange, to: e.target.value });
                  }}
                />
              </div>
            )}
            <span className="mr-2 hidden text-xs font-semibold text-muted-foreground sm:inline">
              {dataset.settings.primaryCurrency}
            </span>
            <GlobalSearch />
            <WalletNotifications />
            <Button
              size="icon"
              onClick={openNewRecord}
              aria-label="New record"
              className="rounded-xl shadow-sm lg:w-auto lg:px-4"
            >
              <Plus size={18} />
              <span className="hidden lg:inline">New record</span>
            </Button>
          </header>
          <main id="main" className="min-w-0 pb-28 pt-2 lg:pb-12">
            <WalletQueryStatus />
            {children}
          </main>
        </div>
      </div>
      <nav
        aria-label="Mobile"
        className="fixed inset-x-0 bottom-0 z-30 grid grid-cols-4 gap-1 border-t bg-card/95 p-2 pb-[max(.5rem,env(safe-area-inset-bottom))] backdrop-blur lg:hidden"
      >
        {navItems.slice(0, 3).map(({ label, href, icon: Icon }) => (
          <NavLink
            key={href}
            to={href}
            end={href === "/"}
            className={({ isActive }) =>
              cn(
                "grid min-h-[52px] place-content-center justify-items-center gap-1 rounded-xl py-1 text-xs font-medium text-muted-foreground",
                isActive && "bg-primary/[0.09] font-semibold text-primary",
              )
            }
          >
            <Icon size={20} aria-hidden />
            {label}
          </NavLink>
        ))}
        <button
          type="button"
          aria-haspopup="dialog"
          aria-expanded={isMobileNavOpen}
          className={cn(
            "grid place-content-center justify-items-center gap-1 rounded-xl text-xs font-medium text-muted-foreground",
            moreActive && "bg-primary/[0.09] font-semibold text-primary",
          )}
          onClick={() => setIsMobileNavOpen(true)}
        >
          <Ellipsis size={20} />
          More
        </button>
      </nav>
      {isMobileNavOpen && (
        <Dialog open onOpenChange={setIsMobileNavOpen}>
          <DialogContent>
            <DialogHeader>
              <DialogTitle>More</DialogTitle>
              <DialogDescription>Accounts, planning and wallet settings</DialogDescription>
            </DialogHeader>
            <nav aria-label="Other pages" className="grid gap-1 sm:grid-cols-2">
              {links(3)}
            </nav>
          </DialogContent>
        </Dialog>
      )}
    </div>
  );
}

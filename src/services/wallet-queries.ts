import {
  QueryClient,
  infiniteQueryOptions,
  notifyManager,
  queryOptions,
} from "@tanstack/react-query";

import type { InfiniteData } from "@tanstack/react-query";
import type { OperationResponse } from "@shared/api-contract";
import type { ClientInput, WalletClient } from "./api-client";

type RecordsQuery = NonNullable<ClientInput<"records.list">["query"]>;
export type RecordQueryFilters = Omit<RecordsQuery, "cursor">;
export const referenceKey = ["reference"] as const;
export const defaultPageSize = 100;
const timeZone = () => Intl.DateTimeFormat().resolvedOptions().timeZone;
export function createWalletQueryClient() {
  return new QueryClient({
    defaultOptions: { queries: { retry: false, staleTime: 30_000 }, mutations: { retry: false } },
  });
}
export function recordsKey(filters: RecordQueryFilters = {}) {
  return ["records", normalizeRecordFilters(filters)] as const;
}
function normalizeRecordFilters(filters: RecordQueryFilters): RecordQueryFilters {
  const normalized = { ...filters, limit: filters.limit ?? defaultPageSize };
  if (normalized.type === "all") delete normalized.type;
  if (normalized.paymentStatus === "all") delete normalized.paymentStatus;
  normalized.search = normalized.search?.trim() || undefined;
  normalized.note = normalized.note?.trim() || undefined;
  if (!normalized.search || normalized.searchMode === "legacy") delete normalized.searchMode;
  if (!normalized.categoryId || normalized.categoryMode === "exact") delete normalized.categoryMode;
  if (!normalized.from && !normalized.to) delete normalized.timeZone;
  if (!normalized.search) delete normalized.search;
  if (!normalized.note) delete normalized.note;
  return normalized;
}
export function categoriesQueryOptions(client: WalletClient, includeArchived = false) {
  return queryOptions({
    queryKey: ["categories", includeArchived] as const,
    queryFn: ({ signal }) =>
      client["categories.list"]({
        query: { includeArchived: includeArchived ? "true" : undefined },
        signal,
      }),
  });
}
export function categoryUsageQueryOptions(client: WalletClient, ids?: string) {
  return queryOptions({
    queryKey: ["category-usage", ids] as const,
    queryFn: ({ signal }) => client["categories.usage"]({ query: { ids }, signal }),
  });
}
export function referenceQueryOptions(client: WalletClient, zone = timeZone()) {
  return queryOptions({
    queryKey: referenceKey,
    queryFn: ({ signal }) => client["wallet.reference"]({ query: { timeZone: zone }, signal }),
  });
}
export function recordsQueryOptions(client: WalletClient, filters: RecordQueryFilters = {}) {
  const normalized = normalizeRecordFilters(filters);
  return infiniteQueryOptions({
    queryKey: recordsKey(filters),
    initialPageParam: null as string | null,
    queryFn: ({ pageParam, signal }) =>
      client["records.list"]({
        query: {
          ...normalized,
          cursor: pageParam ?? undefined,
        },
        signal,
      }),
    getNextPageParam: (lastPage) => (lastPage.hasMore ? lastPage.nextCursor : null),
  });
}
export function walletBootstrapQueryOptions(
  cache: QueryClient,
  client: WalletClient,
  options: { signal?: AbortSignal; timeZone?: string; recordsLimit?: number } = {},
) {
  const limit = options.recordsLimit ?? defaultPageSize;
  return queryOptions({
    queryKey: ["bootstrap"],
    staleTime: Infinity,
    gcTime: Infinity,
    queryFn: async () => {
      const data = await client["wallet.bootstrapReference"]({
        body: {
          recordsLimit: limit,
          recordsCursor: null,
          timeZone: options.timeZone ?? timeZone(),
        },
        signal: options.signal,
      });
      if (options.signal?.aborted) throw new DOMException("Session ended", "AbortError");
      notifyManager.batch(() => {
        cache.setQueryData(referenceKey, data.reference);
        cache.setQueryData<InfiniteData<OperationResponse<"records.list">, string | null>>(
          recordsKey({ limit }),
          { pages: [data.recordsPage], pageParams: [null] },
        );
      });
      return data;
    },
  });
}
export function ensureWalletBootstrap(
  cache: QueryClient,
  client: WalletClient,
  options: { signal?: AbortSignal; timeZone?: string; recordsLimit?: number } = {},
) {
  return cache.fetchQuery(walletBootstrapQueryOptions(cache, client, options));
}
export function analyticsQueryOptions(
  client: WalletClient,
  query: NonNullable<ClientInput<"analytics.summary">["query"]>,
) {
  return queryOptions({
    queryKey: ["analytics", query] as const,
    queryFn: ({ signal }) => client["analytics.summary"]({ query, signal }),
  });
}
export function cardSummariesQueryOptions(client: WalletClient) {
  return queryOptions({
    queryKey: ["card-summary", "all"] as const,
    queryFn: ({ signal }) => client["cards.summaries"]({ signal }),
  });
}
export function cardScheduleQueryOptions(
  client: WalletClient,
  id: string,
  query: NonNullable<ClientInput<"cards.schedule">["query"]>,
) {
  return queryOptions({
    queryKey: ["card-ledger", id, "schedule", query] as const,
    queryFn: ({ signal }) => client["cards.schedule"]({ params: { id }, query, signal }),
    staleTime: 0,
  });
}
export function cardActivityQueryOptions(client: WalletClient, id: string) {
  return infiniteQueryOptions({
    queryKey: ["card-ledger", id, "activity"] as const,
    initialPageParam: 0,
    queryFn: ({ pageParam, signal }) =>
      client["cards.activity"]({
        params: { id },
        query: { offset: pageParam, view: pageParam > 0 ? "history" : "full" },
        signal,
      }),
    getNextPageParam: (page) => page.next,
  });
}
export function cardSummaryQueryOptions(client: WalletClient, id: string) {
  return queryOptions({
    queryKey: ["card-summary", id] as const,
    queryFn: ({ signal }) => client["cards.summary"]({ params: { id }, signal }),
  });
}
export function cardMailSettingsQueryOptions(client: WalletClient, id: string) {
  return queryOptions({
    queryKey: ["card-mail-settings", id] as const,
    queryFn: ({ signal }) => client["cards.mailSettings"]({ params: { id }, signal }),
  });
}
export function cardAgendaQueryOptions(client: WalletClient, zone = timeZone()) {
  return queryOptions({
    queryKey: ["attention", "cards", zone] as const,
    queryFn: ({ signal }) => client["cards.agenda"]({ query: { timeZone: zone }, signal }),
  });
}
export function cardCategoryUsageQueryOptions(client: WalletClient, id: string) {
  return queryOptions({
    queryKey: ["card-summary", id, "categories"] as const,
    queryFn: ({ signal }) => client["cards.categoryUsage"]({ params: { id }, signal }),
  });
}
export function cardLedgerQueryOptions(client: WalletClient, id: string) {
  return queryOptions({
    queryKey: ["card-ledger", id] as const,
    queryFn: ({ signal }) => client["cards.ledger"]({ params: { id }, signal }),
  });
}
export function reportDetailsQueryOptions(
  client: WalletClient,
  query: NonNullable<ClientInput<"analytics.details">["query"]>,
) {
  return queryOptions({
    queryKey: ["analytics", "details", query] as const,
    queryFn: ({ signal }) => client["analytics.details"]({ query, signal }),
  });
}
export function balanceTrendQueryOptions(
  client: WalletClient,
  query: NonNullable<ClientInput<"analytics.balanceTrend">["query"]>,
) {
  return queryOptions({
    queryKey: ["account-balances", "trend", query] as const,
    queryFn: ({ signal }) => client["analytics.balanceTrend"]({ query, signal }),
  });
}
export function cardStatementsQueryOptions(client: WalletClient, id: string) {
  return queryOptions({
    queryKey: ["card-statements", id] as const,
    queryFn: ({ signal }) => client["cardStatements.list"]({ params: { id }, signal }),
  });
}
export function cardRecordsQueryOptions(client: WalletClient, id: string) {
  return queryOptions({
    queryKey: ["card-records", id] as const,
    queryFn: ({ signal }) => client["cardRecords.list"]({ params: { id }, signal }),
  });
}

export function accountBalancesQueryOptions(
  client: WalletClient,
  query: NonNullable<ClientInput<"analytics.accountBalances">["query"]> = {},
) {
  const normalized = { ...query, timeZone: query.timeZone ?? timeZone() };
  return queryOptions({
    queryKey: ["account-balances", normalized] as const,
    queryFn: ({ signal }) => client["analytics.accountBalances"]({ query: normalized, signal }),
  });
}
export function goalProgressQueryOptions(client: WalletClient) {
  return queryOptions({
    queryKey: ["goal-progress"] as const,
    queryFn: ({ signal }) => client["analytics.goalProgress"]({ signal }),
  });
}

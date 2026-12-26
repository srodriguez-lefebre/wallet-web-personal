import { ArrowLeft, Plus } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";

import type { CardActivity } from "@shared/card-read-contract";

import { CardHistory } from "@/features/cards/CardHistory";
import { CardLimit } from "@/features/cards/CardLimit";
import { StatementPanel } from "@/features/cards/StatementPanel";
import { CardMovementDialog } from "@/features/cards/CardMovementDialog";
import { Forecast } from "@/features/cards/Forecast";
import { PageHeader } from "@/components/page/page-header";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";
import { Card, CardContent } from "@/components/ui/card";
import { useCard } from "@/hooks/wallet-entities";
import { useActionToast } from "@/lib/use-action-toast";

export function CardDetailView() {
  const { cardId = "" } = useParams();
  return <CardDetail key={cardId} cardId={cardId} />;
}
function CardDetail({ cardId }: { cardId: string }) {
  const { summary, activity, card, isPending, isError } = useCard(cardId);
  const [editing, setEditing] = useState<"create" | CardActivity["movements"][number]>();
  const { toast, runAction } = useActionToast();
  const first = activity.data?.pages[0];
  if (isPending || (!first && isError)) return <ReadState label="card" error={isError} />;
  if (!card || !summary.data || !first)
    return (
      <Card>
        <CardContent className="py-12 text-center">Card not found.</CardContent>
      </Card>
    );
  const ready = !isError && !summary.isFetching && !activity.isFetching;
  const pages = activity.data!.pages;
  const original = editing === "create" ? undefined : editing;
  return (
    <div className="min-w-0 space-y-4">
      <ActionToast toast={toast} />
      <Link
        to="/cards"
        className="inline-flex min-h-9 items-center gap-2 text-sm font-medium text-primary hover:underline"
      >
        <ArrowLeft size={16} />
        Cards
      </Link>
      <PageHeader
        title={card.name + " •••• " + card.lastFour}
        description={card.issuer + " · closes day " + card.closingDay + " · due day " + card.dueDay}
      >
        {card.isActive && (
          <Button onClick={() => setEditing("create")}>
            <Plus size={16} />
            Add movement
          </Button>
        )}
      </PageHeader>
      {isError && (
        <p role="alert" className="text-sm text-destructive">
          Could not refresh card activity. Refresh before making a payment.
        </p>
      )}
      <div className="grid min-w-0 items-start gap-4 lg:grid-cols-2">
        <StatementPanel
          card={card}
          statements={first.statements}
          ready={ready}
          runAction={runAction}
        />
        <div className="grid min-w-0 gap-4">
          <Forecast items={first.forecast} />
          <Card className="p-5">
            <CardLimit summary={summary.data} />
          </Card>
        </div>
      </div>
      <CardHistory
        card={card}
        movements={pages.flatMap((p) => p.movements)}
        payments={pages.flatMap((p) => p.payments)}
        runAction={runAction}
        edit={setEditing}
      />
      {activity.hasNextPage && (
        <div className="flex justify-center">
          <Button
            variant="outline"
            disabled={activity.isFetching}
            onClick={() => void activity.fetchNextPage({ cancelRefetch: false })}
          >
            {activity.isFetchingNextPage ? "Loading…" : "Load more activity"}
          </Button>
        </div>
      )}
      {editing && (
        <CardMovementDialog
          original={original}
          locked={Boolean(original?.locked)}
          card={card}
          close={() => setEditing(undefined)}
          runAction={runAction}
        />
      )}
    </div>
  );
}

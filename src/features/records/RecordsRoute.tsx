import { useEffect, useRef } from "react";
import { useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { uuidSchema } from "@shared/schemas";

import { RecordFormDialog } from "./RecordFormDialog";
import { useRecordForm } from "./use-record-form";
import { RecordsView } from "./RecordsView";

import type { WalletRecord } from "@shared/types";

import { useRecords } from "@/hooks/wallet-entities";
import { ReadState } from "@/components/page/read-state";
import { ActionToast } from "@/components/ui/action-toast";
import { Button } from "@/components/ui/button";

export function RecordsRoute() {
  const [params] = useSearchParams();
  const recordId = uuidSchema.safeParse(params.get("recordId"));
  const location = useLocation();
  const navigate = useNavigate();
  const state = location.state as { fromReport?: boolean } | null;
  if (recordId.success) return <OriginalRecord key={recordId.data} id={recordId.data} />;
  return (
    <>
      {state?.fromReport && (
        <Button variant="ghost" className="mb-3" onClick={() => void navigate(-1)}>
          ← Back to report
        </Button>
      )}
      <RecordsView />
    </>
  );
}

function OriginalRecord({ id }: { id: string }) {
  const { records, query } = useRecords({ recordId: id, limit: 1 });
  const navigate = useNavigate();
  const state = useLocation().state as { fromWallet?: boolean } | null;
  function close() {
    if (state?.fromWallet) void navigate(-1);
    else void navigate("/records", { replace: true });
  }
  const record = records[0];
  if (query.isPending) return <ReadState label="original record" error={false} />;
  return record ? (
    <OriginalEditor record={record} close={close} />
  ) : (
    <div className="space-y-3">
      <p role="status">
        {query.isError ? "Could not load this record." : "This record is archived or unavailable."}
      </p>
      <Button onClick={close}>Back</Button>
    </div>
  );
}

function OriginalEditor({ record, close }: { record: WalletRecord; close: () => void }) {
  const form = useRecordForm();
  const opened = useRef(false);
  const wasVisible = useRef(false);
  useEffect(() => {
    if (!opened.current) {
      opened.current = true;
      form.loadRecord(record);
    } else if (form.isRecordDialogOpen) wasVisible.current = true;
    else if (wasVisible.current) close();
  }, [form, record, close]);
  return (
    <>
      <ActionToast toast={form.toast} />
      <RecordFormDialog model={form} />
    </>
  );
}

import { format, parseISO } from "date-fns";

import { RecordRow, type RecordRowModel } from "./RecordRow";

import type { WalletRecord } from "@shared/types";
import type { RecordIndexes } from "./record-indexes";

export function RecordDayGroup({
  day,
  records,
  model,
  indexes,
}: {
  day: string;
  records: WalletRecord[];
  model: RecordRowModel;
  indexes: RecordIndexes;
}) {
  return (
    <div key={day}>
      <div className="mb-1 flex items-center justify-between gap-3 text-xs text-muted-foreground">
        <p className="font-semibold">{format(parseISO(day), "dd/MM/yyyy")}</p>
        <div className="flex-1 border-t" />
        <span>
          {records.length} {records.length === 1 ? "record" : "records"}
        </span>
      </div>
      <div className="divide-y">
        {records.map((record) => (
          <RecordRow key={record.id} record={record} model={model} indexes={indexes} />
        ))}
      </div>
    </div>
  );
}

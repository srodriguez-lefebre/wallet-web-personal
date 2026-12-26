import { sql } from "drizzle-orm";

import { goalHistoryPreview, type GoalPatch } from "../../../shared/schemas.js";

import type { Db } from "../input-types.js";

type Range = { from: string; to: string };

// Date rules use the UTC day of the stored record, just like records/goal-links.
// Never rewrite an existing link or retroactively consume a reservation.
function candidates(id: string, range: Range) {
  return sql`select r.id,r.updated_at from records r
  where r.deleted_at is null and r.type='expense' and r.payment_status<>'cancelled'
    and r.occurred_at >= (${range.from}::date::timestamp at time zone 'UTC')
    and r.occurred_at < ((${range.to}::date+1)::timestamp at time zone 'UTC')
    and not exists (select 1 from record_goals rg where rg.record_id=r.id and rg.goal_id=${id}::uuid)`;
}
function signature(id: string, range: Range) {
  return sql`select count(*)::int as count, encode(sha256(convert_to(
   concat_ws('|',${id}::text,${range.from}::text,${range.to}::text,
     string_agg(id::text||':'||extract(epoch from updated_at)::text,',' order by id)),
   'UTF8')),'hex') as fingerprint from eligible`;
}
export async function previewGoalHistory(db: Db, id: string, range: Range) {
  const result = await db.execute(sql`with eligible as (${candidates(id, range)})
  select * from (${signature(id, range)}) s where exists(select 1 from goals where id=${id}::uuid and deleted_at is null)`);
  return result.rows.length ? goalHistoryPreview.parse(result.rows[0]) : null;
}
export function goalHistoryWrites(
  db: Db,
  id: string,
  range: Range,
  confirmed: NonNullable<GoalPatch["confirmedHistory"]>,
) {
  return {
    // Follow the same record-before-goal lock order as updateRecord. Return one
    // scalar to the HTTP driver, even if there are thousands of expenses.
    lock: db.execute(
      sql`select count(*) from (${candidates(id, range)} order by r.id for update of r) locked`,
    ),
    // Re-check the committed date rule and exact membership *after* acquiring
    // the locks. Any discrepancy aborts the entire batch, including the rule.
    attach: db.execute(sql`with eligible as materialized (${candidates(id, range)}),
    current_selection as (${signature(id, range)}),
    added as (
      insert into record_goals(record_id,goal_id,assignment_source,use_reserved,reserve_income)
      select e.id,g.id,'date_rule',false,true
      from eligible e cross join current_selection s cross join goals g
      where g.id=${id}::uuid and g.deleted_at is null and g.status='active' and g.auto_capture_enabled
        and g.auto_capture_start=${range.from}::date and g.auto_capture_end=${range.to}::date
        and s.count=${confirmed.count} and s.fingerprint=${confirmed.fingerprint}
      returning record_id
    ), stamped as (
      update records set updated_at=greatest(now(),updated_at+interval '1 millisecond')
      where id in(select record_id from added) returning id
    ) select 1 / case when (select count(*) from stamped)=${confirmed.count} and ${confirmed.count}::int>0 then 1 else 0 end as history_valid`),
  };
}

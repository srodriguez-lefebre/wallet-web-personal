import { randomUUID } from "node:crypto";

import { eq, sql } from "drizzle-orm";

import { conflictError, validationError } from "../../api/errors.js";
import { mapGoalReservationMovement, toNumeric } from "../mappers.js";
import { goalReservationMovements } from "../schema.js";
import {
  goalReservationBalancesQuery,
  goalReservationLockQueries,
  mapGoalReservationBalance,
  reservationBalanceSql,
} from "./ledger.js";

import type { Db, NewGoalReservation } from "../input-types.js";

export async function createGoalReservation(db: Db, input: NewGoalReservation) {
  if (!Number.isFinite(input.amount) || input.amount <= 0)
    throw validationError("Reservation amount must be positive");
  const movementId = randomUUID();
  const key = "manual:" + (input.idempotencyKey ?? movementId);
  const results = await db.batch([
    ...goalReservationLockQueries(db, [input.goalId]),
    db.execute(sql`insert into goal_reservation_movements (id,goal_id,account_id,amount,currency,type,created_at,note,idempotency_key)
      select ${movementId}::uuid, ${input.goalId}::uuid, ${input.accountId}::uuid, ${toNumeric(input.amount)}::numeric,
        ${input.currency}, 'reserve', ${new Date(input.createdAt).toISOString()}::timestamptz, ${input.note ?? null},${key}
      where exists (select 1 from goals where id = ${input.goalId}::uuid and deleted_at is null and status = 'active')
        and exists (select 1 from accounts where id = ${input.accountId}::uuid and currency = ${input.currency} and deleted_at is null)
      ON CONFLICT(idempotency_key) DO NOTHING`),
    db
      .select()
      .from(goalReservationMovements)
      .where(eq(goalReservationMovements.idempotencyKey, key)),
    db.execute(sql`SELECT 1 FROM goal_reservation_movements original JOIN goal_reservation_movements reversal
      ON reversal.idempotency_key='clear:'||original.id::text OR reversal.reverses_movement_id=original.id
      WHERE original.idempotency_key=${key} LIMIT 1`),
  ] as unknown as Parameters<Db["batch"]>[0]);
  const row = (results[2] as Array<typeof goalReservationMovements.$inferSelect>)[0];
  if (!row) throw validationError("Reservations require an active goal and the account currency");
  if ((results[3] as { rows: unknown[] }).rows.length)
    throw conflictError("This reservation was already released.");
  const value = mapGoalReservationMovement(row);
  if (
    value.type !== "reserve" ||
    value.goalId !== input.goalId ||
    value.accountId !== input.accountId ||
    value.currency !== input.currency ||
    value.amount !== input.amount ||
    value.createdAt !== new Date(input.createdAt).toISOString() ||
    value.note !== input.note
  )
    throw conflictError("This reservation key belongs to a different request.");
  return value;
}

export async function listGoalReservations(db: Db) {
  return (await goalReservationBalancesQuery(db)).map(mapGoalReservationBalance);
}

export async function deleteGoalReservation(db: Db, id: string) {
  const [movement] = await db
    .select()
    .from(goalReservationMovements)
    .where(eq(goalReservationMovements.id, id))
    .limit(1);
  if (!movement) return false;
  const balance = reservationBalanceSql(movement.goalId, movement.accountId, movement.currency);
  const results = await db.batch([
    ...goalReservationLockQueries(db, [movement.goalId]),
    db.execute(sql`insert into goal_reservation_movements (goal_id,account_id,type,amount,currency,note,idempotency_key)
      select ${movement.goalId}::uuid, ${movement.accountId}::uuid, 'release', ${balance}, ${movement.currency}, 'Full release',${"clear:" + id}
      where ${balance} > 0 on conflict(idempotency_key) do nothing returning id`),
  ] as unknown as Parameters<Db["batch"]>[0]);
  return Boolean(
    (
      results[1] as {
        rows: unknown[];
      }
    ).rows.length,
  );
}

export async function releaseGoalReservation(
  db: Db,
  input: {
    goalId: string;
    accountId: string;
    amount: number;
    note?: string;
    idempotencyKey?: string;
  },
) {
  if (!Number.isFinite(input.amount) || input.amount <= 0)
    throw validationError("Release amount must be positive");
  const movementId = randomUUID();
  const key = "manual:" + (input.idempotencyKey ?? movementId);
  const results = await db.batch([
    ...goalReservationLockQueries(db, [input.goalId]),
    db.execute(sql`insert into goal_reservation_movements (id,goal_id,account_id,type,amount,currency,note,idempotency_key)
      select ${movementId}::uuid, ${input.goalId}::uuid, ${input.accountId}::uuid, 'release', ${toNumeric(input.amount)}::numeric, currency, ${input.note ?? "Partial release"},${key}
      from goal_reservation_movements where goal_id = ${input.goalId}::uuid and account_id = ${input.accountId}::uuid group by currency
      having sum(case when type in ('reserve','restore') then amount else -amount end) >= ${toNumeric(input.amount)}::numeric ON CONFLICT(idempotency_key) DO NOTHING`),
    db
      .select()
      .from(goalReservationMovements)
      .where(eq(goalReservationMovements.idempotencyKey, key)),
  ] as unknown as Parameters<Db["batch"]>[0]);
  const row = (results[2] as Array<typeof goalReservationMovements.$inferSelect>)[0];
  if (!row) throw validationError("Release exceeds the reserved balance");
  const value = mapGoalReservationMovement(row);
  if (
    value.type !== "release" ||
    value.goalId !== input.goalId ||
    value.accountId !== input.accountId ||
    value.amount !== input.amount ||
    value.note !== (input.note ?? "Partial release")
  )
    throw conflictError("This reservation key belongs to a different request.");
  return value;
}

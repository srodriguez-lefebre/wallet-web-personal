import { randomBytes, randomUUID, createCipheriv, createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";

import { test, expect } from "vitest";

import { createPostgresTestDatabase } from "../../scripts/sandbox/postgres-test.js";
import { backupPartSize } from "../../shared/backup-contract.js";
import { createDb } from "./client.js";
import { getBackupPart, stageTransferPart, commitTransfer } from "./backup-transfer.js";

test("a large snapshot rejects mixed parts, incomplete or foreign uploads and preserves a small retry receipt", async () => {
  const fixture = await createPostgresTestDatabase();
  const db = createDb();
  const { pool } = fixture;
  try {
    const id = randomUUID(),
      category = randomUUID();
    await pool.query(
      "INSERT INTO accounts(id,name,type,currency,initial_balance,color,icon) VALUES ($1,'Synthetic','bank','UYU',0,'blue','bank')",
      [id],
    );
    await pool.query(
      "INSERT INTO categories(id,name,color,icon) VALUES ($1,'Synthetic','blue','bank')",
      [category],
    );
    const noise = randomBytes(5_500_000).toString("base64");
    await pool.query(
      `INSERT INTO records(type,amount,currency,payment_type,payment_status,exchange_rate_to_primary,account_id,category_id,occurred_at,note)
 SELECT 'expense',2,'UYU','debit','cleared',1,$1,$2,'2026-01-01',n FROM unnest($3::text[]) AS n`,
      [id, category, noise.match(/.{1,7000}/g)],
    );
    const first = await getBackupPart(db, { part: 0, scope: "backup" });
    expect(first.bytes).toBeGreaterThan(7_300_000);
    expect(first.total).toBeGreaterThan(1);
    const zip = [Buffer.from(first.payload, "base64")];
    for (let part = 1; part < first.total; part++) {
      const row = await getBackupPart(db, { part, checksum: first.checksum, scope: "backup" });
      expect(row.payload.length).toBeLessThan(1_400_000);
      zip.push(Buffer.from(row.payload, "base64"));
    }
    const compressed = Buffer.concat(zip);
    const raw = gunzipSync(compressed);
    expect(createHash("sha256").update(raw).digest("hex")).toBe(first.checksum);
    await pool.query("UPDATE accounts SET name='After export'");
    await expect(
      getBackupPart(db, { part: 1, checksum: first.checksum, scope: "backup" }),
    ).rejects.toThrow(/changed/);
    const transferId = randomUUID(),
      iv = randomBytes(12),
      key = randomBytes(32);
    const cipher = createCipheriv("aes-256-gcm", key, iv);
    cipher.setAAD(Buffer.from(transferId));
    const encrypted = Buffer.concat([
      iv,
      cipher.update(compressed),
      cipher.final(),
      cipher.getAuthTag(),
    ]);
    const meta = {
      transferId,
      total: Math.ceil(encrypted.length / backupPartSize),
      checksum: first.checksum,
    };
    const request = { ...meta, key: key.toString("base64") };
    const stage = (part: number) =>
      stageTransferPart(db, "local-session", {
        ...meta,
        part,
        payload: encrypted
          .subarray(part * backupPartSize, (part + 1) * backupPartSize)
          .toString("base64"),
      });
    await stage(0);
    await stage(0);
    await expect(commitTransfer(db, "local-session", request)).rejects.toThrow(/Incomplete/);
    await expect(
      stageTransferPart(db, "local-session", { ...meta, part: 0, payload: "dGVzdA==" }),
    ).rejects.toThrow(/Conflicting/);
    for (let i = 1; i < meta.total; i++) await stage(i);
    await expect(commitTransfer(db, "other", request)).rejects.toThrow(/Incomplete/);
    await expect(
      commitTransfer(db, "local-session", { ...request, key: randomBytes(32).toString("base64") }),
    ).rejects.toThrow(/verify/);
    expect((await pool.query("SELECT name FROM accounts")).rows[0].name).toBe("After export");
    const receipt = await commitTransfer(db, "local-session", request);
    expect(receipt).toMatchObject({
      records: Math.ceil(noise.length / 7000),
      bytes: first.bytes,
      accounts: 1,
      checksum: first.checksum,
    });
    expect((await pool.query("SELECT name FROM accounts")).rows[0].name).toBe("Synthetic");
    expect(
      (await pool.query("SELECT sum(length(note))::int AS bytes FROM records")).rows[0].bytes,
    ).toBe(noise.length);
    expect(
      (await pool.query("SELECT sum(length(payload))::int AS bytes FROM wallet_transfer_parts"))
        .rows[0].bytes,
    ).toBeLessThan(512);
    await pool.query("UPDATE accounts SET name='After restore'");
    expect(await commitTransfer(db, "local-session", request)).toEqual(receipt);
    expect((await pool.query("SELECT name FROM accounts")).rows[0].name).toBe("After restore");
  } finally {
    await fixture.close();
  }
}, 120000);

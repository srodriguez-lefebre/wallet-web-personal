-- Two purchase agreements may close together and have different due dates.
-- Keep all existing statements and their IDs, then swap the unique index in one transaction.
ALTER TABLE credit_card_records ADD COLUMN cycle_rule jsonb;
--> statement-breakpoint
CREATE UNIQUE INDEX credit_card_statement_terms ON credit_card_statements(credit_card_id,cycle_start,cycle_end,due_at);
--> statement-breakpoint
DROP INDEX credit_card_statements_card_cycle_idx;
--> statement-breakpoint
ALTER INDEX credit_card_statement_terms RENAME TO credit_card_statements_card_cycle_idx;
--> statement-breakpoint
CREATE TABLE "wallet_transfer_parts" (
	"transfer_id" uuid NOT NULL,
	"owner" text NOT NULL,
	"part" integer NOT NULL,
	"total" integer NOT NULL,
	"checksum" text NOT NULL,
	"payload" text NOT NULL,
	"expires_at" timestamp with time zone NOT NULL
);
--> statement-breakpoint
ALTER TABLE "credit_cards" ADD COLUMN "billing_time_zone" text DEFAULT 'UTC' NOT NULL;--> statement-breakpoint
ALTER TABLE "debts" ADD COLUMN "adjustments" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "records" ADD COLUMN "legacy_debt_id" uuid;--> statement-breakpoint
ALTER TABLE "settings" ADD COLUMN "local_classification_only" boolean DEFAULT false NOT NULL;--> statement-breakpoint
CREATE UNIQUE INDEX "wallet_transfer_parts_key" ON "wallet_transfer_parts" USING btree ("owner","transfer_id","part");--> statement-breakpoint
CREATE INDEX "wallet_transfer_expiry_idx" ON "wallet_transfer_parts" USING btree ("expires_at");--> statement-breakpoint
ALTER TABLE "records" ADD CONSTRAINT "records_debt_id_debts_id_fk" FOREIGN KEY ("debt_id") REFERENCES "public"."debts"("id") ON DELETE no action ON UPDATE no action NOT VALID;
--> statement-breakpoint
ALTER TABLE credit_cards ADD CONSTRAINT card_billing_time_zone_check
 CHECK (billing_time_zone IN ('UTC', 'America/Montevideo'));
--> statement-breakpoint
ALTER TABLE records ADD CONSTRAINT legacy_debt_exclusive CHECK (legacy_debt_id IS NULL OR debt_id IS NULL);
--> statement-breakpoint
ALTER TABLE wallet_transfer_parts ADD CONSTRAINT transfer_parts_bounds CHECK
 (part >= 0 AND part < total AND total BETWEEN 1 AND 64 AND octet_length(payload) BETWEEN 1 AND 1400000);
--> statement-breakpoint
-- New references must resolve, including those written by concurrent clients.
-- The NOT VALID FK deliberately leaves every pre-existing orphan unchanged.
CREATE FUNCTION wallet_debt_identity_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF (NEW.currency, NEW.direction) IS DISTINCT FROM (OLD.currency, OLD.direction)
     AND EXISTS (SELECT 1 FROM records WHERE debt_id=OLD.id) THEN
    RAISE EXCEPTION 'Cannot change a settled debt identity'
      USING ERRCODE='23514', CONSTRAINT='debt_payment_identity';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER wallet_protect_debt_identity BEFORE UPDATE OF currency, direction ON debts
  FOR EACH ROW EXECUTE FUNCTION wallet_debt_identity_guard();
--> statement-breakpoint
-- Descriptive edits are safe even on historic, partially reconciled data.
CREATE FUNCTION wallet_paid_purchase_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
  IF OLD.kind='purchase' AND OLD.deleted_at IS NULL AND
    (NEW.credit_card_id,NEW.occurred_at,NEW.kind,NEW.amount,NEW.currency,NEW.amount_in_limit_currency,
     NEW.exchange_rate_to_limit_currency,NEW.account_id,NEW.account_amount,NEW.account_impact_at_creation,
     NEW.deleted_at,NEW.statement_id,NEW.wallet_record_id,NEW.installment)
    IS DISTINCT FROM
    (OLD.credit_card_id,OLD.occurred_at,OLD.kind,OLD.amount,OLD.currency,OLD.amount_in_limit_currency,
     OLD.exchange_rate_to_limit_currency,OLD.account_id,OLD.account_amount,OLD.account_impact_at_creation,
     OLD.deleted_at,OLD.statement_id,OLD.wallet_record_id,OLD.installment)
    AND EXISTS (SELECT 1 FROM credit_card_payments pay
        WHERE pay.deleted_at IS NULL AND ((pay.statement_id=OLD.statement_id AND NOT EXISTS (
          SELECT 1 FROM credit_card_payment_allocations assigned WHERE assigned.payment_id=pay.id)) OR
          EXISTS(SELECT 1 FROM credit_card_payment_allocations a
          WHERE a.payment_id=pay.id AND a.credit_card_record_id=OLD.id))) THEN
    RAISE EXCEPTION 'Payments must be reconciled before editing a purchase'
        USING ERRCODE='23514', CONSTRAINT='paid_purchase_locked';
  END IF;
  RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER wallet_protect_paid_purchase BEFORE UPDATE ON credit_card_records
 FOR EACH ROW EXECUTE FUNCTION wallet_paid_purchase_guard();
--> statement-breakpoint
-- Serialize with the existing currency locks. Imported history in a validated
-- full restore may contain old splits with a different accounting convention.
CREATE FUNCTION wallet_record_amount_guard() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF current_setting('wallet.restoring',true) = 'on' OR NEW.deleted_at IS NOT NULL OR NEW.payment_status='cancelled' THEN RETURN NEW; END IF;
 IF TG_OP='UPDATE' AND
    (OLD.amount,OLD.currency,OLD.account_id,OLD.account_amount,OLD.destination_account_id,OLD.destination_amount)
    IS NOT DISTINCT FROM
    (NEW.amount,NEW.currency,NEW.account_id,NEW.account_amount,NEW.destination_account_id,NEW.destination_amount)
    AND OLD.payment_status<>'cancelled' THEN RETURN NEW; END IF;
 IF (NEW.account_amount IS NOT NULL AND NEW.account_amount <> NEW.amount
     AND EXISTS(SELECT 1 FROM accounts a WHERE a.id=NEW.account_id AND a.currency=NEW.currency))
 OR (NEW.destination_amount IS NOT NULL AND NEW.destination_amount <> NEW.amount
     AND EXISTS(SELECT 1 FROM accounts a WHERE a.id=NEW.destination_account_id AND a.currency=NEW.currency)) THEN
   RAISE EXCEPTION 'Amount mismatch' USING ERRCODE='23514', CONSTRAINT='same_currency_amount';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER wallet_validate_record_amount BEFORE INSERT OR UPDATE ON records
 FOR EACH ROW EXECUTE FUNCTION wallet_record_amount_guard();
--> statement-breakpoint
-- Existing statements were closed on UTC terms. Future rows persist the issuer rule
-- independently from the currently editable card settings.
ALTER TABLE credit_card_statements ADD COLUMN billing_time_zone text DEFAULT 'UTC' NOT NULL;
--> statement-breakpoint
ALTER TABLE credit_card_statements ADD CONSTRAINT statement_billing_time_zone_check
 CHECK (billing_time_zone IN ('UTC','America/Montevideo'));
--> statement-breakpoint
-- Purchases still follow the viewer's calendar. A projected installment belongs
-- to the issuer's closing day regardless of the viewer's time zone.
CREATE OR REPLACE VIEW spending_records AS
 SELECT r.*,NULL::date AS statement_day FROM records r WHERE NOT EXISTS (
 SELECT 1 FROM credit_card_records p WHERE p.wallet_record_id=r.id AND p.deleted_at IS NULL AND p.installment IS NOT NULL)
 UNION ALL
 SELECT projected.*,((part.installment->>'close')::timestamptz AT TIME ZONE coalesce(part.installment->>'billingTimeZone','UTC'))::date AS statement_day
 FROM credit_card_records part JOIN credit_card_records root ON root.id=(part.installment->>'root')::uuid
 JOIN records r ON r.id=root.wallet_record_id
 CROSS JOIN LATERAL jsonb_populate_record(r,jsonb_build_object('amount',part.amount,'account_amount',part.account_amount,'occurred_at',part.installment->>'close')) projected
 WHERE part.deleted_at IS NULL AND root.deleted_at IS NULL AND part.installment IS NOT NULL;

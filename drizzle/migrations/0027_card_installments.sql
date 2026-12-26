ALTER TABLE credit_card_records ADD COLUMN installment jsonb;
--> statement-breakpoint
CREATE UNIQUE INDEX card_installment_number ON credit_card_records ((installment->>'root'), (installment->>'number'))
 WHERE installment IS NOT NULL AND deleted_at IS NULL;
--> statement-breakpoint
-- Statement refresh may attach a cycle, but ordinary edits cannot change a scheduled charge.
CREATE FUNCTION protect_card_installment() RETURNS trigger LANGUAGE plpgsql AS $$
BEGIN
 IF OLD.installment IS NOT NULL AND OLD.deleted_at IS NULL
    AND current_setting('wallet.scheduling',true) IS DISTINCT FROM 'on'
    AND (to_jsonb(NEW) - ARRAY['statement_id','updated_at','category_id','counterparty_name','note'])
     IS DISTINCT FROM (to_jsonb(OLD) - ARRAY['statement_id','updated_at','category_id','counterparty_name','note'])
 THEN RAISE EXCEPTION 'Scheduled purchase' USING ERRCODE='23514', CONSTRAINT='card_installment_locked';
 END IF;
 RETURN NEW;
END $$;
--> statement-breakpoint
CREATE TRIGGER protect_card_installment BEFORE UPDATE ON credit_card_records
 FOR EACH ROW EXECUTE FUNCTION protect_card_installment();
--> statement-breakpoint
-- Reporting projection only. The wallet record retains its purchase date and full amount.
CREATE VIEW spending_records AS
 SELECT r.* FROM records r WHERE NOT EXISTS (
 SELECT 1 FROM credit_card_records p WHERE p.wallet_record_id=r.id AND p.deleted_at IS NULL AND p.installment IS NOT NULL)
 UNION ALL
 SELECT projected.*
 FROM credit_card_records part JOIN credit_card_records root ON root.id=(part.installment->>'root')::uuid
 JOIN records r ON r.id=root.wallet_record_id
 CROSS JOIN LATERAL jsonb_populate_record(r,jsonb_build_object('amount',part.amount,'account_amount',part.account_amount,'occurred_at',part.installment->>'close')) projected
 WHERE part.deleted_at IS NULL AND root.deleted_at IS NULL AND part.installment IS NOT NULL;

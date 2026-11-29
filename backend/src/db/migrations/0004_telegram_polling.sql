ALTER TABLE "stores" ADD COLUMN "telegram_bot_username" text;--> statement-breakpoint
ALTER TABLE "stores" ADD COLUMN "telegram_update_offset" bigint DEFAULT 0 NOT NULL;
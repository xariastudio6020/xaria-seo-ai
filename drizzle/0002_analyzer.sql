ALTER TABLE "crawls" ADD COLUMN "max_pages" integer DEFAULT 50 NOT NULL;--> statement-breakpoint
ALTER TABLE "crawls" ADD COLUMN "requested_by" text;--> statement-breakpoint
ALTER TABLE "crawls" ADD COLUMN "summary" jsonb;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "category" text DEFAULT 'technical' NOT NULL;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "data" jsonb;--> statement-breakpoint
ALTER TABLE "issues" ADD COLUMN "first_seen_at" timestamp with time zone DEFAULT now() NOT NULL;--> statement-breakpoint
ALTER TABLE "tasks" ADD COLUMN "data" jsonb;--> statement-breakpoint
ALTER TABLE "crawls" ADD CONSTRAINT "crawls_requested_by_user_id_fk" FOREIGN KEY ("requested_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;
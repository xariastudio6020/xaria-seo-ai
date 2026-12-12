ALTER TABLE "contents" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "tone" text;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "faq" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "internal_links" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "related_keywords" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "warnings" jsonb DEFAULT '[]'::jsonb NOT NULL;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "word_count" integer;--> statement-breakpoint
ALTER TABLE "contents" ADD COLUMN "review_notes" text;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "cpc" real;--> statement-breakpoint
ALTER TABLE "keywords" ADD COLUMN "competition" real;
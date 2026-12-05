CREATE TYPE "public"."group_category" AS ENUM('MENTAL_SUPPORT', 'MINDFULNESS', 'MUSIC', 'ART_CREATIVE', 'STUDY_CAREER', 'TECHNOLOGY', 'SPORTS_HEALTH', 'GAMING', 'BOOKS_WRITING', 'LIFESTYLE', 'VOLUNTEER', 'ENTERTAINMENT', 'OTHER');--> statement-breakpoint
CREATE TABLE "processed_events" (
	"event_id" varchar(255) PRIMARY KEY NOT NULL,
	"done" boolean DEFAULT false NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "profiles" ALTER COLUMN "privacy_settings" SET DEFAULT '{"profileVisibility": "PUBLIC", "messagePrivacy": "EVERYONE", "friendListVisibility": "PUBLIC", "allowProactiveIntervention": false}'::jsonb;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "category" "group_category" DEFAULT 'OTHER' NOT NULL;--> statement-breakpoint
ALTER TABLE "groups" ADD COLUMN "tags" jsonb DEFAULT '[]'::jsonb NOT NULL;
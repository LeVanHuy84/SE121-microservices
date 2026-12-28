import { MigrationInterface, QueryRunner } from "typeorm";

const TABLES = [
  "comment_stats",
  "comments",
  "content_moderations",
  "edit_histories",
  "media",
  "moderation_appeals",
  "outbox_event",
  "post_group_infos",
  "post_stats",
  "posts",
  "processed_events",
  "reactions",
  "reports",
  "share_stats",
  "shares",
];

export class InitializeContentFeedSchema1764333999999 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    const existingTables = await queryRunner.getTables(
      TABLES.map((table) => `public.${table}`),
    );

    // Adopt an existing deployment without recreating its tables.
    if (existingTables.length === TABLES.length) {
      return;
    }
    if (existingTables.length > 0) {
      throw new Error(
        "Content-feed schema is partially initialized. Restore or complete the existing schema before migrating.",
      );
    }

    // Keep the original media layout for the subsequent ExtendMediaLedger migration.
    await queryRunner.query(`
      CREATE TABLE "public"."processed_events" (
        "eventId" character varying NOT NULL,
        "done" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_6df2a6135cc301de873d3b3948c" PRIMARY KEY ("eventId")
      );

      CREATE TABLE "public"."edit_histories" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "old_content" text NOT NULL,
        "edit_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "post_id" uuid,
        CONSTRAINT "PK_dd05a6230d59a7578f2531975be" PRIMARY KEY ("id")
      );

      CREATE TABLE "public"."post_stats" (
        "post_id" uuid NOT NULL,
        "reactions" integer NOT NULL DEFAULT '0',
        "likes" integer NOT NULL DEFAULT '0',
        "loves" integer NOT NULL DEFAULT '0',
        "hahas" integer NOT NULL DEFAULT '0',
        "wows" integer NOT NULL DEFAULT '0',
        "sads" integer NOT NULL DEFAULT '0',
        "angrys" integer NOT NULL DEFAULT '0',
        "comments" integer NOT NULL DEFAULT '0',
        "shares" integer NOT NULL DEFAULT '0',
        "reports" integer NOT NULL DEFAULT '0',
        CONSTRAINT "PK_6dd8d5db057d11f40b327625d66" PRIMARY KEY ("post_id")
      );

      CREATE TYPE "public"."post_group_infos_status_enum" AS ENUM('PENDING', 'REJECTED', 'PUBLISHED');

      CREATE TABLE "public"."post_group_infos" (
        "post_id" uuid NOT NULL,
        "status" "public"."post_group_infos_status_enum" NOT NULL DEFAULT 'PENDING',
        "is_private_group" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_691d858c50507aa33ddd3a19101" PRIMARY KEY ("post_id")
      );

      CREATE TYPE "public"."posts_feeling_enum" AS ENUM('JOY', 'SADNESS', 'ANGER', 'FEAR', 'DISGUST', 'SURPRISE', 'NEUTRAL');

      CREATE TYPE "public"."posts_audience_enum" AS ENUM('PUBLIC', 'FRIENDS', 'ONLY_ME');

      CREATE TYPE "public"."posts_mainemotion_enum" AS ENUM('JOY', 'SADNESS', 'ANGER', 'FEAR', 'DISGUST', 'SURPRISE', 'NEUTRAL');

      CREATE TYPE "public"."posts_secondaryemotions_enum" AS ENUM('JOY', 'SADNESS', 'ANGER', 'FEAR', 'DISGUST', 'SURPRISE', 'NEUTRAL');

      CREATE TYPE "public"."posts_moderation_action_enum" AS ENUM('ALLOW', 'ALLOW_WITH_WARNING', 'ALLOW_WITH_SUPPORT', 'HARD_BLOCK');

      CREATE TABLE "public"."posts" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" character varying NOT NULL,
        "group_id" text,
        "feeling" "public"."posts_feeling_enum",
        "content" character varying(10000) NOT NULL,
        "media" jsonb,
        "audience" "public"."posts_audience_enum" NOT NULL DEFAULT 'PUBLIC',
        "main_emotion" "public"."posts_mainemotion_enum",
        "secondary_emotions" "public"."posts_secondaryemotions_enum" array DEFAULT '{}',
        "moderation_action" "public"."posts_moderation_action_enum" NOT NULL DEFAULT 'ALLOW',
        "has_warning" boolean NOT NULL DEFAULT false,
        "needs_mental_support" boolean NOT NULL DEFAULT false,
        "warning_reason" character varying,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_2829ac61eff60fcec60d7274b9e" PRIMARY KEY ("id")
      );

      CREATE INDEX "idx_posts_userid_createdat" ON "public"."posts" ("user_id", "created_at");

      CREATE TABLE "public"."share_stats" (
        "share_id" uuid NOT NULL,
        "reactions" integer NOT NULL DEFAULT '0',
        "likes" integer NOT NULL DEFAULT '0',
        "loves" integer NOT NULL DEFAULT '0',
        "hahas" integer NOT NULL DEFAULT '0',
        "wows" integer NOT NULL DEFAULT '0',
        "sads" integer NOT NULL DEFAULT '0',
        "angrys" integer NOT NULL DEFAULT '0',
        "comments" integer NOT NULL DEFAULT '0',
        "reports" integer NOT NULL DEFAULT '0',
        CONSTRAINT "PK_03f64ccbad3d6ca30ce91318a7a" PRIMARY KEY ("share_id")
      );

      CREATE TYPE "public"."shares_audience_enum" AS ENUM('PUBLIC', 'FRIENDS', 'ONLY_ME');

      CREATE TABLE "public"."shares" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" character varying NOT NULL,
        "audience" "public"."shares_audience_enum" NOT NULL DEFAULT 'PUBLIC',
        "content" character varying(2000) NOT NULL,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "post_id" uuid,
        CONSTRAINT "PK_b88473409066c43c2ccb1894a82" PRIMARY KEY ("id")
      );

      CREATE TYPE "public"."reports_target_type_enum" AS ENUM('POST', 'SHARE', 'COMMENT');

      CREATE TYPE "public"."reports_status_enum" AS ENUM('PENDING', 'RESOLVED', 'REJECTED');

      CREATE TABLE "public"."reports" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "group_id" uuid,
        "reporter_id" character varying NOT NULL,
        "target_type" "public"."reports_target_type_enum" NOT NULL,
        "target_id" uuid NOT NULL,
        "reason" text,
        "status" "public"."reports_status_enum" NOT NULL DEFAULT 'PENDING',
        "resolved_by" character varying,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_d9013193989303580053c0b5ef6" PRIMARY KEY ("id")
      );

      CREATE TYPE "public"."reactions_target_type_enum" AS ENUM('POST', 'SHARE', 'COMMENT');

      CREATE TYPE "public"."reactions_reaction_type_enum" AS ENUM('LIKE', 'LOVE', 'HAHA', 'WOW', 'SAD', 'ANGRY');

      CREATE TABLE "public"."reactions" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" character varying NOT NULL,
        "target_id" uuid NOT NULL,
        "target_type" "public"."reactions_target_type_enum" NOT NULL,
        "reaction_type" "public"."reactions_reaction_type_enum" NOT NULL,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_85bbe9446d3a5d618704488b1eb" UNIQUE ("user_id", "target_type", "target_id"),
        CONSTRAINT "PK_0b213d460d0c473bc2fb6ee27f3" PRIMARY KEY ("id")
      );

      CREATE INDEX "IDX_a0ff835d32e2bf340df685d056" ON "public"."reactions" ("target_id", "target_type");

      CREATE TYPE "public"."outbox_event_destination_enum" AS ENUM('KAFKA', 'RABBITMQ');

      CREATE TABLE "public"."outbox_event" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "destination" "public"."outbox_event_destination_enum" NOT NULL,
        "topic" character varying NOT NULL,
        "eventType" character varying NOT NULL,
        "payload" jsonb NOT NULL,
        "processed" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_cc0c9e40998e45ecfc5e313429d" PRIMARY KEY ("id")
      );

      CREATE TYPE "public"."content_moderations_target_type_enum" AS ENUM('POST', 'SHARE', 'COMMENT');

      CREATE TYPE "public"."content_moderations_action_enum" AS ENUM('ALLOW', 'ALLOW_WITH_WARNING', 'ALLOW_WITH_SUPPORT', 'HARD_BLOCK');

      CREATE TYPE "public"."content_moderations_label_enum" AS ENUM('CLEAN', 'PROFANITY_VENTING', 'HATE_SPEECH', 'EMOTIONAL_CRISIS', 'SELF_HARM', 'ILLEGAL_PORN', 'GRAPHIC_VIOLENCE', 'WEAPON_THREAT');

      CREATE TYPE "public"."content_moderations_max_severity_enum" AS ENUM('NONE', 'LOW', 'MEDIUM', 'HIGH');

      CREATE TYPE "public"."content_moderations_final_decision_enum" AS ENUM('VIOLATION', 'NO_VIOLATION');

      CREATE TABLE "public"."content_moderations" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" character varying NOT NULL,
        "target_id" uuid NOT NULL,
        "target_type" "public"."content_moderations_target_type_enum" NOT NULL,
        "is_violation" boolean NOT NULL DEFAULT true,
        "action" "public"."content_moderations_action_enum" NOT NULL DEFAULT 'HARD_BLOCK',
        "label" "public"."content_moderations_label_enum",
        "mental_health_support" boolean NOT NULL DEFAULT false,
        "violations" jsonb,
        "max_severity" "public"."content_moderations_max_severity_enum" NOT NULL DEFAULT 'NONE',
        "confidence" double precision,
        "display_message" character varying,
        "final_decision" "public"."content_moderations_final_decision_enum",
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_913a0942b52aac6b7ccf93d9006" PRIMARY KEY ("id")
      );

      CREATE INDEX "IDX_fec4eb03e79e28996e7b7df2b5" ON "public"."content_moderations" ("user_id");

      CREATE INDEX "IDX_2d4c2204a5594c3cdfa5083ed4" ON "public"."content_moderations" ("target_id", "target_type");

      CREATE TYPE "public"."moderation_appeals_status_enum" AS ENUM('PENDING', 'APPROVED', 'REJECTED');

      CREATE TABLE "public"."moderation_appeals" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "moderation_id" uuid NOT NULL,
        "user_id" character varying NOT NULL,
        "reason" text NOT NULL,
        "status" "public"."moderation_appeals_status_enum" NOT NULL DEFAULT 'PENDING',
        "reviewed_by" character varying,
        "review_note" character varying,
        "reviewed_at" TIMESTAMP,
        "created_at" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_a17d92c64cdaa6d75488dde46c6" PRIMARY KEY ("id")
      );

      CREATE TABLE "public"."comment_stats" (
        "comment_id" uuid NOT NULL,
        "reactions" integer NOT NULL DEFAULT '0',
        "likes" integer NOT NULL DEFAULT '0',
        "loves" integer NOT NULL DEFAULT '0',
        "hahas" integer NOT NULL DEFAULT '0',
        "wows" integer NOT NULL DEFAULT '0',
        "sads" integer NOT NULL DEFAULT '0',
        "angrys" integer NOT NULL DEFAULT '0',
        "replies" integer NOT NULL DEFAULT '0',
        "reports" integer NOT NULL DEFAULT '0',
        CONSTRAINT "PK_d97b3466ff7149f70abdd1ac4ab" PRIMARY KEY ("comment_id")
      );

      CREATE TYPE "public"."comments_root_target_type_enum" AS ENUM('POST', 'SHARE');

      CREATE TYPE "public"."comments_mainemotion_enum" AS ENUM('JOY', 'SADNESS', 'ANGER', 'FEAR', 'DISGUST', 'SURPRISE', 'NEUTRAL');

      CREATE TYPE "public"."comments_secondaryemotions_enum" AS ENUM('JOY', 'SADNESS', 'ANGER', 'FEAR', 'DISGUST', 'SURPRISE', 'NEUTRAL');

      CREATE TABLE "public"."comments" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "user_id" character varying NOT NULL,
        "root_target_type" "public"."comments_root_target_type_enum" NOT NULL,
        "root_target_id" uuid,
        "parent_id" uuid,
        "content" character varying(1000) NOT NULL,
        "media" jsonb,
        "main_emotion" "public"."comments_mainemotion_enum",
        "secondary_emotions" "public"."comments_secondaryemotions_enum" array DEFAULT '{}',
        "main_emotion_score" double precision,
        "is_deleted" boolean NOT NULL DEFAULT false,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "PK_8bf68bc960f2b69e818bdb90dcb" PRIMARY KEY ("id")
      );

      CREATE INDEX "idx_comment_user" ON "public"."comments" ("parent_id");

      CREATE INDEX "idx_comment_target" ON "public"."comments" ("root_target_type", "root_target_id");

      CREATE TYPE "public"."media_type_enum" AS ENUM('image', 'video', 'audio', 'file');

      CREATE TYPE "public"."media_status_enum" AS ENUM('UPLOADED', 'READY', 'FAILED');

      CREATE TABLE "public"."media" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "publicId" character varying NOT NULL,
        "url" character varying,
        "type" "public"."media_type_enum" NOT NULL,
        "fileName" character varying,
        "mimeType" character varying,
        "contentId" character varying,
        "status" "public"."media_status_enum" NOT NULL DEFAULT 'UPLOADED',
        "format" character varying,
        "size" integer,
        "duration" integer,
        "thumbnailUrl" character varying,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        "updatedAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_f4e0fcac36e050de337b670d8bd" PRIMARY KEY ("id")
      );

      CREATE UNIQUE INDEX "IDX_d1c934b93ad5ea81456fc1f304" ON "public"."media" ("publicId");

      ALTER TABLE "public"."edit_histories" ADD CONSTRAINT "FK_efabf208b9ed3d36b388d511b1b" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

      ALTER TABLE "public"."post_stats" ADD CONSTRAINT "FK_6dd8d5db057d11f40b327625d66" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

      ALTER TABLE "public"."post_group_infos" ADD CONSTRAINT "FK_691d858c50507aa33ddd3a19101" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

      ALTER TABLE "public"."share_stats" ADD CONSTRAINT "FK_03f64ccbad3d6ca30ce91318a7a" FOREIGN KEY ("share_id") REFERENCES "public"."shares"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

      ALTER TABLE "public"."shares" ADD CONSTRAINT "FK_876fddcf3965fbcd1dd78a4b283" FOREIGN KEY ("post_id") REFERENCES "public"."posts"("id") ON DELETE SET NULL ON UPDATE NO ACTION;

      ALTER TABLE "public"."moderation_appeals" ADD CONSTRAINT "FK_e3642993abfb55b00f48c98e01d" FOREIGN KEY ("moderation_id") REFERENCES "public"."content_moderations"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

      ALTER TABLE "public"."comment_stats" ADD CONSTRAINT "FK_d97b3466ff7149f70abdd1ac4ab" FOREIGN KEY ("comment_id") REFERENCES "public"."comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

      ALTER TABLE "public"."comments" ADD CONSTRAINT "FK_d6f93329801a93536da4241e386" FOREIGN KEY ("parent_id") REFERENCES "public"."comments"("id") ON DELETE CASCADE ON UPDATE NO ACTION;

    `);
  }

  public async down(): Promise<void> {
    throw new Error(
      "The content-feed baseline cannot be reverted automatically.",
    );
  }
}

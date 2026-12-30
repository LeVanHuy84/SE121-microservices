import { MigrationInterface, QueryRunner } from 'typeorm';

export class InitializeSearchRecommendationSchema1766119999999 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    // Fill missing tables on both fresh and previously provisioned databases.
    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "public"."processed_events" (
        "eventId" character varying NOT NULL,
        "done" boolean NOT NULL DEFAULT false,
        CONSTRAINT "PK_6df2a6135cc301de873d3b3948c" PRIMARY KEY ("eventId")
      );

      CREATE TABLE IF NOT EXISTS "public"."recommendation_pending_requests" (
        "requester_id" character varying(255) NOT NULL,
        "receiver_id" character varying(255) NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_e2cc66ba9a709fcbe5668026ab0" PRIMARY KEY ("requester_id", "receiver_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_pending_requests_receiver_id" ON "public"."recommendation_pending_requests" ("receiver_id");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_graph_event_journal" (
        "id" SERIAL NOT NULL,
        "event_type" character varying(255) NOT NULL,
        "user_id" character varying(255) NOT NULL,
        "target_user_id" character varying(255) NOT NULL,
        "occurred_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "source" character varying(128) NOT NULL,
        "payload_json" jsonb NOT NULL,
        "ingested_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_83198be392749876cb440c8b517" PRIMARY KEY ("id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_graph_event_journal_event_type" ON "public"."recommendation_graph_event_journal" ("event_type", "id");

      CREATE INDEX IF NOT EXISTS "idx_recommendation_graph_event_journal_user_target" ON "public"."recommendation_graph_event_journal" ("user_id", "target_user_id", "id");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_pair_features" (
        "viewer_id" character varying(255) NOT NULL,
        "candidate_id" character varying(255) NOT NULL,
        "has_friendship" boolean NOT NULL DEFAULT false,
        "has_pending_request" boolean NOT NULL DEFAULT false,
        "is_blocked_either_way" boolean NOT NULL DEFAULT false,
        "has_active_dismissal" boolean NOT NULL DEFAULT false,
        "mutual_friend_count" integer NOT NULL DEFAULT '0',
        "common_group_count" integer NOT NULL DEFAULT '0',
        "last_event_type" character varying(255),
        "last_event_at" TIMESTAMP WITH TIME ZONE,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_20e542f0a8f6a9666baa74e6bf7" PRIMARY KEY ("viewer_id", "candidate_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_pair_features_last_event_at" ON "public"."recommendation_pair_features" ("last_event_at");

      CREATE INDEX IF NOT EXISTS "idx_recommendation_pair_features_candidate_id" ON "public"."recommendation_pair_features" ("candidate_id");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_emotion_profiles" (
        "user_id" character varying(255) NOT NULL,
        "risk_score" double precision NOT NULL DEFAULT '0',
        "recent_negativity_score" double precision NOT NULL DEFAULT '0',
        "dominant_emotion" character varying(64),
        "emotion_scores_json" jsonb NOT NULL,
        "source_event_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_aeefb3ca88ed3bccbd307ea6d05" PRIMARY KEY ("user_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_emotion_profiles_source_event_at" ON "public"."recommendation_emotion_profiles" ("source_event_at");

      CREATE INDEX IF NOT EXISTS "idx_recommendation_emotion_profiles_updated_at" ON "public"."recommendation_emotion_profiles" ("updated_at");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_friendships" (
        "user_id" character varying(255) NOT NULL,
        "friend_id" character varying(255) NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_8a8119f26dc06d0d84d6e5b4197" PRIMARY KEY ("user_id", "friend_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_friendships_friend_id" ON "public"."recommendation_friendships" ("friend_id");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_global_fallback_candidates" (
        "segment_key" character varying(128) NOT NULL,
        "candidate_id" character varying(255) NOT NULL,
        "fallback_score" double precision NOT NULL,
        "rank" integer NOT NULL,
        "locale" character varying(32),
        "language" character varying(32),
        "score_version" character varying(255) NOT NULL,
        "generated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_bc5536a273e438a746821cab857" PRIMARY KEY ("segment_key", "candidate_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_global_fallback_rank" ON "public"."recommendation_global_fallback_candidates" ("rank");

      CREATE INDEX IF NOT EXISTS "idx_recommendation_global_fallback_locale_language_rank" ON "public"."recommendation_global_fallback_candidates" ("locale", "language", "rank");

      CREATE INDEX IF NOT EXISTS "idx_recommendation_global_fallback_segment_rank" ON "public"."recommendation_global_fallback_candidates" ("segment_key", "rank");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_blocks" (
        "blocker_id" character varying(255) NOT NULL,
        "blocked_id" character varying(255) NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_9007b949f49d9fb5ec595faa745" PRIMARY KEY ("blocker_id", "blocked_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_blocks_blocked_id" ON "public"."recommendation_blocks" ("blocked_id");

      CREATE TABLE IF NOT EXISTS "public"."recommendation_dismissals" (
        "user_id" character varying(255) NOT NULL,
        "candidate_id" character varying(255) NOT NULL,
        "expires_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_c56ef4b1aa1cd857864a4f0e5fc" PRIMARY KEY ("user_id", "candidate_id")
      );

      CREATE INDEX IF NOT EXISTS "idx_recommendation_dismissals_expires_at" ON "public"."recommendation_dismissals" ("expires_at");
      CREATE INDEX IF NOT EXISTS "idx_rec_dismissals_lookup" ON "public"."recommendation_dismissals" ("user_id", "candidate_id", "expires_at");

      CREATE TABLE IF NOT EXISTS "public"."profile_embeddings" (
        "user_id" character varying(255) NOT NULL,
        "semantic_profile_text" text,
        "embedding_json" jsonb NOT NULL,
        "query_embedding_json" jsonb,
        "embedding_vector" text,
        "query_embedding_vector" text,
        "dimensions" integer NOT NULL,
        "model_name" character varying(255) NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_646eb25d0e70aa32991c1b27e6d" PRIMARY KEY ("user_id")
      );

      CREATE TABLE IF NOT EXISTS "public"."group_embeddings" (
        "group_id" character varying(255) NOT NULL,
        "name" character varying(255) NOT NULL,
        "category" character varying(64) NOT NULL DEFAULT 'OTHER',
        "tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "privacy" character varying(32) NOT NULL DEFAULT 'PUBLIC',
        "members" integer NOT NULL DEFAULT '1',
        "semantic_group_text" text,
        "embedding_json" jsonb NOT NULL,
        "embedding_vector" text,
        "dimensions" integer NOT NULL,
        "model_name" character varying(255) NOT NULL,
        "updated_at" TIMESTAMP WITH TIME ZONE NOT NULL,
        CONSTRAINT "PK_e945165ff51361af6b662947ca7" PRIMARY KEY ("group_id")
      );

      DO $$ BEGIN
        IF to_regtype('public.music_features_genre_enum') IS NULL THEN
          CREATE TYPE "public"."music_features_genre_enum" AS ENUM('lofi', 'edm', 'pop', 'acoustic', 'rock', 'other');
        END IF;
      END $$;

      CREATE TABLE IF NOT EXISTS "public"."music_features" (
        "id" uuid NOT NULL DEFAULT uuid_generate_v4(),
        "audio" jsonb NOT NULL,
        "coverImage" jsonb NOT NULL,
        "artist" character varying,
        "title" character varying NOT NULL,
        "genre" "public"."music_features_genre_enum",
        "valence" double precision NOT NULL,
        "arousal" double precision NOT NULL,
        "createdAt" TIMESTAMP NOT NULL DEFAULT now(),
        CONSTRAINT "PK_e77058d9f5d9c027ce513341d4d" PRIMARY KEY ("id")
      );

      CREATE INDEX IF NOT EXISTS "idx_music_features_created_at" ON "public"."music_features" ("createdAt");

      CREATE INDEX IF NOT EXISTS "idx_music_features_valence_arousal" ON "public"."music_features" ("valence", "arousal");
    `);
  }

  public async down(): Promise<void> {
    throw new Error(
      'The search/recommendation baseline cannot be reverted automatically.',
    );
  }
}

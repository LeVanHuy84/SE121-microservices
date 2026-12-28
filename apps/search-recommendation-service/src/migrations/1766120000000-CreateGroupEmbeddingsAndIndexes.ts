import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateGroupEmbeddingsAndIndexes1766120000000 implements MigrationInterface {
  name = 'CreateGroupEmbeddingsAndIndexes1766120000000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

    await queryRunner.query(`
      CREATE TABLE IF NOT EXISTS "group_embeddings" (
        "group_id" varchar(255) NOT NULL,
        "name" varchar(255) NOT NULL,
        "category" varchar(64) NOT NULL DEFAULT 'OTHER',
        "tags_json" jsonb NOT NULL DEFAULT '[]'::jsonb,
        "privacy" varchar(32) NOT NULL DEFAULT 'PUBLIC',
        "members" integer NOT NULL DEFAULT 1,
        "semantic_group_text" text,
        "embedding_json" jsonb NOT NULL,
        "embedding_vector" text,
        "dimensions" integer NOT NULL,
        "model_name" varchar(255) NOT NULL,
        "updated_at" timestamptz NOT NULL,
        CONSTRAINT "PK_group_embeddings" PRIMARY KEY ("group_id")
      );
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_group_embeddings_public_members"
        ON "group_embeddings" ("privacy", "members" DESC, "updated_at" DESC);
    `);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF to_regclass('public.music_features') IS NOT NULL THEN
          CREATE INDEX IF NOT EXISTS "idx_music_features_valence_arousal"
            ON "music_features" ("valence", "arousal");
          CREATE INDEX IF NOT EXISTS "idx_music_features_created_at"
            ON "music_features" ("createdAt");
        END IF;

        IF to_regclass('public.recommendation_dismissals') IS NOT NULL THEN
          CREATE INDEX IF NOT EXISTS "idx_rec_dismissals_lookup"
            ON "recommendation_dismissals" ("user_id", "candidate_id", "expires_at");
        END IF;
      END $$;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_rec_dismissals_lookup";`);
    await queryRunner.query(`DROP INDEX IF EXISTS "idx_group_embeddings_public_members";`);
    await queryRunner.query(`DROP TABLE IF EXISTS "group_embeddings";`);
  }
}

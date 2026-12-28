import { MigrationInterface, QueryRunner } from 'typeorm';

export class MigrateEmbeddingColumnsToVectorAndHnsw1766120001000 implements MigrationInterface {
  name = 'MigrateEmbeddingColumnsToVectorAndHnsw1766120001000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`CREATE EXTENSION IF NOT EXISTS vector;`);

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'profile_embeddings'
            AND column_name = 'embedding_vector'
            AND udt_name <> 'vector'
        ) THEN
          ALTER TABLE "public"."profile_embeddings"
            ALTER COLUMN "embedding_vector" TYPE vector(768)
            USING (
              CASE
                WHEN "embedding_vector" IS NOT NULL
                  AND "dimensions" = 768
                  AND TRIM("embedding_vector") LIKE '[%]'
                  AND TRIM("embedding_vector") <> '[]'
                  AND array_length(
                    string_to_array(btrim(REPLACE(TRIM("embedding_vector"), ' ', ''), '[]'), ','),
                    1
                  ) = 768
                THEN REPLACE(TRIM("embedding_vector"), ' ', '')::vector(768)
                ELSE NULL
              END
            );
        END IF;

        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'profile_embeddings'
            AND column_name = 'query_embedding_vector'
            AND udt_name <> 'vector'
        ) THEN
          ALTER TABLE "public"."profile_embeddings"
            ALTER COLUMN "query_embedding_vector" TYPE vector(768)
            USING (
              CASE
                WHEN "query_embedding_vector" IS NOT NULL
                  AND "dimensions" = 768
                  AND TRIM("query_embedding_vector") LIKE '[%]'
                  AND TRIM("query_embedding_vector") <> '[]'
                  AND array_length(
                    string_to_array(btrim(REPLACE(TRIM("query_embedding_vector"), ' ', ''), '[]'), ','),
                    1
                  ) = 768
                THEN REPLACE(TRIM("query_embedding_vector"), ' ', '')::vector(768)
                ELSE NULL
              END
            );
        END IF;

        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'group_embeddings'
            AND column_name = 'embedding_vector'
            AND udt_name <> 'vector'
        ) THEN
          ALTER TABLE "public"."group_embeddings"
            ALTER COLUMN "embedding_vector" TYPE vector(768)
            USING (
              CASE
                WHEN "embedding_vector" IS NOT NULL
                  AND "dimensions" = 768
                  AND TRIM("embedding_vector") LIKE '[%]'
                  AND TRIM("embedding_vector") <> '[]'
                  AND array_length(
                    string_to_array(btrim(REPLACE(TRIM("embedding_vector"), ' ', ''), '[]'), ','),
                    1
                  ) = 768
                THEN REPLACE(TRIM("embedding_vector"), ' ', '')::vector(768)
                ELSE NULL
              END
            );
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_profile_embeddings_embedding_hnsw"
        ON "public"."profile_embeddings"
        USING hnsw ("embedding_vector" vector_cosine_ops)
        WITH (m = 16, ef_construction = 64)
        WHERE "embedding_vector" IS NOT NULL;
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "idx_group_embeddings_embedding_hnsw"
        ON "public"."group_embeddings"
        USING hnsw ("embedding_vector" vector_cosine_ops)
        WITH (m = 16, ef_construction = 64)
        WHERE "privacy" = 'PUBLIC' AND "embedding_vector" IS NOT NULL;
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."idx_group_embeddings_embedding_hnsw";`,
    );
    await queryRunner.query(
      `DROP INDEX IF EXISTS "public"."idx_profile_embeddings_embedding_hnsw";`,
    );

    await queryRunner.query(`
      DO $$
      BEGIN
        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'group_embeddings'
            AND column_name = 'embedding_vector'
            AND udt_name = 'vector'
        ) THEN
          ALTER TABLE "public"."group_embeddings"
            ALTER COLUMN "embedding_vector" TYPE text
            USING "embedding_vector"::text;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'profile_embeddings'
            AND column_name = 'query_embedding_vector'
            AND udt_name = 'vector'
        ) THEN
          ALTER TABLE "public"."profile_embeddings"
            ALTER COLUMN "query_embedding_vector" TYPE text
            USING "query_embedding_vector"::text;
        END IF;

        IF EXISTS (
          SELECT 1
          FROM information_schema.columns
          WHERE table_schema = 'public'
            AND table_name = 'profile_embeddings'
            AND column_name = 'embedding_vector'
            AND udt_name = 'vector'
        ) THEN
          ALTER TABLE "public"."profile_embeddings"
            ALTER COLUMN "embedding_vector" TYPE text
            USING "embedding_vector"::text;
        END IF;
      END $$;
    `);
  }
}

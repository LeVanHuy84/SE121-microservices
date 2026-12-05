import { MigrationInterface, QueryRunner } from "typeorm";

export class ExtendMediaLedger1764334000000 implements MigrationInterface {
  name = "ExtendMediaLedger1764334000000";

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'media_purpose_enum') THEN
          CREATE TYPE "media_purpose_enum" AS ENUM (
            'USER_COVER',
            'GROUP_COVER',
            'POST_MEDIA',
            'COMMENT_MEDIA',
            'CHAT_MEDIA',
            'MUSIC_AUDIO',
            'MUSIC_COVER'
          );
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'media_visibility_enum') THEN
          CREATE TYPE "media_visibility_enum" AS ENUM ('public', 'authenticated');
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      DO $$ BEGIN
        IF NOT EXISTS (SELECT 1 FROM pg_type WHERE typname = 'media_resource_type_enum') THEN
          CREATE TYPE "media_resource_type_enum" AS ENUM ('image', 'video', 'raw');
        END IF;
      END $$;
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ADD COLUMN IF NOT EXISTS "ownerId" character varying,
      ADD COLUMN IF NOT EXISTS "purpose" "media_purpose_enum",
      ADD COLUMN IF NOT EXISTS "visibility" "media_visibility_enum" NOT NULL DEFAULT 'public',
      ADD COLUMN IF NOT EXISTS "resourceType" "media_resource_type_enum" NOT NULL DEFAULT 'image',
      ADD COLUMN IF NOT EXISTS "width" integer,
      ADD COLUMN IF NOT EXISTS "height" integer,
      ADD COLUMN IF NOT EXISTS "expiresAt" TIMESTAMP WITH TIME ZONE
    `);

    await queryRunner.query(`
      CREATE TYPE "media_status_enum_new" AS ENUM (
        'PENDING',
        'UPLOADED',
        'ATTACHED',
        'DELETED',
        'FAILED'
      )
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ALTER COLUMN "status" DROP DEFAULT
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ALTER COLUMN "status" TYPE "media_status_enum_new"
      USING (
        CASE "status"::text
          WHEN 'READY' THEN 'ATTACHED'
          ELSE "status"::text
        END
      )::"media_status_enum_new"
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ALTER COLUMN "status" SET DEFAULT 'PENDING'
    `);

    await queryRunner.query(`
      DROP TYPE IF EXISTS "media_status_enum"
    `);

    await queryRunner.query(`
      ALTER TYPE "media_status_enum_new" RENAME TO "media_status_enum"
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_media_owner_id" ON "media" ("ownerId")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_media_status_expires_at" ON "media" ("status", "expiresAt")
    `);

    await queryRunner.query(`
      CREATE INDEX IF NOT EXISTS "IDX_media_owner_status" ON "media" ("ownerId", "status")
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_media_owner_status"`);
    await queryRunner.query(
      `DROP INDEX IF EXISTS "IDX_media_status_expires_at"`,
    );
    await queryRunner.query(`DROP INDEX IF EXISTS "IDX_media_owner_id"`);

    await queryRunner.query(`
      CREATE TYPE "media_status_enum_old" AS ENUM ('UPLOADED', 'READY', 'FAILED')
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ALTER COLUMN "status" DROP DEFAULT
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ALTER COLUMN "status" TYPE "media_status_enum_old"
      USING (
        CASE "status"::text
          WHEN 'ATTACHED' THEN 'READY'
          WHEN 'PENDING' THEN 'UPLOADED'
          WHEN 'DELETED' THEN 'FAILED'
          ELSE "status"::text
        END
      )::"media_status_enum_old"
    `);

    await queryRunner.query(`
      ALTER TABLE "media"
      ALTER COLUMN "status" SET DEFAULT 'UPLOADED'
    `);

    await queryRunner.query(`DROP TYPE IF EXISTS "media_status_enum"`);
    await queryRunner.query(
      `ALTER TYPE "media_status_enum_old" RENAME TO "media_status_enum"`,
    );

    await queryRunner.query(`
      ALTER TABLE "media"
      DROP COLUMN IF EXISTS "expiresAt",
      DROP COLUMN IF EXISTS "height",
      DROP COLUMN IF EXISTS "width",
      DROP COLUMN IF EXISTS "resourceType",
      DROP COLUMN IF EXISTS "visibility",
      DROP COLUMN IF EXISTS "purpose",
      DROP COLUMN IF EXISTS "ownerId"
    `);

    await queryRunner.query(`DROP TYPE IF EXISTS "media_resource_type_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "media_visibility_enum"`);
    await queryRunner.query(`DROP TYPE IF EXISTS "media_purpose_enum"`);
  }
}

DO $$
BEGIN
  IF EXISTS (
    SELECT 1
    FROM information_schema.columns
    WHERE table_schema = 'public'
      AND table_name = 'profiles'
      AND column_name = 'post_count'
      AND data_type IN ('json', 'jsonb')
  ) THEN
    ALTER TABLE "profiles"
      ALTER COLUMN "post_count" DROP DEFAULT,
      ALTER COLUMN "post_count" TYPE integer
      USING COALESCE(
        CASE
          WHEN jsonb_typeof("post_count"::jsonb) = 'object'
            AND ("post_count"::jsonb ->> 'posts') ~ '^-?[0-9]+$'
            THEN ("post_count"::jsonb ->> 'posts')::integer
          WHEN jsonb_typeof("post_count"::jsonb) = 'number'
            THEN ("post_count"::jsonb #>> '{}')::numeric::integer
          ELSE 0
        END,
        0
      ),
      ALTER COLUMN "post_count" SET DEFAULT 0,
      ALTER COLUMN "post_count" SET NOT NULL;
  END IF;
END $$;

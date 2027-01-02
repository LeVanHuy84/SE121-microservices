ALTER TABLE "group_settings"
  ADD COLUMN IF NOT EXISTS "require_admin_approval_to_join" boolean DEFAULT false NOT NULL;

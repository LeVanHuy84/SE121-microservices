import { Client } from 'pg';
import { loadGeneratedUsers } from './generated-users';
import { loadSeedEnvFile, loadServiceEnvFallback } from './seed-env';

function parseArg(flagName: string): string | undefined {
  const prefix = `--${flagName}=`;
  const arg = process.argv.find((item) => item.startsWith(prefix));
  return arg ? arg.slice(prefix.length).trim() || undefined : undefined;
}

function createClient(seedEnv: Record<string, string>): Client {
  const connectionString =
    seedEnv.USER_SOCIAL_DATABASE_URL?.trim() ||
    seedEnv.DATABASE_URL?.trim() ||
    loadServiceEnvFallback('user-social-service').DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      'Set USER_SOCIAL_DATABASE_URL in seed-data/.env.seed (or DATABASE_URL in apps/user-social-service/.env.production.local).',
    );
  }

  let url: URL;
  try {
    url = new URL(connectionString);
  } catch {
    throw new Error('DATABASE_URL is not a valid PostgreSQL URL.');
  }

  if (
    !['postgres:', 'postgresql:'].includes(url.protocol) ||
    !['postgres', 'localhost', '127.0.0.1'].includes(url.hostname) ||
    (url.port && url.port !== '5432') ||
    url.pathname !== '/user_social_service' ||
    !url.username ||
    !url.password
  ) {
    throw new Error(
      'DATABASE_URL must point to the local Docker Postgres database user_social_service on port 5432.',
    );
  }

  return new Client({
    host: '127.0.0.1',
    port: 5432,
    database: 'user_social_service',
    user: decodeURIComponent(url.username),
    password: decodeURIComponent(url.password),
    ssl: false,
    connectionTimeoutMillis: 5000,
  });
}

async function main() {
  const users = loadGeneratedUsers();
  const ids = users.map((user) => user.userId.trim());
  const emails = users.map((user) => {
    if (typeof user.email !== 'string' || !user.email.trim()) {
      throw new Error('Every generated user must have an email.');
    }
    return user.email.trim();
  });
  if (new Set(ids).size !== ids.length) {
    throw new Error('generated-users.json contains duplicate user IDs.');
  }

  const seedEnv = loadSeedEnvFile();
  const adminUserId =
    parseArg('admin-id') ||
    process.env.ADMIN_USER_ID?.trim() ||
    seedEnv.env.ADMIN_USER_ID?.trim();
  const adminEmail =
    parseArg('admin-email') ||
    process.env.ADMIN_EMAIL?.trim() ||
    seedEnv.env.ADMIN_EMAIL?.trim();
  const adminFirstName =
    process.env.ADMIN_FIRST_NAME?.trim() ||
    seedEnv.env.ADMIN_FIRST_NAME?.trim() ||
    'Admin';
  const adminLastName =
    process.env.ADMIN_LAST_NAME?.trim() ||
    seedEnv.env.ADMIN_LAST_NAME?.trim() ||
    'Sentimeta';

  if (adminUserId && !adminEmail) {
    throw new Error(
      'ADMIN_EMAIL (or --admin-email=...) is required when ADMIN_USER_ID is set.',
    );
  }

  const client = createClient(seedEnv.env);
  try {
    await client.connect();
    await client.query('BEGIN');
    const insertedUsers = await client.query(
      `INSERT INTO public.users (id, email)
       SELECT id, email FROM unnest($1::varchar[], $2::varchar[]) AS input(id, email)
       ORDER BY id
       ON CONFLICT (id) DO NOTHING`,
      [ids, emails],
    );

    // profiles.user_id has no unique constraint, so serialize profile inserts.
    await client.query(
      'LOCK TABLE public.profiles IN SHARE ROW EXCLUSIVE MODE',
    );
    const insertedProfiles = await client.query(
      `INSERT INTO public.profiles (user_id, first_name, last_name)
       SELECT id, '', '' FROM unnest($1::varchar[]) AS input(id)
       WHERE NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = input.id)`,
      [ids],
    );

    await client.query(
      `INSERT INTO public.roles (name, description)
       VALUES
         ('user', 'Default user role'),
         ('admin', 'System administrator role')
       ON CONFLICT (name) DO NOTHING`,
    );
    const assignedRoles = await client.query(
      `INSERT INTO public.user_roles (user_id, role_id)
       SELECT input.id, role.id
       FROM unnest($1::varchar[]) AS input(id)
       CROSS JOIN public.roles AS role
       WHERE role.name = 'user'
         AND NOT EXISTS (SELECT 1 FROM public.user_roles WHERE user_id = input.id)
       ON CONFLICT (user_id, role_id) DO NOTHING`,
      [ids],
    );

    let adminSummary = 'No admin configured (set ADMIN_USER_ID & ADMIN_EMAIL to seed admin).';
    if (adminUserId && adminEmail) {
      await client.query(
        `INSERT INTO public.users (id, email)
         VALUES ($1::varchar, $2::varchar)
         ON CONFLICT (id) DO UPDATE SET email = EXCLUDED.email`,
        [adminUserId, adminEmail],
      );
      await client.query(
        `INSERT INTO public.profiles (user_id, first_name, last_name)
         SELECT $1::varchar, $2::varchar, $3::varchar
         WHERE NOT EXISTS (SELECT 1 FROM public.profiles WHERE user_id = $1::varchar)`,
        [adminUserId, adminFirstName, adminLastName],
      );
      const assignedAdmin = await client.query(
        `INSERT INTO public.user_roles (user_id, role_id)
         SELECT $1::varchar, role.id
         FROM public.roles AS role
         WHERE role.name = 'admin'
         ON CONFLICT (user_id, role_id) DO NOTHING`,
        [adminUserId],
      );
      adminSummary = `Ensured admin user ${adminUserId} (${adminEmail}) with role 'admin' (added=${assignedAdmin.rowCount}).`;
    }
    await client.query('COMMIT');

    console.log(
      `Processed ${ids.length} Clerk users. Added ${insertedUsers.rowCount} users, ` +
        `${insertedProfiles.rowCount} profiles, and ${assignedRoles.rowCount} default roles.`,
    );
    console.log(adminSummary);
  } catch (error) {
    await client.query('ROLLBACK').catch(() => {});
    throw error;
  } finally {
    await client.end();
  }
}

main().catch((error: unknown) => {
  console.error(
    '[seed-prod-users]',
    error instanceof Error ? error.message : error,
  );
  process.exitCode = 1;
});

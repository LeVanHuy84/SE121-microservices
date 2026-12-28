import { resolve } from 'node:path';
import { config } from 'dotenv';
import { Client } from 'pg';
import { loadGeneratedUsers } from './generated-users';

const ENV_FILE = resolve(
  __dirname,
  '../../apps/user-social-service/.env.production.local',
);

function createClient(): Client {
  const { parsed } = config({ path: ENV_FILE, processEnv: {}, quiet: true });
  const connectionString = parsed?.DATABASE_URL?.trim();
  if (!connectionString) {
    throw new Error(
      'Set DATABASE_URL in apps/user-social-service/.env.production.local.',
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

  const client = createClient();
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
       VALUES ('user', 'Default user role')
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
    await client.query('COMMIT');

    console.log(
      `Processed ${ids.length} Clerk users. Added ${insertedUsers.rowCount} users, ` +
        `${insertedProfiles.rowCount} profiles, and ${assignedRoles.rowCount} default roles.`,
    );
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

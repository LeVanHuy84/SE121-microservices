import { existsSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const GENERATED_USERS_FILE = resolve(__dirname, '../data/generated-users.json');

type GeneratedUserRow = {
  userId: string;
  email?: string;
};

export function loadGeneratedUsers(): GeneratedUserRow[] {
  if (!existsSync(GENERATED_USERS_FILE)) {
    throw new Error(
      `Missing generated-users.json at ${GENERATED_USERS_FILE}. Run seed:clerk first.`,
    );
  }

  const content = readFileSync(GENERATED_USERS_FILE, 'utf-8').replace(
    /^\uFEFF/,
    '',
  );
  const parsed = JSON.parse(content) as unknown;

  if (!Array.isArray(parsed)) {
    throw new Error('generated-users.json must contain an array of users');
  }

  const users = (parsed as GeneratedUserRow[]).filter((u) =>
    Boolean(u?.userId?.trim()),
  );

  if (users.length === 0) {
    throw new Error('generated-users.json does not contain any valid userId');
  }

  return users;
}

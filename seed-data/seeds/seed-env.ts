import * as fs from 'node:fs';
import { isAbsolute, resolve } from 'node:path';
import * as dotenv from 'dotenv';

const ROOT_DIR = resolve(__dirname, '../..');
const DEFAULT_SEED_ENV_PATH = resolve(__dirname, '../.env.seed');

function readEnvFile(filePath: string): Record<string, string> {
  if (!fs.existsSync(filePath)) {
    return {};
  }
  const content = fs.readFileSync(filePath, 'utf-8').replace(/^\uFEFF/, '');
  return dotenv.parse(content);
}

function getExplicitEnvFileArg(): string | undefined {
  const arg = process.argv.find((item) => item.startsWith('--env-file='));
  if (arg) {
    return arg.slice('--env-file='.length).trim() || undefined;
  }
  return process.env.SEED_ENV_FILE?.trim() || undefined;
}

export function loadSeedEnvFile(): {
  env: Record<string, string>;
  path: string | null;
} {
  const explicit = getExplicitEnvFileArg();
  if (explicit) {
    const resolved = isAbsolute(explicit)
      ? explicit
      : resolve(process.cwd(), explicit);
    if (!fs.existsSync(resolved)) {
      throw new Error(`Seed env file not found: ${resolved}`);
    }
    return { env: readEnvFile(resolved), path: resolved };
  }

  if (fs.existsSync(DEFAULT_SEED_ENV_PATH)) {
    return { env: readEnvFile(DEFAULT_SEED_ENV_PATH), path: DEFAULT_SEED_ENV_PATH };
  }

  return { env: {}, path: null };
}

export function loadServiceEnvFallback(serviceName: string): Record<string, string> {
  const candidates = [
    resolve(ROOT_DIR, '.env.production.local'),
    resolve(ROOT_DIR, `apps/${serviceName}/.env`),
    resolve(ROOT_DIR, `apps/${serviceName}/.env.local`),
    resolve(ROOT_DIR, `apps/${serviceName}/.env.production.local`),
  ];

  const merged: Record<string, string> = {};
  for (const filePath of candidates) {
    if (!fs.existsSync(filePath)) {
      continue;
    }
    Object.assign(merged, readEnvFile(filePath));
  }
  return merged;
}

export function resolveHostForRunner(urlOrHost: string, dockerHost: string): string {
  if (urlOrHost === dockerHost) {
    return '127.0.0.1';
  }

  return urlOrHost.replace(
    /^([a-z][a-z\d+.-]*:\/\/)([^/?#]+)/i,
    (original: string, scheme: string, authority: string) => {
      const hostStart = authority.lastIndexOf('@') + 1;
      const hostAndPort = authority.slice(hostStart);
      if (
        hostAndPort !== dockerHost &&
        !hostAndPort.startsWith(`${dockerHost}:`)
      ) {
        return original;
      }

      const userInfo = authority.slice(0, hostStart);
      const port = hostAndPort.slice(dockerHost.length);
      return `${scheme}${userInfo}127.0.0.1${port}`;
    },
  );
}

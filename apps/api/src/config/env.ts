import dotenv from 'dotenv';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  getBrandingFromEnv,
  parseApiEnv,
  type ApiEnvConfig,
} from '@spotmypic/configuration';
import type { PlatformBrandingConfig } from '@spotmypic/shared-types';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
// Load root .env if present (do not override already-set process.env in tests/containers)
dotenv.config({ path: path.resolve(currentDir, '../../../../.env'), override: false });

export function loadConfig(rawEnv: Record<string, string | undefined> = process.env): {
  env: ApiEnvConfig;
  branding: PlatformBrandingConfig;
} {
  const env = parseApiEnv(rawEnv);
  const branding = getBrandingFromEnv(rawEnv);
  return { env, branding };
}

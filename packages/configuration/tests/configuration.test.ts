import { describe, expect, it } from 'vitest';
import { getBrandingFromEnv, parseApiEnv } from '../src/index.js';

describe('configuration package', () => {
  const validSecrets = {
    JWT_ACCESS_SECRET: 'super_secure_random_access_secret_at_least_32_bytes_1234',
    JWT_REFRESH_SECRET: 'super_secure_random_refresh_secret_at_least_32_bytes_5678',
  };

  it('parses development config with local adapters allowed', () => {
    const parsed = parseApiEnv({
      NODE_ENV: 'development',
      ...validSecrets,
    });
    expect(parsed.STORAGE_PROVIDER).toBe('local');
    expect(parsed.AI_PROVIDER).toBe('mock');
  });

  it('rejects mock/local adapters and dev secrets in production', () => {
    expect(() =>
      parseApiEnv({
        NODE_ENV: 'production',
        JWT_ACCESS_SECRET: 'dev_only_access_secret_change_me_at_least_32_chars_long',
        JWT_REFRESH_SECRET: 'dev_only_refresh_secret_change_me_at_least_32_chars_long',
        STORAGE_PROVIDER: 'local',
        AI_PROVIDER: 'mock',
        OTP_PROVIDER: 'mock',
        QUEUE_PROVIDER: 'local',
      })
    ).toThrow();
  });

  it('builds centralized branding from environment', () => {
    const branding = getBrandingFromEnv({
      PLATFORM_NAME: 'AureliaShots',
      PLATFORM_PRIMARY_COLOR: '#112233',
      PLATFORM_ACCENT_COLOR: '#FF8800',
    });
    expect(branding.platformName).toBe('AureliaShots');
    expect(branding.logoSvg).toContain('#112233');
    expect(branding.logoSvg).toContain('#FF8800');
  });
});

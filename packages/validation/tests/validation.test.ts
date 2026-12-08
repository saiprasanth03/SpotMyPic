import { describe, expect, it } from 'vitest';
import { createStudioSchema, loginSchema } from '../src/index.js';

describe('validation package', () => {
  it('treats blank studioSlug as undefined on login', () => {
    const parsed = loginSchema.parse({
      email: 'USER@Example.COM',
      password: 'Password123',
      studioSlug: '',
    });
    expect(parsed.email).toBe('user@example.com');
    expect(parsed.studioSlug).toBeUndefined();
  });

  it('rejects invalid studio slugs', () => {
    expect(() =>
      createStudioSchema.parse({
        name: 'My Studio',
        slug: 'INVALID SLUG!',
        ownerName: 'Owner',
        ownerEmail: 'owner@test.com',
        ownerTemporaryPassword: 'StrongPassword123',
      })
    ).toThrow();
  });
});

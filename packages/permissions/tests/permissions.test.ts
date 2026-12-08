import { describe, expect, it } from 'vitest';
import {
  PERMISSION_CATALOG,
  PLATFORM_PERMISSIONS,
  PREDEFINED_STUDIO_ROLE_SLUGS,
  STUDIO_PERMISSIONS,
  SYSTEM_ROLE_DEFINITIONS,
  canAccessStudioEvent,
  canAssignStudioRolePermissions,
  hasAllPermissions,
  isProtectedSystemRole,
} from '../src/index.js';

describe('permissions package', () => {
  it('blocks studio roles from assigning platform permissions or escalating beyond own authority', () => {
    const studioAdminPerms = SYSTEM_ROLE_DEFINITIONS.studio_admin.permissions;
    const attemptPlatform = canAssignStudioRolePermissions(studioAdminPerms, [
      STUDIO_PERMISSIONS.EVENTS_READ,
      PLATFORM_PERMISSIONS.STUDIOS_CREATE,
    ]);
    expect(attemptPlatform.allowed).toBe(false);
    expect(attemptPlatform.deniedPermissions).toContain(PLATFORM_PERMISSIONS.STUDIOS_CREATE);

    const attemptEscalation = canAssignStudioRolePermissions(studioAdminPerms, [
      STUDIO_PERMISSIONS.STUDIO_UPDATE,
    ]);
    expect(attemptEscalation.allowed).toBe(false);
    expect(attemptEscalation.deniedPermissions).toContain(STUDIO_PERMISSIONS.STUDIO_UPDATE);
  });

  it('allows studio owner to assign valid studio permissions they hold', () => {
    const ownerPerms = SYSTEM_ROLE_DEFINITIONS.studio_owner.permissions;
    const res = canAssignStudioRolePermissions(ownerPerms, [
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
      STUDIO_PERMISSIONS.TEAM_ASSIGN_ROLES,
    ]);
    expect(res.allowed).toBe(true);
    expect(res.deniedPermissions).toHaveLength(0);
  });

  it('verifies required permissions and protected system roles accurately', () => {
    expect(
      hasAllPermissions(SYSTEM_ROLE_DEFINITIONS.photographer.permissions, [
        STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
      ])
    ).toBe(true);
    expect(
      hasAllPermissions(SYSTEM_ROLE_DEFINITIONS.photographer.permissions, [
        STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO,
      ])
    ).toBe(false);

    expect(PREDEFINED_STUDIO_ROLE_SLUGS).toHaveLength(8);
    expect(isProtectedSystemRole('studio_owner')).toBe(true);
    expect(isProtectedSystemRole('photographer')).toBe(true);
    expect(isProtectedSystemRole('custom_senior_photographer')).toBe(false);
    expect(PERMISSION_CATALOG.length).toBeGreaterThanOrEqual(40);
  });

  it('enforces Phase 4 event-level assignment policy interface', async () => {
    const resolver = {
      async isAssignedToEvent(_studioId: string, eventId: string, userId: string) {
        return userId === 'photog-1' && eventId === 'event-a';
      },
    };

    const allowed = await canAccessStudioEvent(
      {
        actorId: 'photog-1',
        studioId: 'studio-1',
        roleSlug: 'photographer',
        requiresEventAssignment: true,
        permissions: SYSTEM_ROLE_DEFINITIONS.photographer.permissions,
      },
      'event-a',
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
      resolver
    );
    expect(allowed).toBe(true);

    const deniedOtherEvent = await canAccessStudioEvent(
      {
        actorId: 'photog-1',
        studioId: 'studio-1',
        roleSlug: 'photographer',
        requiresEventAssignment: true,
        permissions: SYSTEM_ROLE_DEFINITIONS.photographer.permissions,
      },
      'event-b',
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
      resolver
    );
    expect(deniedOtherEvent).toBe(false);
  });
});

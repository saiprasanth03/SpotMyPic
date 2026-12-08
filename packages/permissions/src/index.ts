import type {
  PermissionCategory,
  PermissionMetadata,
  SystemRoleSlug,
} from '@spotmypic/shared-types';

export const PLATFORM_PERMISSIONS = {
  STUDIOS_READ: 'platform.studios.read',
  STUDIOS_CREATE: 'platform.studios.create',
  STUDIOS_UPDATE: 'platform.studios.update',
  STUDIOS_SUSPEND: 'platform.studios.suspend',
  USAGE_READ: 'platform.usage.read',
  AUDIT_READ: 'platform.audit.read',
  SETTINGS_UPDATE: 'platform.settings.update',
  SUPPORT_ACCESS: 'platform.support.access',
} as const;

export const STUDIO_PERMISSIONS = {
  // Studio management (Phase 1 / 3 / 12)
  STUDIO_READ: 'studio.read',
  STUDIO_UPDATE: 'studio.update',
  STUDIO_BRANDING_UPDATE: 'studio.branding.update',
  STUDIO_SETTINGS_UPDATE: 'studio.settings.update',

  // Team management (Phase 3)
  TEAM_READ: 'team.read',
  TEAM_INVITE: 'team.invite',
  TEAM_UPDATE: 'team.update',
  TEAM_SUSPEND: 'team.suspend',
  TEAM_ACTIVATE: 'team.activate',
  TEAM_REMOVE: 'team.remove',
  TEAM_ASSIGN_ROLES: 'team.assign.roles',

  // Role management (Phase 3)
  ROLES_READ: 'roles.read',
  ROLES_CREATE: 'roles.create',
  ROLES_UPDATE: 'roles.update',
  ROLES_DELETE: 'roles.delete',

  // Event management (Phase 4)
  EVENTS_READ: 'events.read',
  EVENTS_CREATE: 'events.create',
  EVENTS_UPDATE: 'events.update',
  EVENTS_ARCHIVE: 'events.archive',
  EVENTS_ASSIGN_MEMBERS: 'events.assign.members',

  // Sub-event management (Phase 4)
  SUBEVENTS_READ: 'subevents.read',
  SUBEVENTS_CREATE: 'subevents.create',
  SUBEVENTS_UPDATE: 'subevents.update',

  // Media management (Phase 5 & 8)
  MEDIA_READ: 'media.read',
  MEDIA_UPLOAD_PHOTO: 'media.upload.photo',
  MEDIA_UPLOAD_VIDEO: 'media.upload.video',
  MEDIA_APPROVE: 'media.approve',
  MEDIA_PUBLISH: 'media.publish',
  MEDIA_UNPUBLISH: 'media.unpublish',
  MEDIA_DELETE_COPY: 'media.delete.copy',

  // Gallery management (Phase 5 & 7)
  GALLERY_READ: 'gallery.read',
  GALLERY_CONFIGURE: 'gallery.configure',
  GALLERY_HOST_MANAGE: 'gallery.host.manage',

  // QR management (Phase 4)
  QR_GENERATE: 'qr.generate',
  QR_DOWNLOAD: 'qr.download',
  QR_REVOKE: 'qr.revoke',

  // Downloads (Phase 9)
  DOWNLOADS_CONFIGURE: 'downloads.configure',
  DOWNLOADS_VIEW_LOGS: 'downloads.view.logs',

  // Device management (Phase 6)
  DEVICES_READ: 'devices.read',
  DEVICES_REGISTER: 'devices.register',
  DEVICES_REVOKE: 'devices.revoke',

  // Storage & retention (Phase 5 & 11)
  STORAGE_READ: 'storage.read',
  RETENTION_READ: 'retention.read',
  RETENTION_CONFIGURE: 'retention.configure',

  // Analytics (Phase 8 & 11)
  ANALYTICS_READ: 'analytics.read',
  USAGE_READ: 'usage.read',

  // Notifications (Phase 12)
  NOTIFICATIONS_READ: 'notifications.read',
  NOTIFICATIONS_CONFIGURE: 'notifications.configure',

  // Guest management (Phase 7 & 8)
  GUESTS_READ: 'guests.read',
  GUESTS_MANAGE_REQUESTS: 'guests.manage.requests',

  // Audit logs (Phase 3+)
  AUDIT_READ: 'audit.read',
} as const;

export const PERMISSION_CATALOG: readonly PermissionMetadata[] = [
  // Studio management
  {
    key: STUDIO_PERMISSIONS.STUDIO_READ,
    category: 'studio',
    description: 'View studio profile, quotas, and enabled features.',
    implemented: true,
    plannedPhase: 'Phase 1',
  },
  {
    key: STUDIO_PERMISSIONS.STUDIO_UPDATE,
    category: 'studio',
    description: 'Update studio profile metadata within platform limits.',
    implemented: false,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.STUDIO_BRANDING_UPDATE,
    category: 'studio',
    description: 'Customize studio logo, colors, watermark, and welcome message.',
    implemented: false,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.STUDIO_SETTINGS_UPDATE,
    category: 'studio',
    description: 'Modify studio-wide operational preferences.',
    implemented: false,
    plannedPhase: 'Phase 4',
  },

  // Team management
  {
    key: STUDIO_PERMISSIONS.TEAM_READ,
    category: 'team',
    description: 'View studio team members, invitations, and activity history.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.TEAM_INVITE,
    category: 'team',
    description: 'Invite new team members and resend/revoke pending invitations.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.TEAM_UPDATE,
    category: 'team',
    description: 'Edit team member profile details.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.TEAM_SUSPEND,
    category: 'team',
    description: 'Suspend active team members to block access immediately.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.TEAM_ACTIVATE,
    category: 'team',
    description: 'Reactivate suspended team members.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.TEAM_REMOVE,
    category: 'team',
    description: 'Remove a member from this studio (never deletes shared user accounts).',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.TEAM_ASSIGN_ROLES,
    category: 'team',
    description: 'Assign or change roles on studio team members within delegation limits.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },

  // Role management
  {
    key: STUDIO_PERMISSIONS.ROLES_READ,
    category: 'roles',
    description: 'View predefined and custom studio roles and permissions.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.ROLES_CREATE,
    category: 'roles',
    description: 'Create custom roles or clone predefined roles.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.ROLES_UPDATE,
    category: 'roles',
    description: 'Modify custom role details and permissions.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
  {
    key: STUDIO_PERMISSIONS.ROLES_DELETE,
    category: 'roles',
    description: 'Delete unused custom roles (system and assigned roles are protected).',
    implemented: true,
    plannedPhase: 'Phase 3',
  },

  // Event management
  {
    key: STUDIO_PERMISSIONS.EVENTS_READ,
    category: 'events',
    description: 'View events (subject to event-level assignment for event-scoped roles).',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.EVENTS_CREATE,
    category: 'events',
    description: 'Create new events across supported event types.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.EVENTS_UPDATE,
    category: 'events',
    description: 'Edit event details, schedule, and operational status.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.EVENTS_ARCHIVE,
    category: 'events',
    description: 'Archive completed or expired events.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS,
    category: 'events',
    description: 'Assign photographers, videographers, and editors to specific events.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },

  // Sub-event management
  {
    key: STUDIO_PERMISSIONS.SUBEVENTS_READ,
    category: 'subevents',
    description: 'View sub-events and functions within an event.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.SUBEVENTS_CREATE,
    category: 'subevents',
    description: 'Create sub-events or functions.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.SUBEVENTS_UPDATE,
    category: 'subevents',
    description: 'Update sub-event metadata.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },

  // Media management
  {
    key: STUDIO_PERMISSIONS.MEDIA_READ,
    category: 'media',
    description: 'View uploaded media previews and derivatives.',
    implemented: true,
    plannedPhase: 'Phase 5',
  },
  {
    key: STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
    category: 'media',
    description: 'Upload photograph copies via web or Desktop Auto Sync.',
    implemented: true,
    plannedPhase: 'Phase 5',
  },
  {
    key: STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO,
    category: 'media',
    description: 'Upload completed video copies via web or Desktop Auto Sync.',
    implemented: true,
    plannedPhase: 'Phase 5',
  },
  {
    key: STUDIO_PERMISSIONS.MEDIA_APPROVE,
    category: 'media',
    description: 'Approve uploaded media copies for gallery inclusion.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },
  {
    key: STUDIO_PERMISSIONS.MEDIA_PUBLISH,
    category: 'media',
    description: 'Publish approved media to authorized guest galleries.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },
  {
    key: STUDIO_PERMISSIONS.MEDIA_UNPUBLISH,
    category: 'media',
    description: 'Unpublish media from guest galleries.',
    implemented: true,
    plannedPhase: 'Phase 5',
  },
  {
    key: STUDIO_PERMISSIONS.MEDIA_DELETE_COPY,
    category: 'media',
    description:
      'Delete platform-owned cloud copies only (never modifies photographer local originals).',
    implemented: true,
    plannedPhase: 'Phase 5',
  },

  // Gallery management
  {
    key: STUDIO_PERMISSIONS.GALLERY_READ,
    category: 'gallery',
    description: 'Inspect guest and host gallery previews.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },
  {
    key: STUDIO_PERMISSIONS.GALLERY_CONFIGURE,
    category: 'gallery',
    description: 'Configure guest gallery access, consent mode, and watermarks.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },
  {
    key: STUDIO_PERMISSIONS.GALLERY_HOST_MANAGE,
    category: 'gallery',
    description: 'Create and revoke private complete-event host galleries.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },

  // QR management
  {
    key: STUDIO_PERMISSIONS.QR_GENERATE,
    category: 'qr',
    description: 'Generate event and sub-event QR codes and posters.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.QR_DOWNLOAD,
    category: 'qr',
    description: 'Download PNG, SVG, and printable PDF QR posters.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },
  {
    key: STUDIO_PERMISSIONS.QR_REVOKE,
    category: 'qr',
    description: 'Revoke and regenerate opaque event QR tokens.',
    implemented: true,
    plannedPhase: 'Phase 4',
  },

  // Downloads
  {
    key: STUDIO_PERMISSIONS.DOWNLOADS_CONFIGURE,
    category: 'downloads',
    description: 'Configure quality, ZIP limits, and watermark rules for guest downloads.',
    implemented: false,
    plannedPhase: 'Phase 9',
  },
  {
    key: STUDIO_PERMISSIONS.DOWNLOADS_VIEW_LOGS,
    category: 'downloads',
    description: 'View studio download audit logs.',
    implemented: false,
    plannedPhase: 'Phase 9',
  },

  // Devices
  {
    key: STUDIO_PERMISSIONS.DEVICES_READ,
    category: 'devices',
    description: 'View connected Desktop Auto Sync devices and health.',
    implemented: true,
    plannedPhase: 'Phase 6',
  },
  {
    key: STUDIO_PERMISSIONS.DEVICES_REGISTER,
    category: 'devices',
    description: 'Pair a Desktop Auto Sync application to assigned events.',
    implemented: true,
    plannedPhase: 'Phase 6',
  },
  {
    key: STUDIO_PERMISSIONS.DEVICES_REVOKE,
    category: 'devices',
    description: 'Revoke paired Desktop Auto Sync device sessions.',
    implemented: true,
    plannedPhase: 'Phase 6',
  },

  // Storage & retention
  {
    key: STUDIO_PERMISSIONS.STORAGE_READ,
    category: 'storage',
    description: 'Monitor studio temporary cloud storage consumption.',
    implemented: true,
    plannedPhase: 'Phase 5',
  },
  {
    key: STUDIO_PERMISSIONS.RETENTION_READ,
    category: 'storage',
    description: 'View configured temporary retention windows.',
    implemented: false,
    plannedPhase: 'Phase 11',
  },
  {
    key: STUDIO_PERMISSIONS.RETENTION_CONFIGURE,
    category: 'storage',
    description: 'Adjust retention windows within platform maximums.',
    implemented: false,
    plannedPhase: 'Phase 11',
  },

  // Analytics
  {
    key: STUDIO_PERMISSIONS.ANALYTICS_READ,
    category: 'analytics',
    description: 'View studio and event analytics.',
    implemented: false,
    plannedPhase: 'Phase 8',
  },
  {
    key: STUDIO_PERMISSIONS.USAGE_READ,
    category: 'analytics',
    description: 'View team, storage, AI, and download quota usage.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },

  // Notifications
  {
    key: STUDIO_PERMISSIONS.NOTIFICATIONS_READ,
    category: 'notifications',
    description: 'View studio notification logs and preferences.',
    implemented: false,
    plannedPhase: 'Phase 12',
  },
  {
    key: STUDIO_PERMISSIONS.NOTIFICATIONS_CONFIGURE,
    category: 'notifications',
    description: 'Configure studio notification channels and templates.',
    implemented: false,
    plannedPhase: 'Phase 12',
  },

  // Guests
  {
    key: STUDIO_PERMISSIONS.GUESTS_READ,
    category: 'guests',
    description: 'View guest session counts and consent statuses.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },
  {
    key: STUDIO_PERMISSIONS.GUESTS_MANAGE_REQUESTS,
    category: 'guests',
    description: 'Review and fulfill manual guest media requests.',
    implemented: false,
    plannedPhase: 'Phase 7',
  },

  // Audit
  {
    key: STUDIO_PERMISSIONS.AUDIT_READ,
    category: 'audit',
    description: 'View studio security and member activity audit logs.',
    implemented: true,
    plannedPhase: 'Phase 3',
  },
];

export const PERMISSION_CATEGORIES: readonly PermissionCategory[] = [
  'studio',
  'team',
  'roles',
  'events',
  'subevents',
  'media',
  'gallery',
  'qr',
  'downloads',
  'devices',
  'storage',
  'analytics',
  'notifications',
  'guests',
  'audit',
];

export const ALL_PLATFORM_PERMISSIONS: readonly string[] = Object.values(PLATFORM_PERMISSIONS);
export const ALL_STUDIO_PERMISSIONS: readonly string[] = Object.values(STUDIO_PERMISSIONS);
export const ALL_PERMISSIONS: readonly string[] = [
  ...ALL_PLATFORM_PERMISSIONS,
  ...ALL_STUDIO_PERMISSIONS,
];

export const PREDEFINED_STUDIO_ROLE_SLUGS = [
  'studio_owner',
  'studio_admin',
  'event_manager',
  'photographer',
  'videographer',
  'editor',
  'media_manager',
  'viewer',
] as const;

export const PROTECTED_SYSTEM_ROLE_SLUGS: readonly string[] = [
  'master_super_admin',
  'platform_support',
  ...PREDEFINED_STUDIO_ROLE_SLUGS,
  'event_host',
  'guest',
];

export interface RoleDefinition {
  slug: SystemRoleSlug;
  name: string;
  description: string;
  scope: 'platform' | 'studio' | 'event' | 'guest';
  requiresEventAssignment: boolean;
  permissions: readonly string[];
}

export const SYSTEM_ROLE_DEFINITIONS: Record<SystemRoleSlug, RoleDefinition> = {
  master_super_admin: {
    slug: 'master_super_admin',
    name: 'Master Super Admin',
    description: 'Platform-wide administrator across all studios and quotas.',
    scope: 'platform',
    requiresEventAssignment: false,
    permissions: ALL_PLATFORM_PERMISSIONS,
  },
  platform_support: {
    slug: 'platform_support',
    name: 'Platform Support',
    description: 'Read-mostly platform operations support with audited access.',
    scope: 'platform',
    requiresEventAssignment: false,
    permissions: [
      PLATFORM_PERMISSIONS.STUDIOS_READ,
      PLATFORM_PERMISSIONS.USAGE_READ,
      PLATFORM_PERMISSIONS.AUDIT_READ,
      PLATFORM_PERMISSIONS.SUPPORT_ACCESS,
    ],
  },
  studio_owner: {
    slug: 'studio_owner',
    name: 'Studio Owner',
    description: 'Full studio authority including team, custom roles, branding, and settings.',
    scope: 'studio',
    requiresEventAssignment: false,
    permissions: ALL_STUDIO_PERMISSIONS,
  },
  studio_admin: {
    slug: 'studio_admin',
    name: 'Studio Admin',
    description: 'Day-to-day studio administration; cannot modify owner-only studio settings or delete roles.',
    scope: 'studio',
    requiresEventAssignment: false,
    permissions: ALL_STUDIO_PERMISSIONS.filter(
      (p) =>
        p !== STUDIO_PERMISSIONS.STUDIO_UPDATE &&
        p !== STUDIO_PERMISSIONS.STUDIO_SETTINGS_UPDATE &&
        p !== STUDIO_PERMISSIONS.ROLES_DELETE
    ),
  },
  event_manager: {
    slug: 'event_manager',
    name: 'Event Manager',
    description: 'Manages events, sub-events, team event assignments, QR codes, and gallery approvals.',
    scope: 'studio',
    requiresEventAssignment: false,
    permissions: [
      STUDIO_PERMISSIONS.STUDIO_READ,
      STUDIO_PERMISSIONS.TEAM_READ,
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.EVENTS_CREATE,
      STUDIO_PERMISSIONS.EVENTS_UPDATE,
      STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      STUDIO_PERMISSIONS.SUBEVENTS_CREATE,
      STUDIO_PERMISSIONS.SUBEVENTS_UPDATE,
      STUDIO_PERMISSIONS.MEDIA_READ,
      STUDIO_PERMISSIONS.MEDIA_APPROVE,
      STUDIO_PERMISSIONS.MEDIA_PUBLISH,
      STUDIO_PERMISSIONS.MEDIA_UNPUBLISH,
      STUDIO_PERMISSIONS.GALLERY_READ,
      STUDIO_PERMISSIONS.GALLERY_CONFIGURE,
      STUDIO_PERMISSIONS.QR_GENERATE,
      STUDIO_PERMISSIONS.QR_DOWNLOAD,
      STUDIO_PERMISSIONS.QR_REVOKE,
      STUDIO_PERMISSIONS.DOWNLOADS_CONFIGURE,
      STUDIO_PERMISSIONS.GUESTS_READ,
      STUDIO_PERMISSIONS.GUESTS_MANAGE_REQUESTS,
      STUDIO_PERMISSIONS.ANALYTICS_READ,
    ],
  },
  photographer: {
    slug: 'photographer',
    name: 'Photographer',
    description: 'Event-scoped photographer uploading photo copies via web or Desktop Auto Sync.',
    scope: 'event',
    requiresEventAssignment: true,
    permissions: [
      STUDIO_PERMISSIONS.STUDIO_READ,
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      STUDIO_PERMISSIONS.MEDIA_READ,
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
      STUDIO_PERMISSIONS.DEVICES_READ,
      STUDIO_PERMISSIONS.DEVICES_REGISTER,
    ],
  },
  videographer: {
    slug: 'videographer',
    name: 'Videographer',
    description: 'Event-scoped videographer uploading completed video copies.',
    scope: 'event',
    requiresEventAssignment: true,
    permissions: [
      STUDIO_PERMISSIONS.STUDIO_READ,
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      STUDIO_PERMISSIONS.MEDIA_READ,
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO,
      STUDIO_PERMISSIONS.DEVICES_READ,
      STUDIO_PERMISSIONS.DEVICES_REGISTER,
    ],
  },
  editor: {
    slug: 'editor',
    name: 'Editor',
    description: 'Event-scoped media editor uploading deliverables and approving gallery items.',
    scope: 'event',
    requiresEventAssignment: true,
    permissions: [
      STUDIO_PERMISSIONS.STUDIO_READ,
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      STUDIO_PERMISSIONS.MEDIA_READ,
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_PHOTO,
      STUDIO_PERMISSIONS.MEDIA_UPLOAD_VIDEO,
      STUDIO_PERMISSIONS.MEDIA_APPROVE,
      STUDIO_PERMISSIONS.MEDIA_PUBLISH,
      STUDIO_PERMISSIONS.MEDIA_UNPUBLISH,
    ],
  },
  media_manager: {
    slug: 'media_manager',
    name: 'Media Manager',
    description: 'Manages studio media publication, cloud copy cleanup, and guest media requests.',
    scope: 'studio',
    requiresEventAssignment: false,
    permissions: [
      STUDIO_PERMISSIONS.STUDIO_READ,
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      STUDIO_PERMISSIONS.MEDIA_READ,
      STUDIO_PERMISSIONS.MEDIA_APPROVE,
      STUDIO_PERMISSIONS.MEDIA_PUBLISH,
      STUDIO_PERMISSIONS.MEDIA_UNPUBLISH,
      STUDIO_PERMISSIONS.MEDIA_DELETE_COPY,
      STUDIO_PERMISSIONS.GALLERY_READ,
      STUDIO_PERMISSIONS.GALLERY_CONFIGURE,
      STUDIO_PERMISSIONS.GUESTS_READ,
      STUDIO_PERMISSIONS.GUESTS_MANAGE_REQUESTS,
      STUDIO_PERMISSIONS.DOWNLOADS_VIEW_LOGS,
    ],
  },
  viewer: {
    slug: 'viewer',
    name: 'Viewer',
    description: 'Read-only event-scoped viewer for studio media and analytics.',
    scope: 'event',
    requiresEventAssignment: true,
    permissions: [
      STUDIO_PERMISSIONS.STUDIO_READ,
      STUDIO_PERMISSIONS.EVENTS_READ,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      STUDIO_PERMISSIONS.MEDIA_READ,
      STUDIO_PERMISSIONS.GALLERY_READ,
      STUDIO_PERMISSIONS.ANALYTICS_READ,
    ],
  },
  event_host: {
    slug: 'event_host',
    name: 'Event Host',
    description: 'Private complete-event gallery recipient.',
    scope: 'event',
    requiresEventAssignment: true,
    permissions: [STUDIO_PERMISSIONS.EVENTS_READ, STUDIO_PERMISSIONS.MEDIA_READ],
  },
  guest: {
    slug: 'guest',
    name: 'Guest',
    description: 'Authenticated event guest accessing authorized gallery results.',
    scope: 'guest',
    requiresEventAssignment: false,
    permissions: [],
  },
};

export function isPlatformPermission(permission: string): boolean {
  return permission.startsWith('platform.');
}

export function isProtectedSystemRole(roleSlug: string): boolean {
  return PROTECTED_SYSTEM_ROLE_SLUGS.includes(roleSlug);
}

export function hasAllPermissions(
  granted: readonly string[],
  required: readonly string[]
): boolean {
  if (required.length === 0) return true;
  const set = new Set(granted);
  return required.every((perm) => set.has(perm));
}

export function hasAnyPermission(
  granted: readonly string[],
  required: readonly string[]
): boolean {
  if (required.length === 0) return true;
  const set = new Set(granted);
  return required.some((perm) => set.has(perm));
}

/**
 * Enforces the authority ceiling rule:
 * A studio user creating/updating a role or assigning a role cannot grant platform
 * permissions, unknown permissions, or permissions they do not personally hold.
 */
export function canAssignStudioRolePermissions(
  actorPermissions: readonly string[],
  requestedPermissions: readonly string[]
): { allowed: boolean; deniedPermissions: string[] } {
  const actorSet = new Set(actorPermissions);
  const validStudioSet = new Set(ALL_STUDIO_PERMISSIONS);
  const deniedPermissions = requestedPermissions.filter(
    (perm) => isPlatformPermission(perm) || !validStudioSet.has(perm) || !actorSet.has(perm)
  );
  return {
    allowed: deniedPermissions.length === 0,
    deniedPermissions,
  };
}

/**
 * Phase 4 Event-Level Access Foundation:
 * Reusable authorization contract for event-scoped roles (Photographer, Videographer, Editor, Viewer).
 */
export interface EventAssignmentPolicyContext {
  actorId: string;
  studioId: string;
  roleSlug: string;
  requiresEventAssignment: boolean;
  permissions: readonly string[];
}

export interface IEventAccessResolver {
  isAssignedToEvent(
    studioId: string,
    eventId: string,
    userId: string,
    subEventId?: string
  ): Promise<boolean>;
}

export const STUDIO_WIDE_EVENT_ROLE_SLUGS: readonly string[] = [
  'studio_owner',
  'studio_admin',
  'event_manager',
  'media_manager',
];

export async function canAccessStudioEvent(
  ctx: EventAssignmentPolicyContext,
  eventId: string,
  requiredPermission: string,
  resolver: IEventAccessResolver,
  subEventId?: string
): Promise<boolean> {
  if (!hasAllPermissions(ctx.permissions, [requiredPermission])) {
    return false;
  }
  if (!ctx.requiresEventAssignment) {
    return true;
  }
  return resolver.isAssignedToEvent(ctx.studioId, eventId, ctx.actorId, subEventId);
}

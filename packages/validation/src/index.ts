import { z } from 'zod';

export const slugRegex = /^[a-z0-9]+(?:-[a-z0-9]+)*$/;

export const loginSchema = z.object({
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  password: z.string().min(8, 'Password must be at least 8 characters').max(128),
  studioSlug: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().regex(slugRegex).optional()
  ),
});

export type LoginInput = z.infer<typeof loginSchema>;

export const refreshTokenSchema = z.object({
  refreshToken: z.string().min(20, 'Refresh token is required'),
});

export type RefreshTokenInput = z.infer<typeof refreshTokenSchema>;

export const studioQuotaOverrideSchema = z.object({
  maxStorageBytes: z.number().int().positive().optional(),
  maxEvents: z.number().int().min(1).max(10000).optional(),
  maxTeamMembers: z.number().int().min(1).max(1000).optional(),
  maxAiOpsMonthly: z.number().int().min(0).optional(),
  maxVideoMinutesMonthly: z.number().int().min(0).optional(),
  maxDownloadBytesMonthly: z.number().int().positive().optional(),
  maxRetentionDays: z.number().int().min(1).max(365).optional(),
  maxDevices: z.number().int().min(1).max(500).optional(),
});

export const createStudioSchema = z.object({
  name: z.string().trim().min(2, 'Studio name must be at least 2 characters').max(120),
  slug: z
    .string()
    .trim()
    .toLowerCase()
    .min(2)
    .max(64)
    .regex(slugRegex, 'Slug must contain lowercase letters, numbers, and hyphens only'),
  ownerName: z.string().trim().min(2).max(100),
  ownerEmail: z.string().trim().email().toLowerCase(),
  ownerTemporaryPassword: z.string().min(10).max(128),
  enabledFeatures: z.array(z.string().min(1)).optional(),
  quotas: studioQuotaOverrideSchema.optional(),
});

export type CreateStudioInput = z.infer<typeof createStudioSchema>;

export const updateStudioSchema = z.object({
  name: z.string().trim().min(2, 'Studio name must be at least 2 characters').max(120).optional(),
  enabledFeatures: z.array(z.string().min(1)).optional(),
  quotas: studioQuotaOverrideSchema.optional(),
});

export type UpdateStudioInput = z.infer<typeof updateStudioSchema>;

export const paginationQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  status: z.enum(['pending', 'active', 'suspended', 'archived']).optional(),
  search: z.string().trim().max(100).optional(),
});

export type PaginationQuery = z.infer<typeof paginationQuerySchema>;

// Phase 3 — Studio Team, Invitations & Custom Roles

export const phoneOptionalSchema = z.preprocess(
  (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
  z
    .string()
    .trim()
    .regex(/^\+?[0-9]{7,15}$/, 'Enter a valid mobile number (7-15 digits)')
    .optional()
);

export const createInvitationSchema = z.object({
  name: z.string().trim().min(2, 'Full name must be at least 2 characters').max(100),
  email: z.string().trim().email('Valid email is required').toLowerCase(),
  phone: phoneOptionalSchema,
  roleId: z.string().trim().min(12, 'Role selection is required'),
});

export type CreateInvitationInput = z.infer<typeof createInvitationSchema>;

export const acceptInvitationSchema = z.object({
  token: z.string().trim().min(32, 'Invitation token is required'),
  name: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().min(2).max(100).optional()
  ),
  phone: phoneOptionalSchema,
  password: z.string().min(10, 'Password must be at least 10 characters').max(128),
});

export type AcceptInvitationInput = z.infer<typeof acceptInvitationSchema>;

export const teamQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(100).optional(),
  roleId: z.string().trim().optional(),
  status: z.enum(['invited', 'active', 'suspended', 'removed']).optional(),
});

export type TeamQuery = z.infer<typeof teamQuerySchema>;

export const updateTeamMemberSchema = z.object({
  name: z.string().trim().min(2).max(100).optional(),
  phone: phoneOptionalSchema,
  avatarUrl: z.preprocess(
    (val) => (typeof val === 'string' && val.trim() === '' ? undefined : val),
    z.string().trim().url('Valid image URL required').max(500).optional()
  ),
});

export type UpdateTeamMemberInput = z.infer<typeof updateTeamMemberSchema>;

export const assignMemberRoleSchema = z.object({
  roleId: z.string().trim().min(12, 'Role ID is required'),
});

export type AssignMemberRoleInput = z.infer<typeof assignMemberRoleSchema>;

export const createRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(64),
  description: z.string().trim().max(300).optional(),
  requiresEventAssignment: z.boolean().optional(),
  cloneFromRoleId: z.string().trim().optional(),
  permissions: z.array(z.string().min(1)).default([]),
});

export type CreateRoleInput = z.infer<typeof createRoleSchema>;

export const updateRoleSchema = z.object({
  name: z.string().trim().min(2, 'Role name must be at least 2 characters').max(64).optional(),
  description: z.string().trim().max(300).optional(),
  requiresEventAssignment: z.boolean().optional(),
  permissions: z.array(z.string().min(1)).optional(),
});

export type UpdateRoleInput = z.infer<typeof updateRoleSchema>;

export const roleQuerySchema = z.object({
  search: z.string().trim().max(100).optional(),
  type: z.enum(['all', 'system', 'custom']).optional().default('all'),
});

export type RoleQuery = z.infer<typeof roleQuerySchema>;

// Phase 4 — Events, Sub-Events, Assignments & QR Access Links

export const builtInEventTypeSchema = z.enum([
  'wedding',
  'engagement',
  'haldi',
  'mehendi',
  'sangeet',
  'reception',
  'birthday_party',
  'corporate_event',
  'college_festival',
  'school_event',
  'graduation',
  'conference',
  'seminar',
  'sports_event',
  'concert',
  'cultural_event',
  'religious_ceremony',
  'anniversary',
  'product_launch',
  'exhibition',
  'private_party',
  'custom',
]);

export const eventStatusSchema = z.enum([
  'draft',
  'scheduled',
  'live',
  'paused',
  'completed',
  'expired',
  'archived',
  'cancelled',
]);

export const subEventStatusSchema = z.enum([
  'draft',
  'scheduled',
  'live',
  'paused',
  'completed',
  'archived',
  'cancelled',
]);

const optionalShortString = (max: number) =>
  z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().max(max).optional()
  );

const optionalHexColor = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z
    .string()
    .trim()
    .regex(/^#[0-9A-Fa-f]{6}$/, 'Color must be a 6-digit hex code')
    .optional()
);

const optionalUrlSchema = z.preprocess(
  (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
  z.string().trim().url('Must be a valid URL').max(500).optional()
);

export const eventHostContactSchema = z.object({
  name: z.string().trim().min(1, 'Host name is required').max(120),
  roleLabel: optionalShortString(80),
  email: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().email('Valid host email required').toLowerCase().optional()
  ),
  phone: phoneOptionalSchema,
});

export const eventGalleryConfigSchema = z.object({
  approvalMode: z.enum(['auto', 'manual']).default('manual'),
  guestAccessMode: z.enum(['selfie_only', 'non_biometric', 'hybrid', 'host_only']).default('hybrid'),
  selfieRequired: z.boolean().default(false),
  guestUploadEnabled: z.boolean().default(false),
  aiDiscoveryEnabled: z.boolean().default(true),
  watermarkEnabled: z.boolean().default(false),
  watermarkText: optionalShortString(80),
});

export const eventDownloadConfigSchema = z.object({
  originalPhotoAllowed: z.boolean().default(false),
  compressedPhotoAllowed: z.boolean().default(true),
  videoAllowed: z.boolean().default(true),
  clipAllowed: z.boolean().default(true),
  bulkZipAllowed: z.boolean().default(true),
  maxZipItems: z.coerce.number().int().min(1).max(1000).default(100),
  watermarkOnFreeDownloads: z.boolean().default(false),
});

export const eventRetentionConfigSchema = z.object({
  inheritStudioPolicy: z.boolean().default(true),
  originalPhotoDays: z.coerce.number().int().min(1).max(365).default(7),
  compressedPhotoDays: z.coerce.number().int().min(1).max(365).default(15),
  videoDays: z.coerce.number().int().min(1).max(365).default(7),
  clipDays: z.coerce.number().int().min(1).max(365).default(7),
  zipHours: z.coerce.number().int().min(1).max(168).default(24),
  biometricDays: z.coerce.number().int().min(1).max(365).default(7),
  autoDeleteEnabled: z.boolean().default(true),
});

export const eventBrandingConfigSchema = z.object({
  primaryColor: optionalHexColor,
  accentColor: optionalHexColor,
  coverImageUrl: optionalUrlSchema,
  studioLogoUrl: optionalUrlSchema,
  welcomeMessage: optionalShortString(500),
  hostSignature: optionalShortString(120),
  customFooterNote: optionalShortString(200),
});

export const createEventSchema = z
  .object({
    title: z.string().trim().min(2, 'Event title must be at least 2 characters').max(140),
    slug: z
      .preprocess(
        (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
        z.string().trim().toLowerCase().min(2).max(96).regex(slugRegex).optional()
      ),
    eventType: builtInEventTypeSchema,
    customEventTypeLabel: optionalShortString(80),
    description: optionalShortString(2000),
    venueName: optionalShortString(160),
    venueAddress: optionalShortString(300),
    city: optionalShortString(100),
    timezone: z.string().trim().min(2).max(80).default('Asia/Kolkata'),
    startAt: z.coerce.date(),
    endAt: z.coerce.date(),
    initialStatus: z.enum(['draft', 'scheduled', 'live']).optional().default('draft'),
    hosts: z.array(eventHostContactSchema).max(20).optional().default([]),
    expectedGuestCount: z.preprocess(
      (v) => (v === '' || v === null || v === undefined ? undefined : v),
      z.coerce.number().int().min(1).max(1000000).optional()
    ),
    galleryConfig: eventGalleryConfigSchema.partial().optional(),
    downloadConfig: eventDownloadConfigSchema.partial().optional(),
    retentionConfig: eventRetentionConfigSchema.partial().optional(),
    brandingConfig: eventBrandingConfigSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.endAt < val.startAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Event end date/time must be after start date/time',
      });
    }
    if (val.eventType === 'custom' && !val.customEventTypeLabel) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customEventTypeLabel'],
        message: 'Specify a custom event type label when Custom Event is selected',
      });
    }
  });

export type CreateEventInput = z.infer<typeof createEventSchema>;

export const updateEventSchema = z
  .object({
    title: z.string().trim().min(2).max(140).optional(),
    eventType: builtInEventTypeSchema.optional(),
    customEventTypeLabel: optionalShortString(80),
    description: optionalShortString(2000),
    venueName: optionalShortString(160),
    venueAddress: optionalShortString(300),
    city: optionalShortString(100),
    timezone: z.string().trim().min(2).max(80).optional(),
    startAt: z.coerce.date().optional(),
    endAt: z.coerce.date().optional(),
    hosts: z.array(eventHostContactSchema).max(20).optional(),
    expectedGuestCount: z.preprocess(
      (v) => (v === '' || v === null ? undefined : v),
      z.coerce.number().int().min(1).max(1000000).optional()
    ),
    galleryConfig: eventGalleryConfigSchema.partial().optional(),
    downloadConfig: eventDownloadConfigSchema.partial().optional(),
    retentionConfig: eventRetentionConfigSchema.partial().optional(),
    brandingConfig: eventBrandingConfigSchema.optional(),
  })
  .superRefine((val, ctx) => {
    if (val.startAt && val.endAt && val.endAt < val.startAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Event end date/time must be after start date/time',
      });
    }
    if (val.eventType === 'custom' && val.customEventTypeLabel === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['customEventTypeLabel'],
        message: 'Specify a custom event type label when switching to Custom Event',
      });
    }
  });

export type UpdateEventInput = z.infer<typeof updateEventSchema>;

export const transitionEventStatusSchema = z.object({
  status: eventStatusSchema,
  reason: optionalShortString(300),
});

export type TransitionEventStatusInput = z.infer<typeof transitionEventStatusSchema>;

export const eventListQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  status: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    eventStatusSchema.optional()
  ),
  eventType: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    builtInEventTypeSchema.optional()
  ),
  dateFrom: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.coerce.date().optional()
  ),
  dateTo: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.coerce.date().optional()
  ),
});

export type EventListQuery = z.infer<typeof eventListQuerySchema>;

export const createSubEventSchema = z
  .object({
    title: z.string().trim().min(2, 'Sub-event title must be at least 2 characters').max(120),
    description: optionalShortString(1000),
    subEventType: optionalShortString(80),
    location: optionalShortString(200),
    startAt: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
    endAt: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    status: subEventStatusSchema.optional().default('scheduled'),
    inheritParentSettings: z.boolean().optional().default(true),
    galleryConfigOverride: eventGalleryConfigSchema.partial().optional(),
    downloadConfigOverride: eventDownloadConfigSchema.partial().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.startAt && val.endAt && val.endAt < val.startAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Sub-event end time must be after start time',
      });
    }
  });

export type CreateSubEventInput = z.infer<typeof createSubEventSchema>;

export const updateSubEventSchema = z
  .object({
    title: z.string().trim().min(2).max(120).optional(),
    description: optionalShortString(1000),
    subEventType: optionalShortString(80),
    location: optionalShortString(200),
    startAt: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
    endAt: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
    sortOrder: z.coerce.number().int().min(0).max(1000).optional(),
    status: subEventStatusSchema.optional(),
    inheritParentSettings: z.boolean().optional(),
    galleryConfigOverride: eventGalleryConfigSchema.partial().optional(),
    downloadConfigOverride: eventDownloadConfigSchema.partial().optional(),
  })
  .superRefine((val, ctx) => {
    if (val.startAt && val.endAt && val.endAt < val.startAt) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['endAt'],
        message: 'Sub-event end time must be after start time',
      });
    }
  });

export type UpdateSubEventInput = z.infer<typeof updateSubEventSchema>;

export const reorderSubEventsSchema = z.object({
  orderedIds: z.array(z.string().trim().min(12)).min(1).max(200),
});

export type ReorderSubEventsInput = z.infer<typeof reorderSubEventsSchema>;

export const createEventAssignmentSchema = z.object({
  userId: z.string().trim().min(12, 'Team member is required'),
  subEventId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  assignmentRole: z
    .enum(['lead_photographer', 'photographer', 'videographer', 'editor', 'event_coordinator', 'viewer'])
    .default('photographer'),
  notes: optionalShortString(300),
});

export type CreateEventAssignmentInput = z.infer<typeof createEventAssignmentSchema>;

export const updateEventAssignmentSchema = z.object({
  subEventId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().min(12).nullable().optional()
  ),
  assignmentRole: z
    .enum(['lead_photographer', 'photographer', 'videographer', 'editor', 'event_coordinator', 'viewer'])
    .optional(),
  notes: optionalShortString(300),
});

export type UpdateEventAssignmentInput = z.infer<typeof updateEventAssignmentSchema>;

export const createEventQrLinkSchema = z.object({
  linkType: z.enum(['event_guest_qr', 'sub_event_guest_qr']).default('event_guest_qr'),
  subEventId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  label: z.string().trim().min(2, 'Label must be at least 2 characters').max(120),
  expiresAt: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
});

export type CreateEventQrLinkInput = z.infer<typeof createEventQrLinkSchema>;

export const posterQuerySchema = z.object({
  format: z.enum(['a4', 'a5']).optional().default('a4'),
  locale: z.enum(['en', 'te', 'hi']).optional().default('en'),
});

export type PosterQuery = z.infer<typeof posterQuerySchema>;

export const adminEventsQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
  studioId: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  status: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    eventStatusSchema.optional()
  ),
  eventType: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    builtInEventTypeSchema.optional()
  ),
});

export type AdminEventsQuery = z.infer<typeof adminEventsQuerySchema>;

// Phase 5 — Media Management, Upload Sessions & Storage Monitoring

export const uploadSourceSchema = z.enum([
  'web_manual',
  'mobile_manual',
  'desktop_folder_watch',
  'desktop_usb_tether',
  'desktop_ftp',
  'desktop_sd_import',
  'desktop_manual',
  'future_camera_sdk',
]);

export const mediaTypeSchema = z.enum(['photo', 'video']);

export const initializeUploadSchema = z.object({
  eventId: z.string().trim().min(12, 'Event ID is required'),
  subEventId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  mediaId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  targetVariantType: z.enum(['source_copy', 'optimized_preview']).default('source_copy'),
  uploadSource: uploadSourceSchema.default('web_manual'),
  deviceId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(6).max(128).optional()
  ),
  mediaType: mediaTypeSchema,
  originalFilename: z.string().trim().min(1, 'Filename is required').max(255),
  declaredMimeType: z.string().trim().min(3).max(120),
  declaredSizeBytes: z.coerce.number().int().positive('File size must be > 0'),
  expectedSha256: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-f0-9]{64}$/, 'SHA-256 must be 64 hex characters')
      .optional()
  ),
  idempotencyKey: z.string().trim().min(8).max(128),
  capturedAt: z.preprocess((v) => (v === '' ? undefined : v), z.coerce.date().optional()),
  multipart: z.boolean().optional().default(false),
});

export type InitializeUploadInput = z.infer<typeof initializeUploadSchema>;

export const completeUploadSchema = z.object({
  clientSha256: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z
      .string()
      .trim()
      .toLowerCase()
      .regex(/^[a-f0-9]{64}$/)
      .optional()
  ),
  parts: z
    .array(
      z.object({
        partNumber: z.number().int().min(1).max(10000),
        etag: z.string().trim().min(1),
      })
    )
    .optional(),
});

export type CompleteUploadInput = z.infer<typeof completeUploadSchema>;

export const listEventMediaQuerySchema = z.object({
  cursor: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  limit: z.coerce.number().int().min(1).max(60).default(24),
  tab: z
    .enum(['all', 'photos', 'videos', 'processing', 'failed', 'unpublished', 'expired'])
    .optional()
    .default('all'),
  mediaType: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    mediaTypeSchema.optional()
  ),
  subEventId: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  uploadedByMembershipId: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  processingStatus: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    z
      .enum(['pending', 'validating', 'processing', 'ready', 'partially_ready', 'failed', 'unsupported'])
      .optional()
  ),
  search: z.string().trim().max(120).optional(),
  sortBy: z.enum(['uploadedAt', 'capturedAt']).optional().default('uploadedAt'),
  sortDir: z.enum(['desc', 'asc']).optional().default('desc'),
});

export type ListEventMediaQuery = z.infer<typeof listEventMediaQuerySchema>;

export const updateMediaMetadataSchema = z.object({
  subEventId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().min(12).nullable().optional()
  ),
  originalFilename: z.string().trim().min(1).max(255).optional(),
});

export type UpdateMediaMetadataInput = z.infer<typeof updateMediaMetadataSchema>;

export const bulkMediaActionSchema = z
  .object({
    action: z.enum(['move_sub_event', 'retry_processing', 'unpublish', 'delete_copy']),
    mediaIds: z.array(z.string().trim().min(12)).min(1).max(50),
    subEventId: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
      z.string().trim().min(12).nullable().optional()
    ),
  })
  .superRefine((val, ctx) => {
    if (val.action === 'move_sub_event' && val.subEventId === undefined) {
      ctx.addIssue({
        code: z.ZodIssueCode.custom,
        path: ['subEventId'],
        message: 'Target subEventId (or null for event root) is required for move_sub_event',
      });
    }
  });

export type BulkMediaActionInput = z.infer<typeof bulkMediaActionSchema>;

export const mediaAccessRequestSchema = z.object({
  variantType: z
    .enum([
      'source_copy',
      'optimized_preview',
      'thumbnail',
      'video_poster',
      'video_proxy',
      'watermarked_preview',
      'approved_full_resolution_deliverable',
      'future_personalized_clip',
    ])
    .optional()
    .default('optimized_preview'),
  disposition: z.enum(['inline', 'attachment']).optional().default('inline'),
});

export type MediaAccessRequestInput = z.infer<typeof mediaAccessRequestSchema>;

export const adminStorageQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(120).optional(),
});

export type AdminStorageQuery = z.infer<typeof adminStorageQuerySchema>;

// Phase 6 — Desktop Auto Sync Device Schemas

export const devicePlatformSchema = z.enum(['win32', 'darwin', 'linux', 'unknown']);
export const deviceStatusSchema = z.enum(['active', 'offline', 'suspended', 'revoked']);

export const devicePairSchema = z.object({
  email: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().email().toLowerCase().optional()
  ),
  password: z.string().min(1).max(200).optional(),
  studioId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
  studioSlug: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
    z.string().trim().toLowerCase().min(2).max(96).optional()
  ),
  deviceName: z.string().trim().min(2, 'Device name is required').max(120),
  platform: devicePlatformSchema.default('unknown'),
  osVersion: optionalShortString(80),
  appVersion: z.string().trim().min(1).max(40).default('0.1.0'),
  deviceFingerprintHash: optionalShortString(128),
  existingDeviceId: optionalShortString(128),
});

export type DevicePairInput = z.infer<typeof devicePairSchema>;

export const deviceRegisterSchema = z.object({
  deviceName: z.string().trim().min(2, 'Device name is required').max(120),
  platform: devicePlatformSchema.default('unknown'),
  osVersion: optionalShortString(80),
  appVersion: z.string().trim().min(1).max(40).default('0.1.0'),
  deviceFingerprintHash: optionalShortString(128),
  existingDeviceId: optionalShortString(128),
});

export type DeviceRegisterInput = z.infer<typeof deviceRegisterSchema>;

export const deviceRefreshSchema = z.object({
  refreshToken: z.string().min(20),
  deviceId: z.string().trim().min(6).max(128),
});

export type DeviceRefreshInput = z.infer<typeof deviceRefreshSchema>;

export const deviceHeartbeatSchema = z.object({
  deviceId: z.string().trim().min(6).max(128).optional(),
  appVersion: optionalShortString(40),
  osVersion: optionalShortString(80),
  activeEventId: z.preprocess(
    (v) => (typeof v === 'string' && v.trim() === '' ? null : v),
    z.string().trim().min(12).nullable().optional()
  ),
  pendingUploadCount: z.coerce.number().int().min(0).max(1000000).optional().default(0),
});

export type DeviceHeartbeatInput = z.infer<typeof deviceHeartbeatSchema>;

export const deviceLogoutSchema = z.object({
  refreshToken: z.string().min(20).optional(),
  deviceId: z.string().trim().min(6).max(128).optional(),
});

export type DeviceLogoutInput = z.infer<typeof deviceLogoutSchema>;

export const updateDeviceSchema = z.object({
  deviceName: z.string().trim().min(2, 'Device name must be at least 2 characters').max(120),
});

export type UpdateDeviceInput = z.infer<typeof updateDeviceSchema>;

export const revokeDeviceSchema = z.object({
  reason: optionalShortString(300),
});

export type RevokeDeviceInput = z.infer<typeof revokeDeviceSchema>;

export const listDevicesQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(25),
  status: z.preprocess(
    (v) => (v === '' || v === 'all' ? undefined : v),
    deviceStatusSchema.optional()
  ),
  search: z.string().trim().max(120).optional(),
  studioId: z.preprocess(
    (v) => (v === '' ? undefined : v),
    z.string().trim().min(12).optional()
  ),
});

export type ListDevicesQuery = z.infer<typeof listDevicesQuerySchema>;

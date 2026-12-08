import { z } from 'zod';
import type {
  BuiltInEventType,
  EventStatus,
  FormatCompatibilityEntry,
  PlatformBrandingConfig,
  RetentionPolicyConfig,
  StudioQuotaLimits,
} from '@spotmypic/shared-types';

export function buildLogoSvg(primaryColor: string, accentColor: string): string {
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 40 40" fill="none"><rect width="40" height="40" rx="10" fill="${primaryColor}"/><circle cx="20" cy="20" r="9" stroke="${accentColor}" stroke-width="2.5"/><circle cx="20" cy="20" r="4" fill="${accentColor}"/><circle cx="30" cy="10" r="2.2" fill="#FFFFFF"/></svg>`;
}

export function buildFaviconDataUri(primaryColor: string, accentColor: string): string {
  const svg = buildLogoSvg(primaryColor, accentColor);
  return `data:image/svg+xml,${encodeURIComponent(svg)}`;
}

export const DEFAULT_BRANDING: PlatformBrandingConfig = {
  platformName: 'LuminaSync',
  tagline: 'Real-Time Event Media Distribution',
  primaryColor: '#0F172A',
  secondaryColor: '#1E293B',
  accentColor: '#D97706',
  supportEmail: 'support@luminasync.local',
  logoSvg: buildLogoSvg('#0F172A', '#D97706'),
  faviconDataUri: buildFaviconDataUri('#0F172A', '#D97706'),
};

export function getBrandingFromEnv(
  env: Record<string, string | undefined>
): PlatformBrandingConfig {
  const primaryColor = env.PLATFORM_PRIMARY_COLOR || DEFAULT_BRANDING.primaryColor;
  const secondaryColor = env.PLATFORM_SECONDARY_COLOR || DEFAULT_BRANDING.secondaryColor;
  const accentColor = env.PLATFORM_ACCENT_COLOR || DEFAULT_BRANDING.accentColor;

  return {
    platformName: env.PLATFORM_NAME || DEFAULT_BRANDING.platformName,
    tagline: env.PLATFORM_TAGLINE || DEFAULT_BRANDING.tagline,
    primaryColor,
    secondaryColor,
    accentColor,
    supportEmail: env.PLATFORM_SUPPORT_EMAIL || DEFAULT_BRANDING.supportEmail,
    logoSvg: buildLogoSvg(primaryColor, accentColor),
    faviconDataUri: buildFaviconDataUri(primaryColor, accentColor),
  };
}

export const DEFAULT_STUDIO_QUOTAS: StudioQuotaLimits = {
  maxStorageBytes: 10 * 1024 * 1024 * 1024, // 10 GB starter quota
  maxEvents: 25,
  maxTeamMembers: 15,
  maxAiOpsMonthly: 10000,
  maxVideoMinutesMonthly: 120,
  maxDownloadBytesMonthly: 50 * 1024 * 1024 * 1024, // 50 GB
  maxRetentionDays: 30,
  maxDevices: 10,
};

export const DEFAULT_RETENTION_POLICY: RetentionPolicyConfig = {
  originalPhotoDays: 7,
  compressedPhotoDays: 15,
  videoDays: 7,
  clipDays: 7,
  zipHours: 24,
  biometricDays: 7,
};

export const DEFAULT_STUDIO_FEATURES: readonly string[] = [
  'events.multi_subevent',
  'qr.custom_poster',
  'gallery.watermarks',
  'gallery.host_access',
  'discovery.non_biometric',
  'discovery.ai_photo',
  'notifications.in_app',
];

export const BUILT_IN_EVENT_TYPES: readonly { key: BuiltInEventType; label: string }[] = [
  { key: 'wedding', label: 'Wedding' },
  { key: 'engagement', label: 'Engagement' },
  { key: 'haldi', label: 'Haldi' },
  { key: 'mehendi', label: 'Mehendi' },
  { key: 'sangeet', label: 'Sangeet' },
  { key: 'reception', label: 'Reception' },
  { key: 'birthday_party', label: 'Birthday Party' },
  { key: 'corporate_event', label: 'Corporate Event' },
  { key: 'college_festival', label: 'College Festival' },
  { key: 'school_event', label: 'School Function' },
  { key: 'graduation', label: 'Graduation' },
  { key: 'conference', label: 'Conference' },
  { key: 'seminar', label: 'Seminar' },
  { key: 'sports_event', label: 'Sports Event' },
  { key: 'concert', label: 'Concert' },
  { key: 'cultural_event', label: 'Cultural Event' },
  { key: 'religious_ceremony', label: 'Religious Ceremony' },
  { key: 'anniversary', label: 'Anniversary Celebration' },
  { key: 'product_launch', label: 'Product Launch' },
  { key: 'exhibition', label: 'Exhibition' },
  { key: 'private_party', label: 'Private Party' },
  { key: 'custom', label: 'Custom Event' },
];

export const EVENT_STATUS_TRANSITIONS: Record<EventStatus, readonly EventStatus[]> = {
  draft: ['scheduled', 'live', 'cancelled'],
  scheduled: ['draft', 'live', 'paused', 'cancelled'],
  live: ['paused', 'completed', 'cancelled'],
  paused: ['live', 'completed', 'cancelled'],
  completed: ['expired', 'archived'],
  expired: ['archived', 'completed'],
  archived: ['completed'],
  cancelled: ['draft', 'archived'],
};

export function isValidEventStatusTransition(from: EventStatus, to: EventStatus): boolean {
  if (from === to) return false;
  return EVENT_STATUS_TRANSITIONS[from]?.includes(to) ?? false;
}

export const MEDIA_FORMAT_COMPATIBILITY_MATRIX: readonly FormatCompatibilityEntry[] = [
  {
    key: 'jpeg',
    mediaType: 'photo',
    category: 'raster_image',
    extensions: ['.jpg', '.jpeg'],
    mimeTypes: ['image/jpeg'],
    phase5Status: 'supported',
    notes: 'Full Sharp decoding, EXIF orientation normalization, thumbnail & 2048px preview generation.',
  },
  {
    key: 'png',
    mediaType: 'photo',
    category: 'raster_image',
    extensions: ['.png'],
    mimeTypes: ['image/png'],
    phase5Status: 'supported',
    notes: 'Full Sharp decoding and JPEG derivative generation.',
  },
  {
    key: 'webp',
    mediaType: 'photo',
    category: 'raster_image',
    extensions: ['.webp'],
    mimeTypes: ['image/webp'],
    phase5Status: 'supported',
    notes: 'Full Sharp decoding and thumbnail/preview generation.',
  },
  {
    key: 'tiff',
    mediaType: 'photo',
    category: 'raster_image',
    extensions: ['.tif', '.tiff'],
    mimeTypes: ['image/tiff'],
    phase5Status: 'supported',
    notes: 'Decoded via Sharp/libvips when TIFF compression codec is supported.',
  },
  {
    key: 'heic',
    mediaType: 'photo',
    category: 'raster_image',
    extensions: ['.heic', '.heif'],
    mimeTypes: ['image/heic', 'image/heif'],
    phase5Status: 'partial_or_binary_dependent',
    notes: 'Requires libheif support in host libvips; fails with clear unsupported code if decoder lacks HEVC.',
  },
  {
    key: 'camera_raw',
    mediaType: 'photo',
    category: 'camera_raw',
    extensions: ['.cr2', '.cr3', '.nef', '.arw', '.dng', '.raf'],
    mimeTypes: ['image/x-canon-cr2', 'image/x-nikon-nef', 'image/x-sony-arw', 'image/x-adobe-dng', 'application/octet-stream'],
    phase5Status: 'preservation_contract',
    notes: 'Preserved as private source copy when permitted; full RAW decoding deferred until licensed RAW decoder/desktop helper (Phase 6).',
  },
  {
    key: 'mp4',
    mediaType: 'video',
    category: 'video',
    extensions: ['.mp4', '.m4v'],
    mimeTypes: ['video/mp4'],
    phase5Status: 'supported',
    notes: 'ISO BMFF validation built in; full codec inspection & poster extraction via FFprobe/FFmpeg when present.',
  },
  {
    key: 'mov',
    mediaType: 'video',
    category: 'video',
    extensions: ['.mov'],
    mimeTypes: ['video/quicktime'],
    phase5Status: 'supported',
    notes: 'QuickTime atom validation built in; playback depends on H.264/AAC codec compatibility.',
  },
  {
    key: 'webm',
    mediaType: 'video',
    category: 'video',
    extensions: ['.webm'],
    mimeTypes: ['video/webm'],
    phase5Status: 'supported',
    notes: 'EBML/WebM signature validated; browser-playable for VP8/VP9/AV1.',
  },
  {
    key: 'pro_containers',
    mediaType: 'video',
    category: 'video',
    extensions: ['.mxf', '.mts', '.avi'],
    mimeTypes: ['application/mxf', 'video/mp2t', 'video/x-msvideo'],
    phase5Status: 'partial_or_binary_dependent',
    notes: 'Preserved as source copy only when FFprobe verifies container; browser proxy transcoding belongs to Phase 10.',
  },
];

const hexColorRegex = /^#[0-9A-Fa-f]{6}$/;

export const apiEnvSchema = z
  .object({
    NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
    PORT: z.coerce.number().int().min(1).max(65535).default(4000),
    WEB_ORIGIN: z.string().min(1).default('http://localhost:5173'),
    PUBLIC_APP_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().url().optional()
    ),
    DEV_LAN_PUBLIC_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().url().optional()
    ),
    MONGODB_URI: z.string().min(1).default('mongodb://127.0.0.1:27017/spotmypic_dev'),
    JWT_ACCESS_SECRET: z.string().min(32),
    JWT_REFRESH_SECRET: z.string().min(32),
    JWT_ACCESS_EXPIRES_IN: z.string().default('15m'),
    JWT_REFRESH_EXPIRES_IN: z.string().default('7d'),
    PLATFORM_NAME: z.string().min(1).default('LuminaSync'),
    PLATFORM_TAGLINE: z.string().min(1).default('Real-Time Event Media Distribution'),
    PLATFORM_PRIMARY_COLOR: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().regex(hexColorRegex).default('#0F172A')
    ),
    PLATFORM_SECONDARY_COLOR: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().regex(hexColorRegex).default('#1E293B')
    ),
    PLATFORM_ACCENT_COLOR: z.preprocess(
      (v) => (v === '' ? undefined : v),
      z.string().regex(hexColorRegex).default('#D97706')
    ),
    PLATFORM_SUPPORT_EMAIL: z.string().email().default('support@luminasync.local'),
    STORAGE_PROVIDER: z.enum(['local', 's3']).default('local'),
    AI_PROVIDER: z.enum(['mock', 'rekognition', 'self_hosted']).default('mock'),
    OTP_PROVIDER: z.enum(['mock', 'sms_india', 'whatsapp']).default('mock'),
    QUEUE_PROVIDER: z.enum(['local', 'sqs']).default('local'),
    LOCAL_STORAGE_ROOT: z.string().default('./.local-storage'),
    AWS_REGION: z.string().trim().default('ap-south-1'),
    AWS_S3_BUCKET: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().optional()
    ),
    AWS_S3_ENDPOINT: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().url().optional()
    ),
    AWS_S3_FORCE_PATH_STYLE: z.coerce.boolean().default(false),
    AWS_SQS_QUEUE_URL: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().url().optional()
    ),
    MEDIA_MAX_IMAGE_BYTES: z.coerce.number().int().positive().default(50 * 1024 * 1024),
    MEDIA_MAX_VIDEO_BYTES: z.coerce.number().int().positive().default(1024 * 1024 * 1024),
    MEDIA_MAX_IMAGE_PIXELS: z.coerce.number().int().positive().default(120_000_000),
    MEDIA_MAX_IMAGE_DIM: z.coerce.number().int().positive().default(16000),
    MEDIA_MAX_VIDEO_SECONDS: z.coerce.number().int().positive().default(7200),
    MEDIA_UPLOAD_SESSION_TTL_SECONDS: z.coerce.number().int().min(60).max(86400).default(3600),
    MEDIA_URL_TTL_SECONDS: z.coerce.number().int().min(30).max(3600).default(300),
    MEDIA_WORKER_CONCURRENCY: z.coerce.number().int().min(1).max(8).default(2),
    MEDIA_WORKER_POLL_MS: z.coerce.number().int().min(200).max(30000).default(1500),
    FFMPEG_PATH: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().optional()
    ),
    FFPROBE_PATH: z.preprocess(
      (v) => (typeof v === 'string' && v.trim() === '' ? undefined : v),
      z.string().trim().optional()
    ),
  })
  .superRefine((val, ctx) => {
    if (val.NODE_ENV === 'production') {
      if (val.STORAGE_PROVIDER === 'local') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['STORAGE_PROVIDER'],
          message: 'Production cannot use local filesystem storage adapter.',
        });
      }
      if (val.AI_PROVIDER === 'mock') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['AI_PROVIDER'],
          message: 'Production cannot use mock AI provider.',
        });
      }
      if (val.OTP_PROVIDER === 'mock') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['OTP_PROVIDER'],
          message: 'Production cannot use mock OTP provider.',
        });
      }
      if (val.QUEUE_PROVIDER === 'local') {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['QUEUE_PROVIDER'],
          message: 'Production cannot use local in-memory queue provider.',
        });
      }
      if (
        val.JWT_ACCESS_SECRET.includes('dev_only') ||
        val.JWT_REFRESH_SECRET.includes('dev_only')
      ) {
        ctx.addIssue({
          code: z.ZodIssueCode.custom,
          path: ['JWT_ACCESS_SECRET'],
          message: 'Production requires non-default JWT secrets.',
        });
      }
    }
  });

export type ApiEnvConfig = z.infer<typeof apiEnvSchema>;

export function parseApiEnv(rawEnv: Record<string, string | undefined>): ApiEnvConfig {
  return apiEnvSchema.parse(rawEnv);
}

export function resolvePublicEventBaseUrl(env: Pick<ApiEnvConfig, 'NODE_ENV' | 'WEB_ORIGIN' | 'PUBLIC_APP_URL' | 'DEV_LAN_PUBLIC_URL'>): string {
  if (env.PUBLIC_APP_URL) {
    return env.PUBLIC_APP_URL.replace(/\/$/, '');
  }
  if (env.NODE_ENV !== 'production' && env.DEV_LAN_PUBLIC_URL) {
    return env.DEV_LAN_PUBLIC_URL.replace(/\/$/, '');
  }
  const primaryOrigin = env.WEB_ORIGIN.split(',')[0]?.trim() || 'http://localhost:5173';
  return primaryOrigin.replace(/\/$/, '');
}

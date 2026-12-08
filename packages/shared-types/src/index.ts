export type ActorType = 'platform_admin' | 'studio_user' | 'guest' | 'host';

export type StudioStatus = 'pending' | 'active' | 'suspended' | 'archived';

export type MembershipStatus = 'invited' | 'active' | 'suspended' | 'removed';

export type InvitationStatus = 'pending' | 'accepted' | 'revoked' | 'expired';

export type EventStatus =
  | 'draft'
  | 'scheduled'
  | 'live'
  | 'paused'
  | 'completed'
  | 'expired'
  | 'archived'
  | 'cancelled';

export type SubEventStatus =
  | 'draft'
  | 'scheduled'
  | 'live'
  | 'paused'
  | 'completed'
  | 'archived'
  | 'cancelled';

export type BuiltInEventType =
  | 'wedding'
  | 'engagement'
  | 'haldi'
  | 'mehendi'
  | 'sangeet'
  | 'reception'
  | 'birthday_party'
  | 'corporate_event'
  | 'college_festival'
  | 'school_event'
  | 'graduation'
  | 'conference'
  | 'seminar'
  | 'sports_event'
  | 'concert'
  | 'cultural_event'
  | 'religious_ceremony'
  | 'anniversary'
  | 'product_launch'
  | 'exhibition'
  | 'private_party'
  | 'custom';

export type EventGuestAccessMode = 'selfie_only' | 'non_biometric' | 'hybrid' | 'host_only';
export type EventApprovalMode = 'auto' | 'manual';
export type EventAssignmentRole =
  | 'lead_photographer'
  | 'photographer'
  | 'videographer'
  | 'editor'
  | 'event_coordinator'
  | 'viewer';
export type EventAccessLinkType =
  | 'event_guest_qr'
  | 'sub_event_guest_qr'
  | 'photographer_pairing'
  | 'host_portal';
export type EventAccessLinkStatus = 'active' | 'revoked' | 'expired';

export type SystemRoleSlug =
  | 'master_super_admin'
  | 'platform_support'
  | 'studio_owner'
  | 'studio_admin'
  | 'event_manager'
  | 'photographer'
  | 'videographer'
  | 'editor'
  | 'media_manager'
  | 'viewer'
  | 'event_host'
  | 'guest';

export type SupportedLocale = 'en' | 'te' | 'hi';

export interface PlatformBrandingConfig {
  platformName: string;
  tagline: string;
  primaryColor: string;
  secondaryColor: string;
  accentColor: string;
  supportEmail: string;
  logoSvg: string;
  faviconDataUri: string;
}

export interface StudioQuotaLimits {
  maxStorageBytes: number;
  maxEvents: number;
  maxTeamMembers: number;
  maxAiOpsMonthly: number;
  maxVideoMinutesMonthly: number;
  maxDownloadBytesMonthly: number;
  maxRetentionDays: number;
  maxDevices: number;
}

export interface RetentionPolicyConfig {
  originalPhotoDays: number;
  compressedPhotoDays: number;
  videoDays: number;
  clipDays: number;
  zipHours: number;
  biometricDays: number;
}

export interface AuthenticatedActor {
  id: string;
  email: string;
  name: string;
  actorType: ActorType;
  studioId: string | null;
  roleSlug: string | null;
  deviceId?: string;
  requiresEventAssignment?: boolean;
  permissions: string[];
}

export interface AuthTokens {
  accessToken: string;
  refreshToken: string;
  expiresInSeconds: number;
}

export interface LoginResponseData {
  actor: AuthenticatedActor;
  tokens: AuthTokens;
}

export interface StudioSummary {
  id: string;
  name: string;
  slug: string;
  status: StudioStatus;
  ownerUserId: string;
  ownerEmail?: string;
  ownerName?: string;
  enabledFeatures: string[];
  quotas: StudioQuotaLimits;
  createdAt: string;
  updatedAt: string;
}

export type PermissionCategory =
  | 'studio'
  | 'team'
  | 'roles'
  | 'events'
  | 'subevents'
  | 'media'
  | 'gallery'
  | 'qr'
  | 'downloads'
  | 'devices'
  | 'storage'
  | 'analytics'
  | 'notifications'
  | 'guests'
  | 'audit';

export interface PermissionMetadata {
  key: string;
  category: PermissionCategory;
  description: string;
  implemented: boolean;
  plannedPhase: string;
}

export interface StudioRoleSummary {
  id: string;
  studioId: string;
  name: string;
  slug: string;
  description?: string;
  isSystem: boolean;
  isProtected: boolean;
  requiresEventAssignment: boolean;
  permissions: string[];
  assignedMemberCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface TeamMemberSummary {
  id: string; // StudioMembership ID
  userId: string;
  studioId: string;
  name: string;
  email: string;
  phone?: string;
  avatarUrl?: string;
  roleId: string;
  roleSlug: string;
  roleName: string;
  status: MembershipStatus;
  invitationStatus: InvitationStatus | 'accepted';
  createdByName?: string;
  lastLoginAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamInvitationSummary {
  id: string;
  studioId: string;
  name: string;
  email: string;
  phone?: string;
  roleId: string;
  roleSlug: string;
  roleName: string;
  status: InvitationStatus;
  expiresAt: string;
  invitedByName?: string;
  createdAt: string;
  updatedAt: string;
}

export interface TeamUsageSummary {
  activeCount: number;
  invitedCount: number;
  suspendedCount: number;
  removedCount: number;
  occupiedSeats: number;
  maxTeamMembers: number;
  remainingSeats: number;
}

export interface MemberActivityEntry {
  id: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  outcome: 'success' | 'denied' | 'error';
  actorName?: string;
  metadata?: Record<string, unknown>;
  createdAt: string;
}

// Phase 4 — Events, Sub-Events, Assignments & QR Types

export interface EventHostContact {
  name: string;
  roleLabel?: string;
  email?: string;
  phone?: string;
}

export interface EventGalleryConfig {
  approvalMode: EventApprovalMode;
  guestAccessMode: EventGuestAccessMode;
  selfieRequired: boolean;
  guestUploadEnabled: boolean;
  aiDiscoveryEnabled: boolean;
  watermarkEnabled: boolean;
  watermarkText?: string;
}

export interface EventDownloadConfig {
  originalPhotoAllowed: boolean;
  compressedPhotoAllowed: boolean;
  videoAllowed: boolean;
  clipAllowed: boolean;
  bulkZipAllowed: boolean;
  maxZipItems: number;
  watermarkOnFreeDownloads: boolean;
}

export interface EventRetentionConfig {
  inheritStudioPolicy: boolean;
  originalPhotoDays: number;
  compressedPhotoDays: number;
  videoDays: number;
  clipDays: number;
  zipHours: number;
  biometricDays: number;
  autoDeleteEnabled: boolean;
}

export interface EventBrandingConfig {
  primaryColor?: string;
  accentColor?: string;
  coverImageUrl?: string;
  studioLogoUrl?: string;
  welcomeMessage?: string;
  hostSignature?: string;
  customFooterNote?: string;
}

export interface EventSummary {
  id: string;
  studioId: string;
  studioName?: string;
  studioSlug?: string;
  title: string;
  slug: string;
  eventType: BuiltInEventType;
  customEventTypeLabel?: string;
  description?: string;
  venueName?: string;
  venueAddress?: string;
  city?: string;
  timezone: string;
  startAt: string;
  endAt: string;
  status: EventStatus;
  hosts: EventHostContact[];
  expectedGuestCount?: number;
  galleryConfig: EventGalleryConfig;
  downloadConfig: EventDownloadConfig;
  retentionConfig: EventRetentionConfig;
  brandingConfig: EventBrandingConfig;
  subEventCount: number;
  assignedTeamCount: number;
  activeQrCount: number;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
  archivedAt?: string;
  cancelledAt?: string;
}

export interface SubEventSummary {
  id: string;
  studioId: string;
  eventId: string;
  title: string;
  slug: string;
  description?: string;
  subEventType?: string;
  location?: string;
  startAt?: string;
  endAt?: string;
  sortOrder: number;
  status: SubEventStatus;
  inheritParentSettings: boolean;
  galleryConfigOverride?: Partial<EventGalleryConfig>;
  downloadConfigOverride?: Partial<EventDownloadConfig>;
  assignedTeamCount: number;
  activeQrCount: number;
  createdAt: string;
  updatedAt: string;
}

export interface EventAssignmentSummary {
  id: string;
  studioId: string;
  eventId: string;
  subEventId?: string;
  subEventTitle?: string;
  userId: string;
  membershipId: string;
  userName: string;
  userEmail: string;
  roleId: string;
  roleSlug: string;
  roleName: string;
  assignmentRole: EventAssignmentRole;
  notes?: string;
  assignedByUserId: string;
  assignedByName?: string;
  status: 'active' | 'removed';
  createdAt: string;
  updatedAt: string;
}

export interface EventAccessLinkSummary {
  id: string;
  studioId: string;
  eventId: string;
  subEventId?: string;
  subEventTitle?: string;
  linkType: EventAccessLinkType;
  label: string;
  token: string;
  targetUrl: string;
  status: EventAccessLinkStatus;
  expiresAt?: string;
  scanCount: number;
  lastScannedAt?: string;
  revokedAt?: string;
  revokedReason?: string;
  createdByUserId: string;
  createdAt: string;
  updatedAt: string;
}

export interface EventStatusHistoryEntry {
  id: string;
  studioId: string;
  eventId: string;
  fromStatus?: EventStatus;
  toStatus: EventStatus;
  reason?: string;
  changedByUserId: string;
  changedByName?: string;
  createdAt: string;
}

export interface EventUsageSummary {
  activeNonArchivedEvents: number;
  archivedEvents: number;
  cancelledEvents: number;
  totalEvents: number;
  maxEvents: number;
  remainingEventSlots: number;
}

export interface PublicEventLandingDto {
  linkStatus: 'valid' | 'revoked' | 'expired' | 'not_found' | 'studio_suspended';
  platformName: string;
  studioName?: string;
  studioBranding?: {
    primaryColor: string;
    accentColor: string;
    studioLogoUrl?: string;
  };
  eventId?: string;
  eventTitle?: string;
  eventType?: BuiltInEventType;
  customEventTypeLabel?: string;
  eventStatus?: EventStatus;
  description?: string;
  venueName?: string;
  city?: string;
  timezone?: string;
  startAt?: string;
  endAt?: string;
  hostsDisplayNames?: string[];
  subEvent?: {
    id: string;
    title: string;
    location?: string;
    startAt?: string;
    endAt?: string;
    status: SubEventStatus;
  };
  brandingConfig?: {
    primaryColor?: string;
    accentColor?: string;
    coverImageUrl?: string;
    welcomeMessage?: string;
    hostSignature?: string;
    customFooterNote?: string;
  };
  accessCapabilities?: {
    guestAccessMode: EventGuestAccessMode;
    selfieRequired: boolean;
    galleryAvailable: boolean;
    statusNotice: string;
    aiDiscoveryPlannedPhase: string;
    otpLoginPlannedPhase: string;
  };
}

export interface AdminEventMonitorItem {
  id: string;
  studioId: string;
  studioName: string;
  studioSlug: string;
  studioStatus: StudioStatus;
  title: string;
  slug: string;
  eventType: BuiltInEventType;
  customEventTypeLabel?: string;
  status: EventStatus;
  city?: string;
  startAt: string;
  endAt: string;
  subEventCount: number;
  assignedTeamCount: number;
  activeQrCount: number;
  studioUsedEvents: number;
  studioMaxEvents: number;
  createdAt: string;
}

export interface AdminEventMonitorSummary {
  totalEvents: number;
  byStatus: Record<string, number>;
  totalSubEvents: number;
  totalActiveQrLinks: number;
  studiosWithEvents: number;
}

// Phase 5 — Media Management, Storage Providers, Uploads & Derivatives

export type StorageProviderName = 'local' | 's3';

export type UploadSource =
  | 'web_manual'
  | 'mobile_manual'
  | 'desktop_folder_watch'
  | 'desktop_usb_tether'
  | 'desktop_ftp'
  | 'desktop_sd_import'
  | 'desktop_manual'
  | 'future_camera_sdk';

export type MediaType = 'photo' | 'video';

export type MediaUploadStatus =
  | 'pending'
  | 'uploading'
  | 'uploaded'
  | 'failed'
  | 'cancelled'
  | 'expired';

export type MediaProcessingStatus =
  | 'pending'
  | 'validating'
  | 'processing'
  | 'ready'
  | 'partially_ready'
  | 'failed'
  | 'unsupported';

export type MediaPublicationStatus =
  | 'private'
  | 'pending_eligibility'
  | 'eligible'
  | 'published'
  | 'unpublished'
  | 'expired';

export type MediaAiStatus =
  | 'not_requested'
  | 'awaiting_eligibility'
  | 'queued'
  | 'processing'
  | 'completed'
  | 'failed';

export type MediaVariantType =
  | 'source_copy'
  | 'optimized_preview'
  | 'thumbnail'
  | 'video_poster'
  | 'video_proxy'
  | 'watermarked_preview'
  | 'approved_full_resolution_deliverable'
  | 'future_personalized_clip';

export type MediaVariantStatus =
  | 'pending'
  | 'ready'
  | 'failed'
  | 'pending_deletion'
  | 'deleted'
  | 'expired';

export type UploadSessionStatus =
  | 'initialized'
  | 'uploading'
  | 'completed'
  | 'failed'
  | 'aborted'
  | 'expired';

export type ProcessingJobStatus =
  | 'queued'
  | 'leased'
  | 'completed'
  | 'failed'
  | 'dead_letter'
  | 'cancelled';

export type ProcessingJobType = 'validate_media' | 'process_image' | 'process_video';

export type MediaStatusEventName =
  | 'upload.started'
  | 'upload.progress'
  | 'upload.completed'
  | 'upload.failed'
  | 'media.processing'
  | 'media.ready'
  | 'media.failed'
  | 'media.deleted'
  | 'storage.quota.updated';

export interface MediaVariantSummary {
  id: string;
  mediaId: string;
  variantType: MediaVariantType;
  storageProvider: StorageProviderName;
  mimeType: string;
  fileSizeBytes: number;
  width?: number;
  height?: number;
  durationSec?: number;
  checksumSha256?: string;
  posterSource?: 'ffmpeg_frame' | 'placeholder_svg';
  status: MediaVariantStatus;
  expiresAt: string;
  deletedAt?: string;
  createdAt: string;
}

export interface MediaItemSummary {
  id: string;
  studioId: string;
  eventId: string;
  subEventId?: string;
  subEventTitle?: string;
  uploadedByMembershipId: string;
  uploadedByName?: string;
  deviceId?: string;
  uploadSource: UploadSource;
  mediaType: MediaType;
  originalFilename: string;
  detectedMimeType: string;
  fileExtension: string;
  fileSizeBytes: number;
  sha256Checksum?: string;
  capturedAt?: string;
  uploadedAt?: string;
  width?: number;
  height?: number;
  durationSec?: number;
  frameRate?: number;
  videoCodec?: string;
  audioCodec?: string;
  browserPlayable?: boolean;
  requiresProxyTranscode?: boolean;
  orientation?: number;
  uploadStatus: MediaUploadStatus;
  processingStatus: MediaProcessingStatus;
  publicationStatus: MediaPublicationStatus;
  aiStatus: MediaAiStatus;
  duplicateOfMediaId?: string;
  processingErrorCode?: string;
  processingErrorMessage?: string;
  expiresAt: string;
  variants: MediaVariantSummary[];
  thumbnailAccessUrl?: string;
  previewAccessUrl?: string;
  createdAt: string;
  updatedAt: string;
}

export interface UploadSessionInitResult {
  uploadId: string;
  mediaId: string;
  studioId: string;
  eventId: string;
  targetVariantType: 'source_copy' | 'optimized_preview';
  storageProvider: StorageProviderName;
  objectKey: string;
  method: 'PUT' | 'POST';
  uploadUrl: string;
  multipart: boolean;
  multipartUploadId?: string;
  partSizeBytes?: number;
  requiredHeaders: Record<string, string>;
  reservedBytes: number;
  expiresAt: string;
  duplicateDetected: boolean;
  existingMediaId?: string;
  idempotentReplay: boolean;
}

export interface UploadSessionStatusSummary {
  uploadId: string;
  mediaId: string;
  eventId: string;
  targetVariantType: 'source_copy' | 'optimized_preview';
  status: UploadSessionStatus;
  expectedSizeBytes: number;
  reservedBytes: number;
  multipart: boolean;
  uploadedPartsCount: number;
  expiresAt: string;
  completedAt?: string;
}

export interface EventMediaSummary {
  totalMedia: number;
  totalPhotographs: number;
  totalVideos: number;
  uploadedCount: number;
  processingCount: number;
  readyCount: number;
  failedCount: number;
  unpublishedCount: number;
  expiredCount: number;
  usedStorageBytes: number;
  reservedStorageBytes: number;
  maxStorageBytes: number;
  availableStorageBytes: number;
}

export interface StorageUsageSummary {
  storageProvider: StorageProviderName;
  maxStorageBytes: number;
  usedStorageBytes: number;
  reservedStorageBytes: number;
  availableStorageBytes: number;
  sourceCopyBytes: number;
  previewBytes: number;
  thumbnailBytes: number;
  videoBytes: number;
  processingTempBytes: number;
}

export interface MediaAccessGrantDto {
  mediaId: string;
  variantType: MediaVariantType;
  url: string;
  mimeType: string;
  fileSizeBytes: number;
  expiresAt: string;
  supportsRange: boolean;
}

export interface AdminStorageStudioRow {
  studioId: string;
  studioName: string;
  studioSlug: string;
  studioStatus: StudioStatus;
  maxStorageBytes: number;
  usedStorageBytes: number;
  reservedStorageBytes: number;
  availableStorageBytes: number;
  mediaCount: number;
  failedUploadSessions: number;
  queuedJobs: number;
  failedJobs: number;
}

export interface AdminStorageSummary {
  storageProvider: StorageProviderName;
  localRootConfigured: boolean;
  s3Configured: boolean;
  sqsConfigured: boolean;
  ffprobeAvailable: boolean;
  totalUsedBytes: number;
  totalReservedBytes: number;
  totalMediaCount: number;
  totalFailedUploads: number;
  queuedProcessingJobs: number;
  failedProcessingJobs: number;
  cloudExpenditureInr: number;
}

export interface FormatCompatibilityEntry {
  key: string;
  mediaType: MediaType;
  category: 'raster_image' | 'camera_raw' | 'video';
  extensions: string[];
  mimeTypes: string[];
  phase5Status: 'supported' | 'preservation_contract' | 'partial_or_binary_dependent';
  notes: string;
}

export interface BulkMediaActionResult {
  action: 'move_sub_event' | 'retry_processing' | 'unpublish' | 'delete_copy';
  processedCount: number;
  failedIds: string[];
  freedBytes: number;
}

// Phase 6 — Desktop Auto Sync Devices & Release Metadata

export type DevicePlatform = 'win32' | 'darwin' | 'linux' | 'unknown';
export type DeviceStatus = 'active' | 'offline' | 'suspended' | 'revoked';

export interface DeviceRecentUploadMetadata {
  mediaId: string;
  eventId: string;
  eventTitle?: string;
  originalFilename: string;
  mediaType: MediaType;
  fileSizeBytes: number;
  uploadStatus: MediaUploadStatus;
  processingStatus: MediaProcessingStatus;
  createdAt: string;
}

export interface StudioDeviceSummary {
  id: string;
  deviceId: string;
  studioId: string;
  studioName?: string;
  studioSlug?: string;
  membershipId: string;
  userId: string;
  userName?: string;
  userEmail?: string;
  deviceName: string;
  platform: DevicePlatform;
  osVersion?: string;
  appVersion: string;
  status: DeviceStatus;
  isOnline: boolean;
  activeEventId?: string;
  activeEventTitle?: string;
  pendingUploadCount: number;
  uploadedFilesCount: number;
  uploadedBytesCount: number;
  lastHeartbeatAt?: string;
  lastAuthenticatedAt: string;
  registeredAt: string;
  revokedAt?: string;
  revokedReason?: string;
}

export interface DeviceStudioChoice {
  studioId: string;
  studioName: string;
  studioSlug: string;
  roleSlug: string;
}

export interface DevicePairResponseData {
  requiresStudioSelection?: boolean;
  studios?: DeviceStudioChoice[];
  device?: StudioDeviceSummary;
  actor?: AuthenticatedActor;
  tokens?: AuthTokens;
}

export interface DeviceAuthorizedEventDto {
  event: EventSummary;
  subEvents: SubEventSummary[];
  canUploadPhoto: boolean;
  canUploadVideo: boolean;
}

export interface AdminDeviceSummary {
  totalDevices: number;
  activeDevices: number;
  onlineDevices: number;
  offlineDevices: number;
  revokedDevices: number;
  suspendedDevices: number;
  studiosWithDevices: number;
  totalPendingUploads: number;
  maxDevicesQuota?: number;
}

export interface DesktopInstallerArtifactDto {
  platform: 'windows' | 'macos_arm64' | 'macos_x64';
  filename: string;
  available: boolean;
  signed: boolean;
  buildStatus: 'generated_unsigned_local' | 'not_built_on_host';
  sizeBytes?: number;
  sha256?: string;
  downloadPath?: string;
  notes: string;
}

export interface DesktopReleaseManifestDto {
  appName: string;
  version: string;
  ffmpegBundled: boolean;
  ffmpegLicenseNote: string;
  hostPlatform: string;
  artifacts: DesktopInstallerArtifactDto[];
  buildCommands: {
    devDesktop: string;
    packageWin: string;
    packageMac: string;
  };
  macOsLimitationNotice: string;
}

export interface ApiSuccessResponse<T> {
  success: true;
  data: T;
  requestId?: string;
}

export interface ApiErrorResponse {
  success: false;
  error: {
    code: string;
    message: string;
    details?: unknown;
  };
  requestId?: string;
}

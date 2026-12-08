# Database Schema & Entity Relationship Design

**Engine:** MongoDB (Mongoose ODM)  
**Tenant Isolation Rule:** Every tenant-scoped collection includes `studioId` (indexed). Event-scoped records additionally include `eventId`. Every media/storage record includes `studioId`, `eventId`, and backend-generated storage keys.

---

## 1. Entity Relationship Diagram

```mermaid
erDiagram
    STUDIOS ||--o{ STUDIO_MEMBERSHIPS : has
    USERS ||--o{ STUDIO_MEMBERSHIPS : holds
    STUDIOS ||--o{ ROLES : defines
    ROLES ||--o{ STUDIO_MEMBERSHIPS : assigned_via
    STUDIOS ||--|| STUDIO_QUOTAS : constrained_by
    STUDIOS ||--|| RETENTION_POLICIES : governed_by
    STUDIOS ||--o{ EVENTS : owns
    EVENTS ||--o{ SUB_EVENTS : contains
    EVENTS ||--o{ EVENT_ASSIGNMENTS : restricts_team
    STUDIO_MEMBERSHIPS ||--o{ EVENT_ASSIGNMENTS : assigned_to
    STUDIOS ||--o{ EVENT_DEVICES : registers
    EVENTS ||--o{ EVENT_DEVICES : binds
    EVENTS ||--o{ MEDIA : contains
    SUB_EVENTS ||--o{ MEDIA : groups
    MEDIA ||--o{ MEDIA_VARIANTS : produces
    MEDIA ||--o{ UPLOAD_SESSIONS : created_by
    EVENTS ||--o{ GUEST_SESSIONS : scopes
    GUEST_SESSIONS ||--o{ GUEST_CONSENTS : records
    GUEST_SESSIONS ||--o{ AUTHORIZED_MEDIA_MATCHES : unlocks
    MEDIA ||--o{ AUTHORIZED_MEDIA_MATCHES : matched_in
    EVENTS ||--o{ HOST_ACCESS_GRANTS : shares_with
    MEDIA ||--o{ VIDEO_SEGMENTS : indexed_in
    GUEST_SESSIONS ||--o{ GENERATED_CLIPS : requests
    GUEST_SESSIONS ||--o{ DOWNLOAD_JOBS : initiates
    STUDIOS ||--o{ USAGE_RECORDS : meters
    STUDIOS ||--o{ AUDIT_LOGS : tracks
```

---

## 2. Core Collections & Index Strategy

### 2.1 Platform & Auth Collections

| Collection | Key Fields | Indexes | Phase |
|---|---|---|---|
| `platformAdmins` | `_id`, `email`, `passwordHash`, `name`, `mfaEnabled`, `mfaSecretEnc`, `status`, `lastLoginAt` | Unique: `{ email: 1 }` | Phase 1 |
| `users` | `_id`, `email`, `phone`, `avatarUrl`, `passwordHash`, `name`, `status`, `lastLoginAt`, `createdAt`, `updatedAt` | Unique: `{ email: 1 }`; Sparse: `{ phone: 1 }` | Phase 1–3 |
| `studios` | `_id`, `slug`, `name`, `status` (`pending`\|`active`\|`suspended`\|`archived`), `ownerUserId`, `branding` (`logoUrl`, `primaryColor`, `secondaryColor`, `welcomeMessage`, `watermarkDefaults`), `enabledFeatures[]`, `createdByAdminId` | Unique: `{ slug: 1 }`; `{ status: 1, createdAt: -1 }` | Phase 1–2 |
| `roles` | `_id`, `studioId` (nullable for system templates), `name`, `normalizedName`, `slug`, `isSystem`, `isProtected`, `requiresEventAssignment`, `permissions[]`, `description`, `createdBy` | Unique: `{ studioId: 1, slug: 1 }`, `{ studioId: 1, normalizedName: 1 }` | Phase 1–3 |
| `studioMemberships` | `_id`, `studioId`, `userId`, `roleId`, `roleSlug`, `status` (`invited`\|`active`\|`suspended`\|`removed`), `invitedBy`, `assignedBy`, `suspendedAt`, `activatedAt`, `removedAt` | Unique: `{ studioId: 1, userId: 1 }`; `{ studioId: 1, status: 1, roleId: 1 }`; `{ userId: 1, status: 1 }` | Phase 1–3 |
| `teamInvitations` | `_id`, `studioId`, `name`, `email`, `phone`, `roleId`, `roleSlug`, `tokenHash`, `status` (`pending`\|`accepted`\|`revoked`\|`expired`), `expiresAt`, `invitedBy`, `acceptedByUserId` | Unique: `{ tokenHash: 1 }`; Partial Unique (`status: 'pending'`): `{ studioId: 1, email: 1 }`; `{ studioId: 1, status: 1, createdAt: -1 }` | Phase 3 |
| `studioQuotas` | `_id`, `studioId`, `maxTeamMembers`, `usedTeamMembers`, `maxStorageBytes`, `maxEvents`, `maxDevices`, `processingPaused` | Unique: `{ studioId: 1 }` | Phase 1–3 |
| `permissions` | Canonical typed registry in `@spotmypic/permissions` (`PERMISSION_CATALOG`) | Served via `/api/v1/studio/permissions` | Phase 3 |

### 2.2 Events, Sub-Events, Team Assignments & QR Access (Phase 4)

| Collection | Key Fields | Indexes | Phase |
|---|---|---|---|
| `events` | `_id`, `studioId`, `title`, `slug`, `eventType`, `customEventTypeLabel`, `startAt`, `endAt`, `timezone`, `venueName`, `city`, `status`, `hosts[]`, `galleryConfig`, `downloadConfig`, `retentionConfig`, `brandingConfig`, `createdByUserId` | Unique: `{ studioId: 1, slug: 1 }`; `{ studioId: 1, status: 1, startAt: -1 }`; `{ studioId: 1, eventType: 1 }` | Phase 4 |
| `subEvents` | `_id`, `studioId`, `eventId`, `title`, `slug`, `location`, `startAt`, `endAt`, `sortOrder`, `status`, `inheritParentSettings`, `galleryConfigOverride`, `downloadConfigOverride` | Unique: `{ studioId: 1, eventId: 1, slug: 1 }`; `{ studioId: 1, eventId: 1, sortOrder: 1 }` | Phase 4 |
| `eventAssignments` | `_id`, `studioId`, `eventId`, `subEventId`, `userId`, `membershipId`, `roleId`, `assignmentRole`, `notes`, `assignedByUserId`, `status` (`active`\|`removed`) | Partial Unique (`status: 'active'`): `{ studioId: 1, eventId: 1, subEventId: 1, userId: 1 }`; `{ studioId: 1, userId: 1, status: 1 }` | Phase 4 |
| `eventAccessLinks` | `_id`, `studioId`, `eventId`, `subEventId`, `linkType`, `label`, `token`, `tokenHash`, `targetUrl`, `status` (`active`\|`revoked`\|`expired`), `expiresAt`, `scanCount`, `lastScannedAt`, `revokedAt` | Unique: `{ token: 1 }`, `{ tokenHash: 1 }`; `{ studioId: 1, eventId: 1, status: 1 }` | Phase 4 |
| `eventStatusHistories` | `_id`, `studioId`, `eventId`, `fromStatus`, `toStatus`, `reason`, `changedByUserId`, `changedByName`, `createdAt` | `{ studioId: 1, eventId: 1, createdAt: -1 }` | Phase 4 |
| `studioQuotas` | Added `usedEvents` atomic active non-archived counter alongside `maxEvents` and `usedTeamMembers` | Unique: `{ studioId: 1 }` | Phase 1–4 |
| `studioDevices` | `_id`, `deviceId`, `studioId`, `membershipId`, `userId`, `deviceName`, `platform`, `osVersion`, `appVersion`, `status` (`active`\|`suspended`\|`revoked`), `activeEventId`, `pendingUploadCount`, `lastHeartbeatAt`, `lastAuthenticatedAt`, `registeredAt`, `revokedAt`, `revokedReason` | Unique: `{ deviceId: 1 }`; `{ studioId: 1, status: 1 }`; `{ studioId: 1, userId: 1, status: 1 }` | Phase 6 |

### 2.3 Media, Uploads, Processing Jobs & Usage (Phase 5)

| Collection | Key Fields | Indexes | Phase |
|---|---|---|---|
| `media` | `_id`, `studioId`, `eventId`, `subEventId`, `uploadedByMembershipId`, `uploadedByUserId`, `deviceId`, `uploadSource`, `mediaType` (`photo`\|`video`), `originalFilename`, `detectedMimeType`, `fileExtension`, `fileSizeBytes`, `sha256Checksum`, `width`, `height`, `durationSec`, `videoCodec`, `browserPlayable`, `requiresProxyTranscode`, `uploadStatus`, `processingStatus`, `publicationStatus`, `aiStatus`, `duplicateOfMediaId`, `retentionSnapshot`, `expiresAt`, `deletedAt` | `{ studioId: 1, eventId: 1, _id: -1 }` (cursor); `{ studioId: 1, eventId: 1, subEventId: 1, _id: -1 }`; `{ studioId: 1, eventId: 1, processingStatus: 1 }`; `{ studioId: 1, eventId: 1, sha256Checksum: 1 }`; `{ expiresAt: 1 }` | Phase 5 |
| `mediaVariants` | `_id`, `studioId`, `eventId`, `mediaId`, `variantType`, `storageProvider`, `storageObjectKey`, `mimeType`, `fileSizeBytes`, `width`, `height`, `durationSec`, `checksumSha256`, `status`, `expiresAt`, `deletedAt` | Unique: `{ storageObjectKey: 1 }`; `{ studioId: 1, eventId: 1, mediaId: 1, variantType: 1 }`; `{ expiresAt: 1, status: 1 }` | Phase 5 |
| `uploadSessions` | `_id`, `studioId`, `eventId`, `subEventId`, `mediaId`, `authorizedUserId`, `targetVariantType`, `storageProvider`, `storageObjectKey`, `expectedSizeBytes`, `reservedStorageBytes`, `expectedSha256`, `multipart`, `multipartUploadId`, `uploadedParts`, `idempotencyKey`, `status`, `expiresAt`, `completedAt` | Unique: `{ studioId: 1, idempotencyKey: 1 }`; `{ studioId: 1, eventId: 1, status: 1 }`; `{ status: 1, expiresAt: 1 }` | Phase 5 |
| `processingJobs` | `_id`, `studioId`, `eventId`, `mediaId`, `jobType`, `idempotencyKey`, `status` (`queued`\|`leased`\|`completed`\|`failed`\|`dead_letter`\|`cancelled`), `attemptCount`, `maxAttempts`, `scheduledAt`, `leaseExpiresAt`, `workerId`, `sanitizedErrorCode` | Unique: `{ idempotencyKey: 1 }`; `{ status: 1, scheduledAt: 1, priority: 1 }`; `{ studioId: 1, eventId: 1, status: 1 }` | Phase 5 |
| `mediaUsageRecords` | `_id`, `studioId`, `eventId`, `mediaId`, `operationType`, `reservedBytesDelta`, `actualStoredBytesDelta`, `idempotencyReference`, `createdAt` | Unique: `{ idempotencyReference: 1 }`; `{ studioId: 1, eventId: 1, createdAt: -1 }` | Phase 5 |
| `studioQuotas` *(Updated)* | Added `reservedStorageBytes`, `sourceCopyBytes`, `previewBytes`, `thumbnailBytes`, `videoBytes`, `processingTempBytes` | Unique: `{ studioId: 1 }` | Phase 1–5 |

### 2.4 Guest, Consent, Biometrics & Host Access (Phase 7–9)

> **Security Rule:** Biometric references (`aiIndexes`) are strictly isolated from `users` and `guestSessions`, scoped per `studioId` + `eventId`, and contain **no** raw user profile PII.

| Collection | Key Fields | Indexes |
|---|---|---|
| `otpChallenges` | `_id`, `studioId`, `eventId`, `phoneE164`, `otpHash`, `attempts`, `maxAttempts`, `ipAddressHash`, `expiresAt`, `consumedAt` | `{ phoneE164: 1, eventId: 1, createdAt: -1 }`; TTL: `{ expiresAt: 1 }` |
| `guestSessions` | `_id`, `studioId`, `eventId`, `phoneE164`, `preferredLang`, `discoveryMode` (`biometric`\|`non_biometric`), `refreshTokenHash`, `status` (`active`\|`revoked`\|`deleted`), `expiresAt` | `{ studioId: 1, eventId: 1, phoneE164: 1 }`; `{ expiresAt: 1 }` |
| `guestConsents` | `_id`, `studioId`, `eventId`, `guestSessionId`, `consentVersion`, `biometricOptIn`, `notificationOptIn`, `grantedAt`, `withdrawnAt`, `ipAddressHash` | `{ studioId: 1, eventId: 1, guestSessionId: 1 }` |
| `guestAccessGrants` | `_id`, `studioId`, `eventId`, `guestSessionId`, `subEventIds[]`, `grantType` (`biometric_match`\|`manual_approved`\|`non_biometric_pin`), `status` | `{ studioId: 1, eventId: 1, guestSessionId: 1 }` |
| `aiIndexes` | `_id`, `studioId`, `eventId`, `mediaId` (nullable for guest reference), `subjectType` (`media_face`\|`guest_selfie`), `provider`, `externalCollectionId`, `externalFaceId`, `status` (`active`\|`deleted`), `expiresAt` | `{ studioId: 1, eventId: 1, subjectType: 1, status: 1 }` |
| `authorizedMediaMatches` | `_id`, `studioId`, `eventId`, `guestSessionId`, `mediaId`, `confidence`, `matchSource` (`photo_ai`\|`video_ai`\|`manual`), `reportedFalseMatch`, `status` | Unique: `{ studioId: 1, eventId: 1, guestSessionId: 1, mediaId: 1 }` |
| `manualMediaRequests` | `_id`, `studioId`, `eventId`, `guestSessionId`, `notes`, `status` (`pending`\|`approved`\|`rejected`), `reviewedByUserId` | `{ studioId: 1, eventId: 1, status: 1 }` |
| `hostAccessGrants` | `_id`, `studioId`, `eventId`, `hostName`, `hostContact`, `accessTokenHash`, `allowedSubEventIds[]`, `allowOriginalDownload`, `status`, `expiresAt` | `{ studioId: 1, eventId: 1, status: 1 }` |

### 2.5 Video, Downloads, Notifications, Quotas & Governance (Phase 9–11)

| Collection | Key Fields | Indexes |
|---|---|---|
| `videoSegments` | `_id`, `studioId`, `eventId`, `mediaId`, `startMs`, `endMs`, `matchedIndexId`, `confidence` | `{ studioId: 1, eventId: 1, mediaId: 1 }` |
| `generatedClips` | `_id`, `studioId`, `eventId`, `sourceMediaId`, `guestSessionId`, `startMs`, `endMs`, `storageKey`, `status`, `expiresAt` | `{ studioId: 1, eventId: 1, guestSessionId: 1 }` |
| `downloadJobs` | `_id`, `studioId`, `eventId`, `requesterType`, `requesterId`, `mediaIds[]`, `quality`, `watermarked`, `status`, `zipStorageKey`, `expiresAt` | `{ studioId: 1, eventId: 1, requesterId: 1, createdAt: -1 }` |
| `downloadLogs` | `_id`, `studioId`, `eventId`, `mediaId`, `requesterType`, `requesterId`, `quality`, `bytesServed`, `createdAt` | `{ studioId: 1, eventId: 1, createdAt: -1 }` |
| `notificationPreferences` | `_id`, `studioId`, `eventId`, `subjectType`, `subjectId`, `channels`, `optIn`, `unsubscribedAt` | `{ studioId: 1, subjectId: 1 }` |
| `notificationLogs` | `_id`, `studioId`, `eventId`, `channel`, `templateKey`, `status`, `providerMessageId`, `estimatedCostInr` | `{ studioId: 1, createdAt: -1 }` |
| `studioQuotas` | `_id`, `studioId`, `maxStorageBytes`, `maxEvents`, `maxTeamMembers`, `maxAiOpsMonthly`, `maxVideoMinutesMonthly`, `maxDownloadBytesMonthly`, `maxRetentionDays`, `maxDevices`, `usedStorageBytes`, `usedAiOpsMonthly`, `usedVideoMinutesMonthly`, `usedDownloadBytesMonthly`, `processingPaused` | Unique: `{ studioId: 1 }` |
| `usageRecords` | `_id`, `studioId`, `eventId`, `metric`, `quantity`, `unitCostEstimateInr`, `idempotencyKey`, `periodKey` (`YYYY-MM`), `createdAt` | Unique: `{ idempotencyKey: 1 }`; `{ studioId: 1, periodKey: 1, metric: 1 }` |
| `retentionPolicies` | `_id`, `studioId`, `originalPhotoDays`, `compressedPhotoDays`, `videoDays`, `clipDays`, `zipHours`, `biometricDays` | Unique: `{ studioId: 1 }` |
| `cleanupJobs` | `_id`, `studioId`, `eventId`, `targetType`, `objectsDeleted`, `bytesFreed`, `status`, `startedAt`, `finishedAt` | `{ studioId: 1, startedAt: -1 }` |
| `auditLogs` | `_id`, `studioId` (nullable for platform events), `actorType`, `actorId`, `action`, `resourceType`, `resourceId`, `outcome` (`success`\|`denied`\|`error`), `metadata`, `ipAddressHash`, `createdAt` | `{ studioId: 1, createdAt: -1 }`; `{ actorId: 1, createdAt: -1 }` |
| `systemSettings` | `_id`, `key`, `value`, `updatedBy`, `updatedAt` | Unique: `{ key: 1 }` (holds global emergency processing stop, platform branding overrides, default caps) |

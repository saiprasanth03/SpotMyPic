import { loadConfig } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { PlatformAdminModel } from '../models/platformAdmin.model.js';
import { UserModel } from '../models/user.model.js';
import { StudioModel } from '../models/studio.model.js';
import { RoleModel } from '../models/role.model.js';
import { StudioMembershipModel } from '../models/studioMembership.model.js';
import { StudioQuotaModel } from '../models/studioQuota.model.js';
import { RetentionPolicyModel } from '../models/retentionPolicy.model.js';
import { RefreshTokenFamilyModel } from '../models/refreshTokenFamily.model.js';
import { AuditLogModel } from '../models/auditLog.model.js';
import { TeamInvitationModel } from '../models/teamInvitation.model.js';
import { EventModel } from '../models/event.model.js';
import { SubEventModel } from '../models/subEvent.model.js';
import { EventAssignmentModel } from '../models/eventAssignment.model.js';
import { EventAccessLinkModel } from '../models/eventAccessLink.model.js';
import { EventStatusHistoryModel } from '../models/eventStatusHistory.model.js';
import { MediaModel } from '../models/media.model.js';
import { MediaVariantModel } from '../models/mediaVariant.model.js';
import { UploadSessionModel } from '../models/uploadSession.model.js';
import { ProcessingJobModel } from '../models/processingJob.model.js';
import { MediaUsageRecordModel } from '../models/mediaUsageRecord.model.js';
import { StudioDeviceModel } from '../models/studioDevice.model.js';

async function ensureIndexes() {
  const { env } = loadConfig();
  const logger = createLogger(env.NODE_ENV);
  await connectDatabase(env.MONGODB_URI, logger);

  try {
    const models = [
      PlatformAdminModel,
      UserModel,
      StudioModel,
      RoleModel,
      StudioMembershipModel,
      StudioQuotaModel,
      RetentionPolicyModel,
      RefreshTokenFamilyModel,
      AuditLogModel,
      TeamInvitationModel,
      EventModel,
      SubEventModel,
      EventAssignmentModel,
      EventAccessLinkModel,
      EventStatusHistoryModel,
      MediaModel,
      MediaVariantModel,
      UploadSessionModel,
      ProcessingJobModel,
      MediaUsageRecordModel,
      StudioDeviceModel,
    ];
    await Promise.all(models.map((m) => m.syncIndexes()));
    logger.info({ modelCount: models.length }, 'All MongoDB indexes synchronized');
  } finally {
    await disconnectDatabase();
  }
}

ensureIndexes().catch((err) => {
  console.error('Failed to synchronize indexes:', err);
  process.exit(1);
});

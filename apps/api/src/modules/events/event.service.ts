import mongoose from 'mongoose';
import {
  DEFAULT_RETENTION_POLICY,
  isValidEventStatusTransition,
} from '@spotmypic/configuration';
import { STUDIO_PERMISSIONS, STUDIO_WIDE_EVENT_ROLE_SLUGS } from '@spotmypic/permissions';
import type {
  AuthenticatedActor,
  EventDownloadConfig,
  EventGalleryConfig,
  EventRetentionConfig,
  EventStatus,
  EventStatusHistoryEntry,
  EventSummary,
  EventUsageSummary,
} from '@spotmypic/shared-types';
import type {
  CreateEventInput,
  EventListQuery,
  TransitionEventStatusInput,
  UpdateEventInput,
} from '@spotmypic/validation';
import { EventModel, type EventDocument } from '../../models/event.model.js';
import { EventAccessLinkModel } from '../../models/eventAccessLink.model.js';
import { EventAssignmentModel } from '../../models/eventAssignment.model.js';
import { EventStatusHistoryModel } from '../../models/eventStatusHistory.model.js';
import { RetentionPolicyModel } from '../../models/retentionPolicy.model.js';
import { StudioModel } from '../../models/studio.model.js';
import { StudioQuotaModel } from '../../models/studioQuota.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAudit } from '../../utils/audit.js';
import { AppError, ConflictError, ForbiddenError, ValidationError } from '../../utils/errors.js';
import { EventAccessPolicyService } from './eventAccess.service.js';

const NON_QUOTA_EVENT_STATUSES: readonly EventStatus[] = ['archived', 'cancelled'];

function isQuotaConsumingStatus(status: EventStatus): boolean {
  return !NON_QUOTA_EVENT_STATUSES.includes(status);
}

function slugifyEventTitle(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 72);
  return base || `event-${Date.now().toString(36)}`;
}

const DEFAULT_GALLERY_CONFIG: EventGalleryConfig = {
  approvalMode: 'manual',
  guestAccessMode: 'hybrid',
  selfieRequired: false,
  guestUploadEnabled: false,
  aiDiscoveryEnabled: true,
  watermarkEnabled: false,
};

const DEFAULT_DOWNLOAD_CONFIG: EventDownloadConfig = {
  originalPhotoAllowed: false,
  compressedPhotoAllowed: true,
  videoAllowed: true,
  clipAllowed: true,
  bulkZipAllowed: true,
  maxZipItems: 100,
  watermarkOnFreeDownloads: false,
};

export function toEventSummary(
  event: EventDocument | (Record<string, unknown> & { _id: unknown }),
  counts?: { subEventCount?: number; assignedTeamCount?: number; activeQrCount?: number },
  studioMeta?: { name?: string; slug?: string }
): EventSummary {
  const e = event as unknown as EventDocument;
  return {
    id: String(e._id),
    studioId: String(e.studioId),
    studioName: studioMeta?.name,
    studioSlug: studioMeta?.slug,
    title: e.title,
    slug: e.slug,
    eventType: e.eventType,
    customEventTypeLabel: e.customEventTypeLabel,
    description: e.description,
    venueName: e.venueName,
    venueAddress: e.venueAddress,
    city: e.city,
    timezone: e.timezone,
    startAt: e.startAt.toISOString(),
    endAt: e.endAt.toISOString(),
    status: e.status,
    hosts: e.hosts ?? [],
    expectedGuestCount: e.expectedGuestCount,
    galleryConfig: e.galleryConfig ?? DEFAULT_GALLERY_CONFIG,
    downloadConfig: e.downloadConfig ?? DEFAULT_DOWNLOAD_CONFIG,
    retentionConfig: e.retentionConfig,
    brandingConfig: e.brandingConfig ?? {},
    subEventCount: counts?.subEventCount ?? 0,
    assignedTeamCount: counts?.assignedTeamCount ?? 0,
    activeQrCount: counts?.activeQrCount ?? 0,
    createdByUserId: String(e.createdByUserId),
    createdAt: e.createdAt.toISOString(),
    updatedAt: e.updatedAt.toISOString(),
    archivedAt: e.archivedAt?.toISOString(),
    cancelledAt: e.cancelledAt?.toISOString(),
  };
}

export class EventService {
  private readonly accessPolicy = new EventAccessPolicyService();

  /**
   * Reconciles `usedEvents` from live database state when a quota doc lacks initialized count.
   */
  private async ensureEventQuotaInitialized(studioId: string): Promise<number> {
    const [quota, activeCount] = await Promise.all([
      StudioQuotaModel.findOne({ studioId }).lean(),
      EventModel.countDocuments({
        studioId,
        status: mongoose.trusted({ $nin: ['archived', 'cancelled'] }),
      }),
    ]);

    if (quota && quota.usedEvents !== activeCount) {
      await StudioQuotaModel.updateOne(
        { studioId, usedEvents: quota.usedEvents },
        { $set: { usedEvents: activeCount } }
      );
      return activeCount;
    }
    return quota?.usedEvents ?? activeCount;
  }

  private buildRetentionConfig(
    studioRetention: {
      originalPhotoDays: number;
      compressedPhotoDays: number;
      videoDays: number;
      clipDays: number;
      zipHours: number;
      biometricDays: number;
    },
    maxRetentionDays: number,
    override?: Partial<EventRetentionConfig>
  ): EventRetentionConfig {
    const inherit = override?.inheritStudioPolicy ?? true;
    const base: EventRetentionConfig = {
      inheritStudioPolicy: inherit,
      originalPhotoDays: Math.min(override?.originalPhotoDays ?? studioRetention.originalPhotoDays, maxRetentionDays),
      compressedPhotoDays: Math.min(override?.compressedPhotoDays ?? studioRetention.compressedPhotoDays, maxRetentionDays),
      videoDays: Math.min(override?.videoDays ?? studioRetention.videoDays, maxRetentionDays),
      clipDays: Math.min(override?.clipDays ?? studioRetention.clipDays, maxRetentionDays),
      zipHours: override?.zipHours ?? studioRetention.zipHours,
      biometricDays: Math.min(override?.biometricDays ?? studioRetention.biometricDays, maxRetentionDays),
      autoDeleteEnabled: override?.autoDeleteEnabled ?? true,
    };

    if (!inherit && override) {
      const checks: [string, number | undefined][] = [
        ['originalPhotoDays', override.originalPhotoDays],
        ['compressedPhotoDays', override.compressedPhotoDays],
        ['videoDays', override.videoDays],
        ['clipDays', override.clipDays],
        ['biometricDays', override.biometricDays],
      ];
      for (const [field, val] of checks) {
        if (val !== undefined && val > maxRetentionDays) {
          throw new ValidationError(
            `${field} (${val} days) exceeds your studio's maximum retention cap (${maxRetentionDays} days).`
          );
        }
      }
    }

    return base;
  }

  async getEventUsage(studioId: string): Promise<EventUsageSummary> {
    const [quota, grouped] = await Promise.all([
      StudioQuotaModel.findOne({ studioId }).lean(),
      EventModel.aggregate<{ _id: EventStatus; count: number }>([
        { $match: { studioId: new mongoose.Types.ObjectId(studioId) } },
        { $group: { _id: '$status', count: { $sum: 1 } } },
      ]),
    ]);

    let activeNonArchivedEvents = 0;
    let archivedEvents = 0;
    let cancelledEvents = 0;
    let totalEvents = 0;

    for (const row of grouped) {
      totalEvents += row.count;
      if (row._id === 'archived') archivedEvents += row.count;
      else if (row._id === 'cancelled') cancelledEvents += row.count;
      else activeNonArchivedEvents += row.count;
    }

    const maxEvents = quota?.maxEvents ?? 25;
    return {
      activeNonArchivedEvents,
      archivedEvents,
      cancelledEvents,
      totalEvents,
      maxEvents,
      remainingEventSlots: Math.max(0, maxEvents - activeNonArchivedEvents),
    };
  }

  private async attachCounts(studioId: string, events: EventDocument[]): Promise<EventSummary[]> {
    if (events.length === 0) return [];
    const studioObjectId = new mongoose.Types.ObjectId(studioId);
    const eventIds = events.map((e) => e._id);

    const [subCounts, assignCounts, qrCounts] = await Promise.all([
      SubEventModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: studioObjectId,
            eventId: { $in: eventIds },
            status: { $ne: 'archived' },
          },
        },
        { $group: { _id: '$eventId', count: { $sum: 1 } } },
      ]),
      EventAssignmentModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: studioObjectId,
            eventId: { $in: eventIds },
            status: 'active',
          },
        },
        { $group: { _id: '$eventId', count: { $sum: 1 } } },
      ]),
      EventAccessLinkModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: studioObjectId,
            eventId: { $in: eventIds },
            status: 'active',
          },
        },
        { $group: { _id: '$eventId', count: { $sum: 1 } } },
      ]),
    ]);

    const subMap = new Map(subCounts.map((c) => [String(c._id), c.count]));
    const assignMap = new Map(assignCounts.map((c) => [String(c._id), c.count]));
    const qrMap = new Map(qrCounts.map((c) => [String(c._id), c.count]));

    return events.map((e) =>
      toEventSummary(e, {
        subEventCount: subMap.get(String(e._id)) ?? 0,
        assignedTeamCount: assignMap.get(String(e._id)) ?? 0,
        activeQrCount: qrMap.get(String(e._id)) ?? 0,
      })
    );
  }

  async listEvents(
    studioId: string,
    actor: AuthenticatedActor,
    query: EventListQuery
  ): Promise<{
    events: EventSummary[];
    total: number;
    page: number;
    limit: number;
    usage: EventUsageSummary;
  }> {
    const filter: Record<string, unknown> = { studioId: new mongoose.Types.ObjectId(studioId) };

    const requiresAssignment =
      actor.requiresEventAssignment ??
      !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(actor.roleSlug ?? '');

    if (requiresAssignment) {
      const assignedIds = await this.accessPolicy.getAssignedEventIds(studioId, actor.id);
      filter._id = mongoose.trusted({ $in: assignedIds });
    }

    if (query.status) {
      filter.status = String(query.status);
    }
    if (query.eventType) {
      filter.eventType = String(query.eventType);
    }
    if (query.dateFrom || query.dateTo) {
      const range: Record<string, Date> = {};
      if (query.dateFrom) range.$gte = query.dateFrom;
      if (query.dateTo) range.$lte = query.dateTo;
      filter.startAt = mongoose.trusted(range);
    }
    if (query.search) {
      const escaped = String(query.search).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const regex = new RegExp(escaped, 'i');
      filter.$or = mongoose.trusted([
        { title: regex },
        { city: regex },
        { venueName: regex },
        { slug: regex },
        { customEventTypeLabel: regex },
      ]);
    }

    const skip = (query.page - 1) * query.limit;
    const [docs, total, usage] = await Promise.all([
      EventModel.find(filter).sort({ startAt: -1, createdAt: -1 }).skip(skip).limit(query.limit),
      EventModel.countDocuments(filter),
      this.getEventUsage(studioId),
    ]);

    const events = await this.attachCounts(studioId, docs);
    return {
      events,
      total,
      page: query.page,
      limit: query.limit,
      usage,
    };
  }

  async getEvent(
    actor: AuthenticatedActor,
    eventId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ event: EventSummary; statusHistory: EventStatusHistoryEntry[] }> {
    const doc = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_READ,
      { requestId, ipAddress, auditAction: 'events.read' }
    );

    const studioId = actor.studioId!;
    const [summaries, historyDocs] = await Promise.all([
      this.attachCounts(studioId, [doc]),
      EventStatusHistoryModel.find({ studioId, eventId: doc._id }).sort({ createdAt: -1 }).limit(30).lean(),
    ]);

    const changerIds = [...new Set(historyDocs.map((h) => String(h.changedByUserId)).filter(Boolean))];
    const changers =
      changerIds.length === 0
        ? []
        : await UserModel.find({ _id: mongoose.trusted({ $in: changerIds }) })
            .select('_id name')
            .lean();
    const changerMap = new Map(changers.map((u) => [String(u._id), u.name]));

    const statusHistory: EventStatusHistoryEntry[] = historyDocs.map((h) => ({
      id: String(h._id),
      studioId: String(h.studioId),
      eventId: String(h.eventId),
      fromStatus: h.fromStatus,
      toStatus: h.toStatus,
      reason: h.reason,
      changedByUserId: String(h.changedByUserId),
      changedByName: h.changedByName ?? changerMap.get(String(h.changedByUserId)),
      createdAt: h.createdAt.toISOString(),
    }));

    return {
      event: summaries[0]!,
      statusHistory,
    };
  }

  async createEvent(
    studioId: string,
    actor: AuthenticatedActor,
    input: CreateEventInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ event: EventSummary; usage: EventUsageSummary }> {
    const [studio, quota, studioPolicy] = await Promise.all([
      StudioModel.findById(studioId).lean(),
      StudioQuotaModel.findOne({ studioId }).lean(),
      RetentionPolicyModel.findOne({ studioId }).lean(),
    ]);

    if (!studio || studio.status !== 'active') {
      throw new ForbiddenError('Studio is suspended or inactive', 'STUDIO_SUSPENDED');
    }

    const maxRetentionDays = quota?.maxRetentionDays ?? 30;
    const retentionConfig = this.buildRetentionConfig(
      studioPolicy ?? DEFAULT_RETENTION_POLICY,
      maxRetentionDays,
      input.retentionConfig
    );

    // Ensure legacy studio quota documents have accurate usedEvents before atomic check
    if (quota && quota.usedEvents === undefined) {
      await this.ensureEventQuotaInitialized(studioId);
    }

    // Atomic conditional quota reservation prevents concurrent creations from exceeding maxEvents
    const reservedQuota = await StudioQuotaModel.findOneAndUpdate(
      {
        studioId,
        $expr: mongoose.trusted({ $lt: ['$usedEvents', '$maxEvents'] }),
      },
      { $inc: { usedEvents: 1 } },
      { new: true }
    );

    if (!reservedQuota) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'events.create',
        resourceType: 'event',
        outcome: 'denied',
        requestId,
        ipAddress,
        metadata: { reason: 'event_quota_exceeded', title: input.title },
      });
      throw new AppError(
        403,
        'EVENT_QUOTA_EXCEEDED',
        'Active event quota reached. Archive old events or ask the platform administrator to increase maxEvents.'
      );
    }

    let slug = input.slug ? input.slug : slugifyEventTitle(input.title);
    const existingSlug = await EventModel.exists({ studioId, slug });
    if (existingSlug) {
      if (input.slug) {
        // Explicit slug requested -> rollback reservation and fail clearly
        await StudioQuotaModel.updateOne(
          { studioId, usedEvents: mongoose.trusted({ $gt: 0 }) },
          { $inc: { usedEvents: -1 } }
        );
        throw new ConflictError('An event with this slug already exists in your studio', 'EVENT_SLUG_EXISTS');
      }
      slug = `${slug}-${Date.now().toString(36).slice(-5)}`;
    }

    let created: EventDocument;
    try {
      created = await EventModel.create({
        studioId,
        title: input.title.trim(),
        slug,
        eventType: input.eventType,
        customEventTypeLabel:
          input.eventType === 'custom' ? input.customEventTypeLabel?.trim() : undefined,
        description: input.description,
        venueName: input.venueName,
        venueAddress: input.venueAddress,
        city: input.city,
        timezone: input.timezone,
        startAt: input.startAt,
        endAt: input.endAt,
        status: input.initialStatus ?? 'draft',
        hosts: input.hosts ?? [],
        expectedGuestCount: input.expectedGuestCount,
        galleryConfig: { ...DEFAULT_GALLERY_CONFIG, ...input.galleryConfig },
        downloadConfig: { ...DEFAULT_DOWNLOAD_CONFIG, ...input.downloadConfig },
        retentionConfig,
        brandingConfig: input.brandingConfig ?? {},
        createdByUserId: actor.id,
      });
    } catch (err: unknown) {
      await StudioQuotaModel.updateOne(
        { studioId, usedEvents: mongoose.trusted({ $gt: 0 }) },
        { $inc: { usedEvents: -1 } }
      );
      if ((err as { code?: number })?.code === 11000) {
        throw new ConflictError('An event with this slug already exists in your studio', 'EVENT_SLUG_EXISTS');
      }
      throw err;
    }

    await Promise.all([
      EventStatusHistoryModel.create({
        studioId,
        eventId: created._id,
        toStatus: created.status,
        reason: 'Event created',
        changedByUserId: actor.id,
        changedByName: actor.name,
      }),
      recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'events.create',
        resourceType: 'event',
        resourceId: String(created._id),
        outcome: 'success',
        requestId,
        ipAddress,
        metadata: { eventType: created.eventType, status: created.status },
      }),
    ]);

    const usage = await this.getEventUsage(studioId);
    return {
      event: toEventSummary(created),
      usage,
    };
  }

  async updateEvent(
    actor: AuthenticatedActor,
    eventId: string,
    input: UpdateEventInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ event: EventSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_UPDATE,
      { requestId, ipAddress, auditAction: 'events.update' }
    );
    const studioId = actor.studioId!;

    if (input.startAt !== undefined) event.startAt = input.startAt;
    if (input.endAt !== undefined) event.endAt = input.endAt;
    if (event.endAt < event.startAt) {
      throw new ValidationError('Event end date/time must be after start date/time');
    }

    if (input.title !== undefined) event.title = input.title.trim();
    if (input.eventType !== undefined) {
      event.eventType = input.eventType;
      event.customEventTypeLabel =
        input.eventType === 'custom' ? input.customEventTypeLabel?.trim() : undefined;
    } else if (input.customEventTypeLabel !== undefined && event.eventType === 'custom') {
      event.customEventTypeLabel = input.customEventTypeLabel.trim();
    }
    if (input.description !== undefined) event.description = input.description;
    if (input.venueName !== undefined) event.venueName = input.venueName;
    if (input.venueAddress !== undefined) event.venueAddress = input.venueAddress;
    if (input.city !== undefined) event.city = input.city;
    if (input.timezone !== undefined) event.timezone = input.timezone;
    if (input.hosts !== undefined) event.hosts = input.hosts;
    if (input.expectedGuestCount !== undefined) event.expectedGuestCount = input.expectedGuestCount;

    if (input.galleryConfig) {
      event.galleryConfig = { ...event.galleryConfig, ...input.galleryConfig };
    }
    if (input.downloadConfig) {
      event.downloadConfig = { ...event.downloadConfig, ...input.downloadConfig };
    }
    if (input.brandingConfig) {
      event.brandingConfig = { ...event.brandingConfig, ...input.brandingConfig };
    }
    if (input.retentionConfig) {
      const [quota, studioPolicy] = await Promise.all([
        StudioQuotaModel.findOne({ studioId }).lean(),
        RetentionPolicyModel.findOne({ studioId }).lean(),
      ]);
      event.retentionConfig = this.buildRetentionConfig(
        studioPolicy ?? DEFAULT_RETENTION_POLICY,
        quota?.maxRetentionDays ?? 30,
        { ...event.retentionConfig, ...input.retentionConfig }
      );
    }

    await event.save();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'events.update',
      resourceType: 'event',
      resourceId: String(event._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { updatedFields: Object.keys(input) },
    });

    const [summary] = await this.attachCounts(studioId, [event]);
    return { event: summary! };
  }

  async transitionStatus(
    actor: AuthenticatedActor,
    eventId: string,
    input: TransitionEventStatusInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ event: EventSummary; usage: EventUsageSummary }> {
    const requiredPerm =
      input.status === 'archived' ? STUDIO_PERMISSIONS.EVENTS_ARCHIVE : STUDIO_PERMISSIONS.EVENTS_UPDATE;

    const event = await this.accessPolicy.assertCanAccessEvent(actor, eventId, requiredPerm, {
      requestId,
      ipAddress,
      auditAction: 'events.status.transition',
    });
    const studioId = actor.studioId!;

    const fromStatus = event.status;
    const toStatus = input.status;

    if (!isValidEventStatusTransition(fromStatus, toStatus)) {
      throw new ConflictError(
        `Invalid event status transition from "${fromStatus}" to "${toStatus}"`,
        'INVALID_STATUS_TRANSITION'
      );
    }

    const wasQuotaConsuming = isQuotaConsumingStatus(fromStatus);
    const willConsumeQuota = isQuotaConsumingStatus(toStatus);

    // Restoring an archived/cancelled event re-claims a quota slot atomically
    if (!wasQuotaConsuming && willConsumeQuota) {
      const reserved = await StudioQuotaModel.findOneAndUpdate(
        {
          studioId,
          $expr: mongoose.trusted({ $lt: ['$usedEvents', '$maxEvents'] }),
        },
        { $inc: { usedEvents: 1 } },
        { new: true }
      );
      if (!reserved) {
        throw new AppError(
          403,
          'EVENT_QUOTA_EXCEEDED',
          'Cannot reactivate event because your active event quota is full.'
        );
      }
    }

    event.status = toStatus;
    if (toStatus === 'archived') event.archivedAt = new Date();
    else if (toStatus === 'cancelled') event.cancelledAt = new Date();

    try {
      await event.save();
    } catch (err) {
      if (!wasQuotaConsuming && willConsumeQuota) {
        await StudioQuotaModel.updateOne(
          { studioId, usedEvents: mongoose.trusted({ $gt: 0 }) },
          { $inc: { usedEvents: -1 } }
        );
      }
      throw err;
    }

    if (wasQuotaConsuming && !willConsumeQuota) {
      await StudioQuotaModel.updateOne(
        { studioId, usedEvents: mongoose.trusted({ $gt: 0 }) },
        { $inc: { usedEvents: -1 } }
      );
    }

    await Promise.all([
      EventStatusHistoryModel.create({
        studioId,
        eventId: event._id,
        fromStatus,
        toStatus,
        reason: input.reason,
        changedByUserId: actor.id,
        changedByName: actor.name,
      }),
      recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: 'events.status.transition',
        resourceType: 'event',
        resourceId: String(event._id),
        outcome: 'success',
        requestId,
        ipAddress,
        metadata: { fromStatus, toStatus, reason: input.reason },
      }),
    ]);

    const [[summary], usage] = await Promise.all([
      this.attachCounts(studioId, [event]),
      this.getEventUsage(studioId),
    ]);
    return { event: summary!, usage };
  }
}

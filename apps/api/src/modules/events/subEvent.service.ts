import mongoose from 'mongoose';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { AuthenticatedActor, SubEventSummary } from '@spotmypic/shared-types';
import type {
  CreateSubEventInput,
  ReorderSubEventsInput,
  UpdateSubEventInput,
} from '@spotmypic/validation';
import { EventAccessLinkModel } from '../../models/eventAccessLink.model.js';
import { EventAssignmentModel } from '../../models/eventAssignment.model.js';
import { SubEventModel, type SubEventDocument } from '../../models/subEvent.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ConflictError, NotFoundError, ValidationError } from '../../utils/errors.js';
import { EventAccessPolicyService } from './eventAccess.service.js';

function slugifySubTitle(title: string): string {
  const base = title
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return base || `function-${Date.now().toString(36)}`;
}

function toSubEventSummary(
  sub: SubEventDocument,
  counts?: { assignedTeamCount?: number; activeQrCount?: number }
): SubEventSummary {
  return {
    id: String(sub._id),
    studioId: String(sub.studioId),
    eventId: String(sub.eventId),
    title: sub.title,
    slug: sub.slug,
    description: sub.description,
    subEventType: sub.subEventType,
    location: sub.location,
    startAt: sub.startAt?.toISOString(),
    endAt: sub.endAt?.toISOString(),
    sortOrder: sub.sortOrder,
    status: sub.status,
    inheritParentSettings: sub.inheritParentSettings,
    galleryConfigOverride: sub.galleryConfigOverride,
    downloadConfigOverride: sub.downloadConfigOverride,
    assignedTeamCount: counts?.assignedTeamCount ?? 0,
    activeQrCount: counts?.activeQrCount ?? 0,
    createdAt: sub.createdAt.toISOString(),
    updatedAt: sub.updatedAt.toISOString(),
  };
}

export class SubEventService {
  private readonly accessPolicy = new EventAccessPolicyService();

  async listSubEvents(
    actor: AuthenticatedActor,
    eventId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ subEvents: SubEventSummary[] }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.SUBEVENTS_READ,
      { requestId, ipAddress, auditAction: 'subevents.read' }
    );
    const studioId = actor.studioId!;

    const subDocs = await SubEventModel.find({ studioId, eventId: event._id }).sort({
      sortOrder: 1,
      createdAt: 1,
    });

    if (subDocs.length === 0) return { subEvents: [] };
    const subIds = subDocs.map((s) => s._id);

    const [assignCounts, qrCounts] = await Promise.all([
      EventAssignmentModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: new mongoose.Types.ObjectId(studioId),
            eventId: event._id,
            subEventId: { $in: subIds },
            status: 'active',
          },
        },
        { $group: { _id: '$subEventId', count: { $sum: 1 } } },
      ]),
      EventAccessLinkModel.aggregate<{ _id: mongoose.Types.ObjectId; count: number }>([
        {
          $match: {
            studioId: new mongoose.Types.ObjectId(studioId),
            eventId: event._id,
            subEventId: { $in: subIds },
            status: 'active',
          },
        },
        { $group: { _id: '$subEventId', count: { $sum: 1 } } },
      ]),
    ]);

    const assignMap = new Map(assignCounts.map((c) => [String(c._id), c.count]));
    const qrMap = new Map(qrCounts.map((c) => [String(c._id), c.count]));

    return {
      subEvents: subDocs.map((s) =>
        toSubEventSummary(s, {
          assignedTeamCount: assignMap.get(String(s._id)) ?? 0,
          activeQrCount: qrMap.get(String(s._id)) ?? 0,
        })
      ),
    };
  }

  async createSubEvent(
    actor: AuthenticatedActor,
    eventId: string,
    input: CreateSubEventInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ subEvent: SubEventSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.SUBEVENTS_CREATE,
      { requestId, ipAddress, auditAction: 'subevents.create' }
    );
    const studioId = actor.studioId!;

    if (input.startAt && input.endAt && input.endAt < input.startAt) {
      throw new ValidationError('Sub-event end time must be after start time');
    }

    const existingCount = await SubEventModel.countDocuments({ studioId, eventId: event._id });
    let slug = slugifySubTitle(input.title);
    const dupSlug = await SubEventModel.exists({ studioId, eventId: event._id, slug });
    if (dupSlug) {
      slug = `${slug}-${Date.now().toString(36).slice(-4)}`;
    }

    const sub = await SubEventModel.create({
      studioId,
      eventId: event._id,
      title: input.title.trim(),
      slug,
      description: input.description,
      subEventType: input.subEventType,
      location: input.location,
      startAt: input.startAt,
      endAt: input.endAt,
      sortOrder: input.sortOrder ?? existingCount + 1,
      status: input.status ?? 'scheduled',
      inheritParentSettings: input.inheritParentSettings ?? true,
      galleryConfigOverride: input.galleryConfigOverride,
      downloadConfigOverride: input.downloadConfigOverride,
    });

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'subevents.create',
      resourceType: 'sub_event',
      resourceId: String(sub._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { eventId: String(event._id), title: sub.title },
    });

    return { subEvent: toSubEventSummary(sub) };
  }

  async updateSubEvent(
    actor: AuthenticatedActor,
    eventId: string,
    subEventId: string,
    input: UpdateSubEventInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ subEvent: SubEventSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.SUBEVENTS_UPDATE,
      { subEventId, requestId, ipAddress, auditAction: 'subevents.update' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(subEventId)) {
      throw new NotFoundError('Sub-event not found', 'SUBEVENT_NOT_FOUND');
    }
    const sub = await SubEventModel.findOne({ _id: subEventId, studioId, eventId: event._id });
    if (!sub) {
      throw new NotFoundError('Sub-event not found', 'SUBEVENT_NOT_FOUND');
    }

    if (input.startAt !== undefined) sub.startAt = input.startAt;
    if (input.endAt !== undefined) sub.endAt = input.endAt;
    if (sub.startAt && sub.endAt && sub.endAt < sub.startAt) {
      throw new ValidationError('Sub-event end time must be after start time');
    }

    if (input.title !== undefined) sub.title = input.title.trim();
    if (input.description !== undefined) sub.description = input.description;
    if (input.subEventType !== undefined) sub.subEventType = input.subEventType;
    if (input.location !== undefined) sub.location = input.location;
    if (input.sortOrder !== undefined) sub.sortOrder = input.sortOrder;
    if (input.status !== undefined) sub.status = input.status;
    if (input.inheritParentSettings !== undefined) {
      sub.inheritParentSettings = input.inheritParentSettings;
    }
    if (input.galleryConfigOverride !== undefined) {
      sub.galleryConfigOverride = input.galleryConfigOverride;
    }
    if (input.downloadConfigOverride !== undefined) {
      sub.downloadConfigOverride = input.downloadConfigOverride;
    }

    await sub.save();

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'subevents.update',
      resourceType: 'sub_event',
      resourceId: String(sub._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { eventId: String(event._id), status: sub.status },
    });

    return { subEvent: toSubEventSummary(sub) };
  }

  async reorderSubEvents(
    actor: AuthenticatedActor,
    eventId: string,
    input: ReorderSubEventsInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ subEvents: SubEventSummary[] }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.SUBEVENTS_UPDATE,
      { requestId, ipAddress, auditAction: 'subevents.reorder' }
    );
    const studioId = actor.studioId!;

    for (const id of input.orderedIds) {
      if (!mongoose.isValidObjectId(id)) {
        throw new ConflictError('Invalid sub-event ID in order list', 'INVALID_SUBEVENT_ID');
      }
    }

    await Promise.all(
      input.orderedIds.map((id, idx) =>
        SubEventModel.updateOne(
          { _id: id, studioId, eventId: event._id },
          { $set: { sortOrder: idx + 1 } }
        )
      )
    );

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'subevents.reorder',
      resourceType: 'event',
      resourceId: String(event._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { count: input.orderedIds.length },
    });

    return this.listSubEvents(actor, eventId, requestId, ipAddress);
  }
}

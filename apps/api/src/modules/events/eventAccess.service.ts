import mongoose from 'mongoose';
import {
  canAccessStudioEvent,
  STUDIO_WIDE_EVENT_ROLE_SLUGS,
  type EventAssignmentPolicyContext,
  type IEventAccessResolver,
} from '@spotmypic/permissions';
import type { AuthenticatedActor } from '@spotmypic/shared-types';
import { EventModel, type EventDocument } from '../../models/event.model.js';
import { EventAssignmentModel } from '../../models/eventAssignment.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ForbiddenError, NotFoundError } from '../../utils/errors.js';

export class EventAccessPolicyService implements IEventAccessResolver {
  async isAssignedToEvent(
    studioId: string,
    eventId: string,
    userId: string,
    subEventId?: string
  ): Promise<boolean> {
    if (!mongoose.isValidObjectId(eventId) || !mongoose.isValidObjectId(userId)) {
      return false;
    }

    const activeMembership = await StudioMembershipModel.exists({
      studioId,
      userId,
      status: 'active',
    });
    if (!activeMembership) {
      return false;
    }

    const baseFilter: Record<string, unknown> = {
      studioId,
      eventId,
      userId,
      status: 'active',
    };

    if (subEventId) {
      if (!mongoose.isValidObjectId(subEventId)) {
        return false;
      }
      baseFilter.$or = mongoose.trusted([
        { subEventId: null },
        { subEventId: new mongoose.Types.ObjectId(subEventId) },
      ]);
    }

    const match = await EventAssignmentModel.exists(baseFilter);
    return Boolean(match);
  }

  async getAssignedEventIds(studioId: string, userId: string): Promise<mongoose.Types.ObjectId[]> {
    const activeMembership = await StudioMembershipModel.exists({
      studioId,
      userId,
      status: 'active',
    });
    if (!activeMembership) {
      return [];
    }

    const rawEventIds = await EventAssignmentModel.distinct('eventId', {
      studioId: new mongoose.Types.ObjectId(studioId),
      userId: new mongoose.Types.ObjectId(userId),
      status: 'active',
    });
    return rawEventIds as mongoose.Types.ObjectId[];
  }

  async assertCanAccessEvent(
    actor: AuthenticatedActor,
    eventId: string,
    requiredPermission: string,
    options?: {
      subEventId?: string;
      requestId?: string;
      ipAddress?: string;
      auditAction?: string;
    }
  ): Promise<EventDocument> {
    const studioId = actor.studioId;
    if (!studioId || !mongoose.isValidObjectId(eventId)) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    const event = await EventModel.findOne({ _id: eventId, studioId });
    if (!event) {
      throw new NotFoundError('Event not found', 'EVENT_NOT_FOUND');
    }

    const requiresEventAssignment =
      actor.requiresEventAssignment ??
      !STUDIO_WIDE_EVENT_ROLE_SLUGS.includes(actor.roleSlug ?? '');

    const ctx: EventAssignmentPolicyContext = {
      actorId: actor.id,
      studioId,
      roleSlug: actor.roleSlug ?? '',
      requiresEventAssignment,
      permissions: actor.permissions,
    };

    const allowed = await canAccessStudioEvent(
      ctx,
      String(event._id),
      requiredPermission,
      this,
      options?.subEventId
    );

    if (!allowed) {
      await recordAudit({
        studioId,
        actorType: actor.actorType,
        actorId: actor.id,
        action: options?.auditAction ?? 'events.access',
        resourceType: 'event',
        resourceId: String(event._id),
        outcome: 'denied',
        requestId: options?.requestId,
        ipAddress: options?.ipAddress,
        metadata: {
          requiredPermission,
          requiresEventAssignment,
          subEventId: options?.subEventId,
        },
      });
      throw new ForbiddenError(
        'You do not have permission or event assignment required to access this event.',
        'EVENT_ACCESS_DENIED'
      );
    }

    return event;
  }
}

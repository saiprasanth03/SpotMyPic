import mongoose from 'mongoose';
import { STUDIO_PERMISSIONS } from '@spotmypic/permissions';
import type { AuthenticatedActor, EventAssignmentSummary } from '@spotmypic/shared-types';
import type {
  CreateEventAssignmentInput,
  UpdateEventAssignmentInput,
} from '@spotmypic/validation';
import {
  EventAssignmentModel,
  type EventAssignmentDocument,
} from '../../models/eventAssignment.model.js';
import { RoleModel } from '../../models/role.model.js';
import { StudioMembershipModel } from '../../models/studioMembership.model.js';
import { SubEventModel } from '../../models/subEvent.model.js';
import { UserModel } from '../../models/user.model.js';
import { recordAudit } from '../../utils/audit.js';
import { ConflictError, NotFoundError } from '../../utils/errors.js';
import { EventAccessPolicyService } from './eventAccess.service.js';

export class EventAssignmentService {
  private readonly accessPolicy = new EventAccessPolicyService();

  private async hydrateAssignments(
    studioId: string,
    docs: EventAssignmentDocument[]
  ): Promise<EventAssignmentSummary[]> {
    if (docs.length === 0) return [];
    const userIds = new Set<string>();
    const roleIds = new Set<string>();
    const subIds = new Set<string>();

    for (const a of docs) {
      userIds.add(String(a.userId));
      userIds.add(String(a.assignedByUserId));
      roleIds.add(String(a.roleId));
      if (a.subEventId) subIds.add(String(a.subEventId));
    }

    const [users, roles, subs] = await Promise.all([
      UserModel.find({
        _id: mongoose.trusted({ $in: [...userIds].filter((id) => mongoose.isValidObjectId(id)) }),
      })
        .select('_id name email')
        .lean(),
      RoleModel.find({
        studioId,
        _id: mongoose.trusted({ $in: [...roleIds].filter((id) => mongoose.isValidObjectId(id)) }),
      })
        .select('_id name slug')
        .lean(),
      subIds.size === 0
        ? []
        : SubEventModel.find({
            studioId,
            _id: mongoose.trusted({ $in: [...subIds] }),
          })
            .select('_id title')
            .lean(),
    ]);

    const userMap = new Map(users.map((u) => [String(u._id), u]));
    const roleMap = new Map(roles.map((r) => [String(r._id), r]));
    const subMap = new Map(subs.map((s) => [String(s._id), s.title]));

    return docs.map((a) => {
      const user = userMap.get(String(a.userId));
      const role = roleMap.get(String(a.roleId));
      const assigner = userMap.get(String(a.assignedByUserId));
      return {
        id: String(a._id),
        studioId: String(a.studioId),
        eventId: String(a.eventId),
        subEventId: a.subEventId ? String(a.subEventId) : undefined,
        subEventTitle: a.subEventId ? subMap.get(String(a.subEventId)) : undefined,
        userId: String(a.userId),
        membershipId: String(a.membershipId),
        userName: user?.name ?? 'Unknown Member',
        userEmail: user?.email ?? '',
        roleId: String(a.roleId),
        roleSlug: role?.slug ?? 'member',
        roleName: role?.name ?? 'Team Member',
        assignmentRole: a.assignmentRole,
        notes: a.notes,
        assignedByUserId: String(a.assignedByUserId),
        assignedByName: assigner?.name,
        status: a.status,
        createdAt: a.createdAt.toISOString(),
        updatedAt: a.updatedAt.toISOString(),
      };
    });
  }

  async listAssignments(
    actor: AuthenticatedActor,
    eventId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ assignments: EventAssignmentSummary[] }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_READ,
      { requestId, ipAddress, auditAction: 'events.assignments.read' }
    );
    const studioId = actor.studioId!;

    const docs = await EventAssignmentModel.find({
      studioId,
      eventId: event._id,
      status: 'active',
    }).sort({ createdAt: -1 });

    const assignments = await this.hydrateAssignments(studioId, docs);
    return { assignments };
  }

  async assignMember(
    actor: AuthenticatedActor,
    eventId: string,
    input: CreateEventAssignmentInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ assignment: EventAssignmentSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS,
      { requestId, ipAddress, auditAction: 'events.assignments.create' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(input.userId)) {
      throw new NotFoundError('Team member not found in this studio', 'MEMBER_NOT_FOUND');
    }

    const membership = await StudioMembershipModel.findOne({
      studioId,
      userId: input.userId,
      status: 'active',
    });
    if (!membership) {
      throw new NotFoundError(
        'Only active team members of this studio can be assigned to events',
        'ACTIVE_STUDIO_MEMBER_REQUIRED'
      );
    }

    let subEventObjectId: mongoose.Types.ObjectId | null = null;
    if (input.subEventId) {
      if (!mongoose.isValidObjectId(input.subEventId)) {
        throw new NotFoundError('Sub-event not found', 'SUBEVENT_NOT_FOUND');
      }
      const sub = await SubEventModel.findOne({
        _id: input.subEventId,
        studioId,
        eventId: event._id,
      }).lean();
      if (!sub) {
        throw new NotFoundError('Sub-event does not belong to this event', 'SUBEVENT_NOT_FOUND');
      }
      subEventObjectId = sub._id;
    }

    let assignment: EventAssignmentDocument;
    try {
      assignment = await EventAssignmentModel.create({
        studioId,
        eventId: event._id,
        subEventId: subEventObjectId,
        userId: membership.userId,
        membershipId: membership._id,
        roleId: membership.roleId,
        assignmentRole: input.assignmentRole,
        notes: input.notes,
        assignedByUserId: actor.id,
        status: 'active',
      });
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        throw new ConflictError(
          'This team member is already assigned to the selected scope of this event',
          'ASSIGNMENT_ALREADY_EXISTS'
        );
      }
      throw err;
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'events.assignments.create',
      resourceType: 'event_assignment',
      resourceId: String(assignment._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: {
        eventId: String(event._id),
        targetUserId: String(membership.userId),
        subEventId: subEventObjectId ? String(subEventObjectId) : undefined,
        assignmentRole: assignment.assignmentRole,
      },
    });

    const [hydrated] = await this.hydrateAssignments(studioId, [assignment]);
    return { assignment: hydrated! };
  }

  async updateAssignment(
    actor: AuthenticatedActor,
    eventId: string,
    assignmentId: string,
    input: UpdateEventAssignmentInput,
    requestId?: string,
    ipAddress?: string
  ): Promise<{ assignment: EventAssignmentSummary }> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS,
      { requestId, ipAddress, auditAction: 'events.assignments.update' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(assignmentId)) {
      throw new NotFoundError('Assignment not found', 'ASSIGNMENT_NOT_FOUND');
    }

    const assignment = await EventAssignmentModel.findOne({
      _id: assignmentId,
      studioId,
      eventId: event._id,
      status: 'active',
    });
    if (!assignment) {
      throw new NotFoundError('Assignment not found', 'ASSIGNMENT_NOT_FOUND');
    }

    if (input.subEventId !== undefined) {
      if (input.subEventId === null) {
        assignment.subEventId = null;
      } else {
        if (!mongoose.isValidObjectId(input.subEventId)) {
          throw new NotFoundError('Sub-event not found', 'SUBEVENT_NOT_FOUND');
        }
        const sub = await SubEventModel.findOne({
          _id: input.subEventId,
          studioId,
          eventId: event._id,
        }).lean();
        if (!sub) {
          throw new NotFoundError('Sub-event does not belong to this event', 'SUBEVENT_NOT_FOUND');
        }
        assignment.subEventId = sub._id;
      }
    }

    if (input.assignmentRole !== undefined) assignment.assignmentRole = input.assignmentRole;
    if (input.notes !== undefined) assignment.notes = input.notes;

    try {
      await assignment.save();
    } catch (err: unknown) {
      if ((err as { code?: number })?.code === 11000) {
        throw new ConflictError(
          'This team member is already assigned to that scope',
          'ASSIGNMENT_ALREADY_EXISTS'
        );
      }
      throw err;
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'events.assignments.update',
      resourceType: 'event_assignment',
      resourceId: String(assignment._id),
      outcome: 'success',
      requestId,
      ipAddress,
    });

    const [hydrated] = await this.hydrateAssignments(studioId, [assignment]);
    return { assignment: hydrated! };
  }

  async removeAssignment(
    actor: AuthenticatedActor,
    eventId: string,
    assignmentId: string,
    requestId?: string,
    ipAddress?: string
  ): Promise<void> {
    const event = await this.accessPolicy.assertCanAccessEvent(
      actor,
      eventId,
      STUDIO_PERMISSIONS.EVENTS_ASSIGN_MEMBERS,
      { requestId, ipAddress, auditAction: 'events.assignments.remove' }
    );
    const studioId = actor.studioId!;

    if (!mongoose.isValidObjectId(assignmentId)) {
      throw new NotFoundError('Assignment not found', 'ASSIGNMENT_NOT_FOUND');
    }

    const assignment = await EventAssignmentModel.findOneAndUpdate(
      { _id: assignmentId, studioId, eventId: event._id, status: 'active' },
      { $set: { status: 'removed', removedAt: new Date() } },
      { new: true }
    );
    if (!assignment) {
      throw new NotFoundError('Assignment not found', 'ASSIGNMENT_NOT_FOUND');
    }

    await recordAudit({
      studioId,
      actorType: actor.actorType,
      actorId: actor.id,
      action: 'events.assignments.remove',
      resourceType: 'event_assignment',
      resourceId: String(assignment._id),
      outcome: 'success',
      requestId,
      ipAddress,
      metadata: { eventId: String(event._id), targetUserId: String(assignment.userId) },
    });
  }
}

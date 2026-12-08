import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { EventAssignmentRole } from '@spotmypic/shared-types';

export interface EventAssignmentDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  subEventId?: Types.ObjectId | null;
  userId: Types.ObjectId;
  membershipId: Types.ObjectId;
  roleId: Types.ObjectId;
  assignmentRole: EventAssignmentRole;
  notes?: string;
  assignedByUserId: Types.ObjectId;
  status: 'active' | 'removed';
  removedAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const eventAssignmentSchema = new Schema<EventAssignmentDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    subEventId: { type: Schema.Types.ObjectId, ref: 'SubEvent', default: null },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    membershipId: { type: Schema.Types.ObjectId, ref: 'StudioMembership', required: true },
    roleId: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    assignmentRole: {
      type: String,
      required: true,
      enum: ['lead_photographer', 'photographer', 'videographer', 'editor', 'event_coordinator', 'viewer'],
      default: 'photographer',
    },
    notes: { type: String, trim: true },
    assignedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    status: {
      type: String,
      required: true,
      enum: ['active', 'removed'],
      default: 'active',
    },
    removedAt: { type: Date },
  },
  { timestamps: true, collection: 'eventAssignments' }
);

eventAssignmentSchema.index({ studioId: 1, eventId: 1, userId: 1, status: 1 });
eventAssignmentSchema.index({ studioId: 1, userId: 1, status: 1 });
eventAssignmentSchema.index(
  { studioId: 1, eventId: 1, subEventId: 1, userId: 1 },
  {
    unique: true,
    partialFilterExpression: { status: 'active' },
  }
);

export const EventAssignmentModel: Model<EventAssignmentDocument> =
  (mongoose.models.EventAssignment as Model<EventAssignmentDocument> | undefined) ||
  mongoose.model<EventAssignmentDocument>('EventAssignment', eventAssignmentSchema);

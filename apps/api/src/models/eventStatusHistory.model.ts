import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { EventStatus } from '@spotmypic/shared-types';

export interface EventStatusHistoryDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  fromStatus?: EventStatus;
  toStatus: EventStatus;
  reason?: string;
  changedByUserId: Types.ObjectId;
  changedByName?: string;
  createdAt: Date;
}

const eventStatusHistorySchema = new Schema<EventStatusHistoryDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    fromStatus: {
      type: String,
      enum: ['draft', 'scheduled', 'live', 'paused', 'completed', 'expired', 'archived', 'cancelled'],
    },
    toStatus: {
      type: String,
      required: true,
      enum: ['draft', 'scheduled', 'live', 'paused', 'completed', 'expired', 'archived', 'cancelled'],
    },
    reason: { type: String, trim: true },
    changedByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    changedByName: { type: String, trim: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'eventStatusHistories' }
);

eventStatusHistorySchema.index({ studioId: 1, eventId: 1, createdAt: -1 });

export const EventStatusHistoryModel: Model<EventStatusHistoryDocument> =
  (mongoose.models.EventStatusHistory as Model<EventStatusHistoryDocument> | undefined) ||
  mongoose.model<EventStatusHistoryDocument>('EventStatusHistory', eventStatusHistorySchema);

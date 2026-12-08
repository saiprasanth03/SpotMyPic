import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { EventAccessLinkStatus, EventAccessLinkType } from '@spotmypic/shared-types';

export interface EventAccessLinkDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  subEventId?: Types.ObjectId;
  linkType: EventAccessLinkType;
  label: string;
  token: string;
  tokenHash: string;
  targetUrl: string;
  status: EventAccessLinkStatus;
  expiresAt?: Date;
  scanCount: number;
  lastScannedAt?: Date;
  revokedAt?: Date;
  revokedByUserId?: Types.ObjectId;
  revokedReason?: string;
  createdByUserId: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const eventAccessLinkSchema = new Schema<EventAccessLinkDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    subEventId: { type: Schema.Types.ObjectId, ref: 'SubEvent' },
    linkType: {
      type: String,
      required: true,
      enum: ['event_guest_qr', 'sub_event_guest_qr', 'photographer_pairing', 'host_portal'],
      default: 'event_guest_qr',
    },
    label: { type: String, required: true, trim: true },
    token: { type: String, required: true, unique: true },
    tokenHash: { type: String, required: true, unique: true },
    targetUrl: { type: String, required: true },
    status: {
      type: String,
      required: true,
      enum: ['active', 'revoked', 'expired'],
      default: 'active',
    },
    expiresAt: { type: Date },
    scanCount: { type: Number, default: 0, min: 0 },
    lastScannedAt: { type: Date },
    revokedAt: { type: Date },
    revokedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    revokedReason: { type: String, trim: true },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
  },
  { timestamps: true, collection: 'eventAccessLinks' }
);

eventAccessLinkSchema.index({ studioId: 1, eventId: 1, status: 1 });

export const EventAccessLinkModel: Model<EventAccessLinkDocument> =
  (mongoose.models.EventAccessLink as Model<EventAccessLinkDocument> | undefined) ||
  mongoose.model<EventAccessLinkDocument>('EventAccessLink', eventAccessLinkSchema);

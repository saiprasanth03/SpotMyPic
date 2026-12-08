import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface MediaUsageRecordDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  mediaId: Types.ObjectId;
  operationType:
    | 'upload_reserve'
    | 'upload_settle'
    | 'upload_release'
    | 'derivatives_commit'
    | 'media_delete';
  reservedBytesDelta: number;
  actualStoredBytesDelta: number;
  idempotencyReference: string;
  createdAt: Date;
}

const mediaUsageRecordSchema = new Schema<MediaUsageRecordDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    mediaId: { type: Schema.Types.ObjectId, ref: 'Media', required: true },
    operationType: {
      type: String,
      required: true,
      enum: ['upload_reserve', 'upload_settle', 'upload_release', 'derivatives_commit', 'media_delete'],
    },
    reservedBytesDelta: { type: Number, required: true, default: 0 },
    actualStoredBytesDelta: { type: Number, required: true, default: 0 },
    idempotencyReference: { type: String, required: true, unique: true },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'mediaUsageRecords' }
);

mediaUsageRecordSchema.index({ studioId: 1, eventId: 1, createdAt: -1 });

export const MediaUsageRecordModel: Model<MediaUsageRecordDocument> =
  (mongoose.models.MediaUsageRecord as Model<MediaUsageRecordDocument> | undefined) ||
  mongoose.model<MediaUsageRecordDocument>('MediaUsageRecord', mediaUsageRecordSchema);

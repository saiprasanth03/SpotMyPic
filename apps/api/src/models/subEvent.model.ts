import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { EventDownloadConfig, EventGalleryConfig, SubEventStatus } from '@spotmypic/shared-types';

export interface SubEventDocument extends Document {
  studioId: Types.ObjectId;
  eventId: Types.ObjectId;
  title: string;
  slug: string;
  description?: string;
  subEventType?: string;
  location?: string;
  startAt?: Date;
  endAt?: Date;
  sortOrder: number;
  status: SubEventStatus;
  inheritParentSettings: boolean;
  galleryConfigOverride?: Partial<EventGalleryConfig>;
  downloadConfigOverride?: Partial<EventDownloadConfig>;
  createdAt: Date;
  updatedAt: Date;
}

const subEventSchema = new Schema<SubEventDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    eventId: { type: Schema.Types.ObjectId, ref: 'Event', required: true },
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    description: { type: String, trim: true },
    subEventType: { type: String, trim: true },
    location: { type: String, trim: true },
    startAt: { type: Date },
    endAt: { type: Date },
    sortOrder: { type: Number, required: true, default: 0 },
    status: {
      type: String,
      required: true,
      enum: ['draft', 'scheduled', 'live', 'paused', 'completed', 'archived', 'cancelled'],
      default: 'scheduled',
    },
    inheritParentSettings: { type: Boolean, default: true },
    galleryConfigOverride: { type: Schema.Types.Mixed },
    downloadConfigOverride: { type: Schema.Types.Mixed },
  },
  { timestamps: true, collection: 'subEvents' }
);

subEventSchema.index({ studioId: 1, eventId: 1, slug: 1 }, { unique: true });
subEventSchema.index({ studioId: 1, eventId: 1, sortOrder: 1 });

export const SubEventModel: Model<SubEventDocument> =
  (mongoose.models.SubEvent as Model<SubEventDocument> | undefined) ||
  mongoose.model<SubEventDocument>('SubEvent', subEventSchema);

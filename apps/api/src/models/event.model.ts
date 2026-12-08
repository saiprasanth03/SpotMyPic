import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type {
  BuiltInEventType,
  EventBrandingConfig,
  EventDownloadConfig,
  EventGalleryConfig,
  EventHostContact,
  EventRetentionConfig,
  EventStatus,
} from '@spotmypic/shared-types';

export interface EventDocument extends Document {
  studioId: Types.ObjectId;
  title: string;
  slug: string;
  eventType: BuiltInEventType;
  customEventTypeLabel?: string;
  description?: string;
  venueName?: string;
  venueAddress?: string;
  city?: string;
  timezone: string;
  startAt: Date;
  endAt: Date;
  status: EventStatus;
  hosts: EventHostContact[];
  expectedGuestCount?: number;
  galleryConfig: EventGalleryConfig;
  downloadConfig: EventDownloadConfig;
  retentionConfig: EventRetentionConfig;
  brandingConfig: EventBrandingConfig;
  createdByUserId: Types.ObjectId;
  archivedAt?: Date;
  cancelledAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const eventHostSchema = new Schema<EventHostContact>(
  {
    name: { type: String, required: true, trim: true },
    roleLabel: { type: String, trim: true },
    email: { type: String, trim: true, lowercase: true },
    phone: { type: String, trim: true },
  },
  { _id: false }
);

const eventSchema = new Schema<EventDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    title: { type: String, required: true, trim: true },
    slug: { type: String, required: true, trim: true, lowercase: true },
    eventType: {
      type: String,
      required: true,
      enum: [
        'wedding',
        'engagement',
        'haldi',
        'mehendi',
        'sangeet',
        'reception',
        'birthday_party',
        'corporate_event',
        'college_festival',
        'school_event',
        'graduation',
        'conference',
        'seminar',
        'sports_event',
        'concert',
        'cultural_event',
        'religious_ceremony',
        'anniversary',
        'product_launch',
        'exhibition',
        'private_party',
        'custom',
      ],
    },
    customEventTypeLabel: { type: String, trim: true },
    description: { type: String, trim: true },
    venueName: { type: String, trim: true },
    venueAddress: { type: String, trim: true },
    city: { type: String, trim: true },
    timezone: { type: String, required: true, default: 'Asia/Kolkata' },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    status: {
      type: String,
      required: true,
      enum: ['draft', 'scheduled', 'live', 'paused', 'completed', 'expired', 'archived', 'cancelled'],
      default: 'draft',
    },
    hosts: { type: [eventHostSchema], default: [] },
    expectedGuestCount: { type: Number },
    galleryConfig: {
      approvalMode: { type: String, enum: ['auto', 'manual'], default: 'manual' },
      guestAccessMode: {
        type: String,
        enum: ['selfie_only', 'non_biometric', 'hybrid', 'host_only'],
        default: 'hybrid',
      },
      selfieRequired: { type: Boolean, default: false },
      guestUploadEnabled: { type: Boolean, default: false },
      aiDiscoveryEnabled: { type: Boolean, default: true },
      watermarkEnabled: { type: Boolean, default: false },
      watermarkText: { type: String, trim: true },
    },
    downloadConfig: {
      originalPhotoAllowed: { type: Boolean, default: false },
      compressedPhotoAllowed: { type: Boolean, default: true },
      videoAllowed: { type: Boolean, default: true },
      clipAllowed: { type: Boolean, default: true },
      bulkZipAllowed: { type: Boolean, default: true },
      maxZipItems: { type: Number, default: 100 },
      watermarkOnFreeDownloads: { type: Boolean, default: false },
    },
    retentionConfig: {
      inheritStudioPolicy: { type: Boolean, default: true },
      originalPhotoDays: { type: Number, default: 7 },
      compressedPhotoDays: { type: Number, default: 15 },
      videoDays: { type: Number, default: 7 },
      clipDays: { type: Number, default: 7 },
      zipHours: { type: Number, default: 24 },
      biometricDays: { type: Number, default: 7 },
      autoDeleteEnabled: { type: Boolean, default: true },
    },
    brandingConfig: {
      primaryColor: { type: String, trim: true },
      accentColor: { type: String, trim: true },
      coverImageUrl: { type: String, trim: true },
      studioLogoUrl: { type: String, trim: true },
      welcomeMessage: { type: String, trim: true },
      hostSignature: { type: String, trim: true },
      customFooterNote: { type: String, trim: true },
    },
    createdByUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    archivedAt: { type: Date },
    cancelledAt: { type: Date },
  },
  { timestamps: true, collection: 'events' }
);

eventSchema.index({ studioId: 1, slug: 1 }, { unique: true });
eventSchema.index({ studioId: 1, status: 1, startAt: -1 });
eventSchema.index({ studioId: 1, eventType: 1 });
eventSchema.index({ status: 1, createdAt: -1 });

export const EventModel: Model<EventDocument> =
  (mongoose.models.Event as Model<EventDocument> | undefined) ||
  mongoose.model<EventDocument>('Event', eventSchema);

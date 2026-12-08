import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { StudioStatus } from '@spotmypic/shared-types';

export interface StudioDocument extends Document {
  name: string;
  slug: string;
  status: StudioStatus;
  ownerUserId: Types.ObjectId;
  createdByAdminId: Types.ObjectId;
  enabledFeatures: string[];
  branding: {
    logoUrl?: string;
    primaryColor: string;
    secondaryColor: string;
    welcomeMessage?: string;
  };
  createdAt: Date;
  updatedAt: Date;
}

const studioSchema = new Schema<StudioDocument>(
  {
    name: { type: String, required: true, trim: true },
    slug: { type: String, required: true, unique: true, lowercase: true, trim: true },
    status: {
      type: String,
      enum: ['pending', 'active', 'suspended', 'archived'],
      default: 'active',
    },
    ownerUserId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    createdByAdminId: { type: Schema.Types.ObjectId, ref: 'PlatformAdmin', required: true },
    enabledFeatures: { type: [String], default: [] },
    branding: {
      logoUrl: { type: String },
      primaryColor: { type: String, default: '#0F172A' },
      secondaryColor: { type: String, default: '#D97706' },
      welcomeMessage: { type: String },
    },
  },
  { timestamps: true, collection: 'studios' }
);

studioSchema.index({ status: 1, createdAt: -1 });

export const StudioModel: Model<StudioDocument> =
  (mongoose.models.Studio as Model<StudioDocument> | undefined) ||
  mongoose.model<StudioDocument>('Studio', studioSchema);

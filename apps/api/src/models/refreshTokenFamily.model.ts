import mongoose, { Schema, type Document, type Model } from 'mongoose';
import type { ActorType } from '@spotmypic/shared-types';

export interface RefreshTokenFamilyDocument extends Document {
  familyId: string;
  actorId: string;
  actorType: ActorType;
  studioId: string | null;
  deviceId?: string;
  currentTokenHash: string;
  revoked: boolean;
  revokedReason?: string;
  expiresAt: Date;
  createdAt: Date;
  updatedAt: Date;
}

const refreshTokenFamilySchema = new Schema<RefreshTokenFamilyDocument>(
  {
    familyId: { type: String, required: true, unique: true },
    actorId: { type: String, required: true },
    actorType: {
      type: String,
      enum: ['platform_admin', 'studio_user', 'guest', 'host'],
      required: true,
    },
    studioId: { type: String, default: null },
    deviceId: { type: String, trim: true },
    currentTokenHash: { type: String, required: true },
    revoked: { type: Boolean, default: false },
    revokedReason: { type: String },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: 'refreshTokenFamilies' }
);

refreshTokenFamilySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });
refreshTokenFamilySchema.index({ actorId: 1, revoked: 1 });
refreshTokenFamilySchema.index({ studioId: 1, deviceId: 1, revoked: 1 });

export const RefreshTokenFamilyModel: Model<RefreshTokenFamilyDocument> =
  (mongoose.models.RefreshTokenFamily as Model<RefreshTokenFamilyDocument> | undefined) ||
  mongoose.model<RefreshTokenFamilyDocument>('RefreshTokenFamily', refreshTokenFamilySchema);

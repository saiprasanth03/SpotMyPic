import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface PlatformAdminDocument extends Document {
  email: string;
  name: string;
  passwordHash: string;
  roleSlug: 'master_super_admin' | 'platform_support';
  status: 'active' | 'suspended';
  mfaEnabled: boolean;
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const platformAdminSchema = new Schema<PlatformAdminDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    passwordHash: { type: String, required: true },
    roleSlug: {
      type: String,
      enum: ['master_super_admin', 'platform_support'],
      default: 'master_super_admin',
    },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    mfaEnabled: { type: Boolean, default: false },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: 'platformAdmins' }
);

export const PlatformAdminModel: Model<PlatformAdminDocument> =
  (mongoose.models.PlatformAdmin as Model<PlatformAdminDocument> | undefined) ||
  mongoose.model<PlatformAdminDocument>('PlatformAdmin', platformAdminSchema);

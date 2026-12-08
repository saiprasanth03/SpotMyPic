import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { DevicePlatform, DeviceStatus } from '@spotmypic/shared-types';

export interface StudioDeviceDocument extends Document {
  deviceId: string;
  studioId: Types.ObjectId;
  membershipId: Types.ObjectId;
  userId: Types.ObjectId;
  deviceName: string;
  platform: DevicePlatform;
  osVersion?: string;
  appVersion: string;
  deviceFingerprintHash?: string;
  status: DeviceStatus;
  activeEventId?: Types.ObjectId | null;
  pendingUploadCount: number;
  lastHeartbeatAt?: Date;
  lastAuthenticatedAt: Date;
  registeredAt: Date;
  revokedAt?: Date;
  revokedByUserId?: Types.ObjectId;
  revokedReason?: string;
  createdAt: Date;
  updatedAt: Date;
}

const studioDeviceSchema = new Schema<StudioDeviceDocument>(
  {
    deviceId: { type: String, required: true, unique: true, trim: true },
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    membershipId: {
      type: Schema.Types.ObjectId,
      ref: 'StudioMembership',
      required: true,
    },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    deviceName: { type: String, required: true, trim: true, maxlength: 120 },
    platform: {
      type: String,
      required: true,
      enum: ['win32', 'darwin', 'linux', 'unknown'],
      default: 'unknown',
    },
    osVersion: { type: String, trim: true, maxlength: 80 },
    appVersion: { type: String, required: true, trim: true, default: '0.1.0' },
    deviceFingerprintHash: { type: String, trim: true },
    status: {
      type: String,
      required: true,
      enum: ['active', 'offline', 'suspended', 'revoked'],
      default: 'active',
    },
    activeEventId: { type: Schema.Types.ObjectId, ref: 'Event', default: null },
    pendingUploadCount: { type: Number, default: 0, min: 0 },
    lastHeartbeatAt: { type: Date },
    lastAuthenticatedAt: { type: Date, required: true, default: () => new Date() },
    registeredAt: { type: Date, required: true, default: () => new Date() },
    revokedAt: { type: Date },
    revokedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    revokedReason: { type: String, trim: true, maxlength: 300 },
  },
  { timestamps: true, collection: 'studioDevices' }
);

studioDeviceSchema.index({ studioId: 1, status: 1, updatedAt: -1 });
studioDeviceSchema.index({ studioId: 1, userId: 1, status: 1 });
studioDeviceSchema.index({ studioId: 1, membershipId: 1, status: 1 });

export const StudioDeviceModel: Model<StudioDeviceDocument> =
  (mongoose.models.StudioDevice as Model<StudioDeviceDocument> | undefined) ||
  mongoose.model<StudioDeviceDocument>('StudioDevice', studioDeviceSchema);

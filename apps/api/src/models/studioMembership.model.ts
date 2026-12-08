import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { MembershipStatus } from '@spotmypic/shared-types';

export interface StudioMembershipDocument extends Document {
  studioId: Types.ObjectId;
  userId: Types.ObjectId;
  roleId: Types.ObjectId;
  roleSlug: string;
  status: MembershipStatus;
  invitedBy?: Types.ObjectId;
  assignedBy?: Types.ObjectId;
  suspendedAt?: Date;
  suspendedBy?: Types.ObjectId;
  activatedAt?: Date;
  removedAt?: Date;
  removedBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const studioMembershipSchema = new Schema<StudioMembershipDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    userId: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    roleId: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    roleSlug: { type: String, required: true },
    status: {
      type: String,
      enum: ['invited', 'active', 'suspended', 'removed'],
      default: 'active',
    },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    assignedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    suspendedAt: { type: Date },
    suspendedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    activatedAt: { type: Date },
    removedAt: { type: Date },
    removedBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'studioMemberships' }
);

studioMembershipSchema.index({ studioId: 1, userId: 1 }, { unique: true });
studioMembershipSchema.index({ studioId: 1, status: 1, roleId: 1 });
studioMembershipSchema.index({ userId: 1, status: 1 });

export const StudioMembershipModel: Model<StudioMembershipDocument> =
  (mongoose.models.StudioMembership as Model<StudioMembershipDocument> | undefined) ||
  mongoose.model<StudioMembershipDocument>('StudioMembership', studioMembershipSchema);

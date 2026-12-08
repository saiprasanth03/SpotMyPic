import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';
import type { InvitationStatus } from '@spotmypic/shared-types';

export interface TeamInvitationDocument extends Document {
  studioId: Types.ObjectId;
  name: string;
  email: string;
  phone?: string;
  roleId: Types.ObjectId;
  roleSlug: string;
  tokenHash: string;
  status: InvitationStatus;
  expiresAt: Date;
  invitedBy: Types.ObjectId;
  acceptedByUserId?: Types.ObjectId;
  acceptedAt?: Date;
  revokedAt?: Date;
  revokedBy?: Types.ObjectId;
  resentAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const teamInvitationSchema = new Schema<TeamInvitationDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true },
    name: { type: String, required: true, trim: true },
    email: { type: String, required: true, lowercase: true, trim: true },
    phone: { type: String, trim: true },
    roleId: { type: Schema.Types.ObjectId, ref: 'Role', required: true },
    roleSlug: { type: String, required: true },
    tokenHash: { type: String, required: true, unique: true },
    status: {
      type: String,
      enum: ['pending', 'accepted', 'revoked', 'expired'],
      default: 'pending',
    },
    expiresAt: { type: Date, required: true },
    invitedBy: { type: Schema.Types.ObjectId, ref: 'User', required: true },
    acceptedByUserId: { type: Schema.Types.ObjectId, ref: 'User' },
    acceptedAt: { type: Date },
    revokedAt: { type: Date },
    revokedBy: { type: Schema.Types.ObjectId, ref: 'User' },
    resentAt: { type: Date },
  },
  { timestamps: true, collection: 'teamInvitations' }
);

teamInvitationSchema.index(
  { studioId: 1, email: 1 },
  { unique: true, partialFilterExpression: { status: 'pending' } }
);
teamInvitationSchema.index({ studioId: 1, status: 1, createdAt: -1 });

export const TeamInvitationModel: Model<TeamInvitationDocument> =
  (mongoose.models.TeamInvitation as Model<TeamInvitationDocument> | undefined) ||
  mongoose.model<TeamInvitationDocument>('TeamInvitation', teamInvitationSchema);

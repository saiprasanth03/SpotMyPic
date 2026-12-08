import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface AuditLogDocument extends Document {
  studioId: string | null;
  actorType: string;
  actorId: string;
  action: string;
  resourceType: string;
  resourceId?: string;
  outcome: 'success' | 'denied' | 'error';
  requestId?: string;
  metadata?: Record<string, unknown>;
  ipAddressHash?: string;
  createdAt: Date;
}

const auditLogSchema = new Schema<AuditLogDocument>(
  {
    studioId: { type: String, default: null },
    actorType: { type: String, required: true },
    actorId: { type: String, required: true },
    action: { type: String, required: true },
    resourceType: { type: String, required: true },
    resourceId: { type: String },
    outcome: { type: String, enum: ['success', 'denied', 'error'], required: true },
    requestId: { type: String },
    metadata: { type: Schema.Types.Mixed },
    ipAddressHash: { type: String },
  },
  { timestamps: { createdAt: true, updatedAt: false }, collection: 'auditLogs' }
);

auditLogSchema.index({ studioId: 1, createdAt: -1 });
auditLogSchema.index({ actorId: 1, createdAt: -1 });

export const AuditLogModel: Model<AuditLogDocument> =
  (mongoose.models.AuditLog as Model<AuditLogDocument> | undefined) ||
  mongoose.model<AuditLogDocument>('AuditLog', auditLogSchema);

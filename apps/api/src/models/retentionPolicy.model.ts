import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface RetentionPolicyDocument extends Document {
  studioId: Types.ObjectId;
  originalPhotoDays: number;
  compressedPhotoDays: number;
  videoDays: number;
  clipDays: number;
  zipHours: number;
  biometricDays: number;
  createdAt: Date;
  updatedAt: Date;
}

const retentionPolicySchema = new Schema<RetentionPolicyDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', required: true, unique: true },
    originalPhotoDays: { type: Number, required: true, default: 7 },
    compressedPhotoDays: { type: Number, required: true, default: 15 },
    videoDays: { type: Number, required: true, default: 7 },
    clipDays: { type: Number, required: true, default: 7 },
    zipHours: { type: Number, required: true, default: 24 },
    biometricDays: { type: Number, required: true, default: 7 },
  },
  { timestamps: true, collection: 'retentionPolicies' }
);

export const RetentionPolicyModel: Model<RetentionPolicyDocument> =
  (mongoose.models.RetentionPolicy as Model<RetentionPolicyDocument> | undefined) ||
  mongoose.model<RetentionPolicyDocument>('RetentionPolicy', retentionPolicySchema);

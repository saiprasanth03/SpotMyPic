import mongoose, { Schema, type Document, type Model, type Types } from 'mongoose';

export interface RoleDocument extends Document {
  studioId: Types.ObjectId | null;
  name: string;
  normalizedName: string;
  slug: string;
  isSystem: boolean;
  isProtected: boolean;
  requiresEventAssignment: boolean;
  permissions: string[];
  description?: string;
  createdBy?: Types.ObjectId;
  createdAt: Date;
  updatedAt: Date;
}

const roleSchema = new Schema<RoleDocument>(
  {
    studioId: { type: Schema.Types.ObjectId, ref: 'Studio', default: null },
    name: { type: String, required: true, trim: true },
    normalizedName: { type: String, required: true, lowercase: true, trim: true },
    slug: { type: String, required: true, lowercase: true, trim: true },
    isSystem: { type: Boolean, default: false },
    isProtected: { type: Boolean, default: false },
    requiresEventAssignment: { type: Boolean, default: false },
    permissions: { type: [String], default: [] },
    description: { type: String },
    createdBy: { type: Schema.Types.ObjectId, ref: 'User' },
  },
  { timestamps: true, collection: 'roles' }
);

roleSchema.index({ studioId: 1, slug: 1 }, { unique: true });
roleSchema.index({ studioId: 1, normalizedName: 1 }, { unique: true });

export const RoleModel: Model<RoleDocument> =
  (mongoose.models.Role as Model<RoleDocument> | undefined) ||
  mongoose.model<RoleDocument>('Role', roleSchema);

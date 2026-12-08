import mongoose, { Schema, type Document, type Model } from 'mongoose';

export interface UserDocument extends Document {
  email: string;
  name: string;
  phone?: string;
  avatarUrl?: string;
  passwordHash: string;
  status: 'active' | 'suspended';
  lastLoginAt?: Date;
  createdAt: Date;
  updatedAt: Date;
}

const userSchema = new Schema<UserDocument>(
  {
    email: { type: String, required: true, unique: true, lowercase: true, trim: true },
    name: { type: String, required: true, trim: true },
    phone: { type: String, trim: true },
    avatarUrl: { type: String, trim: true },
    passwordHash: { type: String, required: true },
    status: { type: String, enum: ['active', 'suspended'], default: 'active' },
    lastLoginAt: { type: Date },
  },
  { timestamps: true, collection: 'users' }
);

userSchema.index({ phone: 1 }, { sparse: true });

export const UserModel: Model<UserDocument> =
  (mongoose.models.User as Model<UserDocument> | undefined) ||
  mongoose.model<UserDocument>('User', userSchema);

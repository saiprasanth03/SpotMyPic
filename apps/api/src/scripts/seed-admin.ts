import { loadConfig } from '../config/env.js';
import { createLogger } from '../config/logger.js';
import { connectDatabase, disconnectDatabase } from '../config/database.js';
import { PlatformAdminModel } from '../models/platformAdmin.model.js';
import { hashPassword } from '../utils/password.js';

async function seedAdmin() {
  const { env } = loadConfig();
  const logger = createLogger(env.NODE_ENV);
  const email = (process.env.SEED_ADMIN_EMAIL || 'admin@luminasync.local').toLowerCase().trim();
  const password = process.env.SEED_ADMIN_PASSWORD;
  const name = process.env.SEED_ADMIN_NAME || 'Platform Master Admin';

  if (!password || password.length < 10) {
    throw new Error('SEED_ADMIN_PASSWORD must be set and at least 10 characters long');
  }

  await connectDatabase(env.MONGODB_URI, logger);

  try {
    const existing = await PlatformAdminModel.findOne({ email });
    if (existing) {
      logger.info({ email }, 'Master Super Admin already exists; skipping creation');
      return;
    }

    const passwordHash = await hashPassword(password);
    await PlatformAdminModel.create({
      email,
      name,
      passwordHash,
      roleSlug: 'master_super_admin',
      status: 'active',
    });

    logger.info({ email }, 'Seeded Master Super Admin successfully');
  } finally {
    await disconnectDatabase();
  }
}

seedAdmin().catch((err) => {
  console.error('Failed to seed Master Super Admin:', err);
  process.exit(1);
});

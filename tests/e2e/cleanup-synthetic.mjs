import fs from 'node:fs/promises';
import path from 'node:path';
import mongoose from 'mongoose';

/**
 * Cleans up ONLY synthetic studios, users, and related DB/local-storage records created by a single E2E run.
 * User-owned development studios and unrelated records are never touched.
 */
export async function cleanupSyntheticRunRecords({
  mongoUri = process.env.MONGODB_URI || 'mongodb://127.0.0.1:27017/spotmypic_dev',
  localStorageRoot = process.env.LOCAL_STORAGE_ROOT || './.local-storage',
  studioSlugs = [],
  userEmails = [],
}) {
  if (!studioSlugs.length && !userEmails.length) return;
  const conn = await mongoose.createConnection(mongoUri).asPromise();
  try {
    const db = conn.db;
    const studios = studioSlugs.length
      ? await db
          .collection('studios')
          .find({ slug: { $in: studioSlugs } })
          .project({ _id: 1 })
          .toArray()
      : [];
    const studioIds = studios.map((s) => s._id);

    if (studioIds.length > 0) {
      const studioScopedCollections = [
        'studioquotas',
        'retentionpolicies',
        'roles',
        'studiomemberships',
        'teaminvitations',
        'events',
        'subevents',
        'eventassignments',
        'eventaccesslinks',
        'eventstatushistories',
        'media',
        'mediavariants',
        'uploadsessions',
        'processingjobs',
        'mediausagerecords',
        'studioDevices',
        'studiodevices',
        'auditlogs',
      ];
      await Promise.all(
        studioScopedCollections.map((col) =>
          db
            .collection(col)
            .deleteMany({ studioId: { $in: studioIds } })
            .catch(() => {})
        )
      );
      await db.collection('studios').deleteMany({ _id: { $in: studioIds } });

      // Remove only test studio folders from local media storage
      for (const sid of studioIds) {
        const dir = path.resolve(localStorageRoot, 'media', 'studios', String(sid));
        await fs.rm(dir, { recursive: true, force: true }).catch(() => {});
      }
    }

    if (userEmails.length > 0) {
      const normalized = userEmails.map((e) => e.toLowerCase());
      const users = await db
        .collection('users')
        .find({ email: { $in: normalized } })
        .project({ _id: 1 })
        .toArray();
      const userIds = users.map((u) => u._id.toString());
      if (userIds.length > 0) {
        await db.collection('refreshtokenfamilies').deleteMany({ actorId: { $in: userIds } });
        await db.collection('studiomemberships').deleteMany({ userId: { $in: users.map((u) => u._id) } });
      }
      await db.collection('users').deleteMany({ email: { $in: normalized } });
    }
  } finally {
    await conn.close();
  }
}

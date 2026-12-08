import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { MongoMemoryServer } from 'mongodb-memory-server';

const currentDir = path.dirname(fileURLToPath(import.meta.url));
const repoRoot = path.resolve(currentDir, '../../../..');
const dbPath = path.join(repoRoot, '.local-storage', 'mongodb');

async function main() {
  await fs.mkdir(dbPath, { recursive: true });
  const mongod = await MongoMemoryServer.create({
    instance: {
      port: 27017,
      dbName: 'spotmypic_dev',
      dbPath,
      storageEngine: 'wiredTiger',
    },
  });

  console.log(`Local development MongoDB listening at ${mongod.getUri()}`);
  console.log(`Persistent data directory: ${dbPath}`);

  const shutdown = async () => {
    console.log('Stopping local development MongoDB...');
    await mongod.stop();
    process.exit(0);
  };

  process.on('SIGINT', () => void shutdown());
  process.on('SIGTERM', () => void shutdown());
}

main().catch((err) => {
  console.error('Failed to start local development MongoDB:', err);
  process.exit(1);
});

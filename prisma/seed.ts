import 'dotenv/config';
import { db } from '../server/store.js';
import { hashPassword } from '../server/security.js';
import { isTiDbConfigured } from '../server/prisma.js';

async function main() {
  if (!isTiDbConfigured()) {
    console.warn('DATABASE_URL is not set to a mysql:// TiDB connection string. Seeding local preview store.');
  }

  const demoPassword = process.env.SEED_DEMO_PASSWORD || 'ResqnetDemo!2026';
  const adminEmail = 'coordinator@resqnet.demo';

  let coordinator = await db.findUserByEmail(adminEmail);
  if (!coordinator) {
    const created = await db.createUser({
      name: 'Command Coordinator (Demo)',
      email: adminEmail,
      passwordHash: hashPassword(demoPassword),
      role: 'ADMIN',
    });
    coordinator = { ...created, passwordHash: '' };
  }

  const result = await db.seedDemoScenario(coordinator.id, false);
  console.log(result.message);
}

main()
  .then(() => process.exit(0))
  .catch((err) => {
    console.error('Seed failed:', err);
    process.exit(1);
  });

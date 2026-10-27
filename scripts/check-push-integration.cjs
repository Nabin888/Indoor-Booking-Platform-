// Creates, migrates, tests and drops a fresh local-only database. Never migrates
// DATABASE_URL itself. Credentials stay in the environment, never CLI arguments.
const { PrismaClient } = require('@prisma/client');
const { randomBytes } = require('node:crypto');
const { spawn } = require('node:child_process');
const path = require('node:path');

const root = path.resolve(__dirname, '..');
class CheckError extends Error {}
function run(file, args, env) {
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, [file, ...args], {
      cwd: root,
      env,
      stdio: 'inherit',
      windowsHide: true,
    });
    child.once('error', () => reject(new CheckError('Test subprocess could not start.')));
    child.once('exit', (code) =>
      code === 0
        ? resolve()
        : reject(new CheckError('Isolated database checks failed. See check output above.')),
    );
  });
}

async function main() {
  if (process.env.NODE_ENV === 'production')
    throw new CheckError('Production environments are forbidden.');
  if (!process.env.DATABASE_URL)
    throw new CheckError('Load a local DATABASE_URL before running this check.');
  const source = new URL(process.env.DATABASE_URL);
  if (
    !['postgres:', 'postgresql:'].includes(source.protocol) ||
    !['localhost', '127.0.0.1', '[::1]'].includes(source.hostname)
  )
    throw new CheckError('Only a loopback PostgreSQL service is permitted for this isolated test.');
  const name = `kheldim_push_test_${randomBytes(6).toString('hex')}`;
  if (!/^kheldim_push_test_[0-9a-f]{12}$/.test(name))
    throw new CheckError('Invalid generated test database name.');
  const adminUrl = new URL(source);
  adminUrl.pathname = '/postgres';
  adminUrl.search = '';
  const testUrl = new URL(source);
  testUrl.pathname = `/${name}`;
  const admin = new PrismaClient({ datasources: { db: { url: adminUrl.href } } });
  let created = false;
  try {
    await admin.$connect();
    await admin.$executeRawUnsafe(`CREATE DATABASE "${name}"`);
    created = true;
    console.log(`Created isolated database ${name}. Shared sandbox will not be migrated.`);
    const env = {
      ...process.env,
      DATABASE_URL: testUrl.href,
      RUN_INTEGRATION: 'true',
      FCM_ENABLED: 'false',
      FCM_TEST_SEND_ENABLED: 'false',
      SMS_REMINDERS_ENABLED: 'false',
      NESTSMS_API_KEY: '',
    };
    await run(
      path.join(root, 'node_modules/prisma/build/index.js'),
      ['migrate', 'deploy', '--schema', 'backend/api/prisma/schema.prisma'],
      env,
    );
    await run(
      path.join(root, 'node_modules/vitest/vitest.mjs'),
      ['run', 'backend/api/src/push.integration.test.ts'],
      env,
    );
    if (process.argv.includes('--sms')) {
      await run(
        path.join(root, 'node_modules/vitest/vitest.mjs'),
        [
          'run',
          'backend/api/src/sms-reminders.integration.test.ts',
          'backend/api/src/auth.otp.integration.test.ts',
        ],
        env,
      );
    }
    if (process.argv.includes('--bookings')) {
      if (!process.env.REDIS_URL)
        throw new CheckError('REDIS_URL is required for booking regression checks.');
      await run(
        path.join(root, 'node_modules/vitest/vitest.mjs'),
        ['run', 'backend/api/src/bookings.integration.test.ts'],
        env,
      );
    }
    console.log('Isolated checks passed. Payment, push and SMS providers used fake adapters only.');
  } finally {
    try {
      if (created) {
        // The target is exclusively the fresh, validated random name above.
        await admin.$executeRawUnsafe(`DROP DATABASE "${name}" WITH (FORCE)`);
        console.log(`Removed isolated database ${name}.`);
      }
    } finally {
      await admin.$disconnect();
    }
  }
}
main().catch((error) => {
  // Do not print arbitrary Prisma errors, connection URLs, tokens or private keys.
  console.error(
    error instanceof CheckError
      ? error.message
      : 'Local database check failed. Verify the loopback database service and create-database permission.',
  );
  process.exitCode = 1;
});

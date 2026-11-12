/**
 * Server-side recovery path for the admin portal. Requires shell + database access, which is
 * stronger than any web credential. Prints a one-time setup link; no password is ever created here.
 *
 *   npm run admin:bootstrap -w @kheldim/api -- --email owner@example.com --name "Full Name"
 *   npm run admin:bootstrap -w @kheldim/api -- --recover owner@example.com
 */
import { parseArgs } from 'node:util';
import { PrismaClient } from '@prisma/client';
import { z } from 'zod';
import { audit } from './audit';
import { adminKeyConfigured } from './crypto';
import { issueSetupToken } from './staff';

async function main() {
  const { values } = parseArgs({
    options: { email: { type: 'string' }, name: { type: 'string' }, recover: { type: 'string' } },
  });
  if (!adminKeyConfigured())
    throw new Error(
      'Set ADMIN_ENCRYPTION_KEY (32+ random characters) in the server environment first.',
    );
  const db = new PrismaClient();
  try {
    if (values.recover) {
      const email = z.string().trim().toLowerCase().email().parse(values.recover);
      const result = await db.$transaction(async (tx) => {
        const admin = await tx.adminUser.findUnique({ where: { email } });
        if (!admin || admin.role !== 'SUPER_ADMIN')
          throw new Error('Recovery from the server is limited to existing Super Admin accounts.');
        const link = await issueSetupToken(
          tx,
          admin.id,
          admin.status === 'INVITED' ? 'INVITE' : 'RESET',
          null,
        );
        await audit(tx, {
          actorType: 'system',
          actorId: 'server-cli',
          action: 'admin.recovery_link_issued',
          entityType: 'AdminUser',
          entityId: admin.id,
        });
        return link;
      });
      print(result, 'Recovery link (resets password and authenticator)');
      return;
    }
    const email = z.string().trim().toLowerCase().email().parse(values.email);
    const name = z.string().trim().min(2).max(80).parse(values.name);
    const result = await db.$transaction(async (tx) => {
      // Serializes concurrent bootstrap runs ($executeRaw: the lock function returns void).
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext('kheldim-admin-bootstrap'))`;
      if (
        await tx.adminUser.count({
          where: { role: 'SUPER_ADMIN', status: { in: ['ACTIVE', 'INVITED'] } },
        })
      )
        throw new Error(
          'A Super Admin already exists. Invite staff from the portal, or use --recover.',
        );
      const admin = await tx.adminUser.create({
        data: { email, name, role: 'SUPER_ADMIN', permissions: [], recoveryCodes: [] },
      });
      const link = await issueSetupToken(tx, admin.id, 'INVITE', null);
      await audit(tx, {
        actorType: 'system',
        actorId: 'server-cli',
        action: 'admin.super_admin_bootstrapped',
        entityType: 'AdminUser',
        entityId: admin.id,
        after: { email, role: 'SUPER_ADMIN' },
      });
      return link;
    });
    print(result, 'First Super Admin created');
  } finally {
    await db.$disconnect();
  }
}
function print(link: { setupUrl: string; expiresAt: string }, title: string) {
  console.log(`\n${title}.`);
  console.log('Open this single-use link to set a password and authenticator (do not share it):');
  console.log(`\n  ${link.setupUrl}\n`);
  console.log(`It expires at ${link.expiresAt}.`);
}
main().catch((error) => {
  console.error(error instanceof Error ? error.message : 'Bootstrap failed');
  process.exit(1);
});

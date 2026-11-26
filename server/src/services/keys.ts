import type { AccountKey, PrismaClient } from '@prisma/client';
import { generateAccountKey, hashSecret } from './secrets.js';

export interface IssuedKey {
  plaintext: string;
  row: AccountKey;
}

/** Regenerate: revoke every active key for the account, then mint exactly one new key. */
export async function issueAccountKey(prisma: PrismaClient, userId: string): Promise<IssuedKey> {
  const plaintext = generateAccountKey();
  const key_hash = hashSecret(plaintext);
  const row = await prisma.$transaction(async (tx) => {
    await tx.accountKey.updateMany({
      where: { user_id: userId, revoked_at: null },
      data: { revoked_at: new Date() },
    });
    return tx.accountKey.create({
      data: { user_id: userId, key_hash, last4: plaintext.slice(-4) },
    });
  });
  return { plaintext, row };
}

export async function revokeAccountKeys(prisma: PrismaClient, userId: string): Promise<void> {
  await prisma.accountKey.updateMany({
    where: { user_id: userId, revoked_at: null },
    data: { revoked_at: new Date() },
  });
}

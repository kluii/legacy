import { hash, verify, type Options } from '@node-rs/argon2';
import { Prisma, type PrismaClient, type User } from '@prisma/client';
import { httpError } from '../lib/errors.js';

export interface CreateUserInput {
  username: string;
  email: string | null;
  password: string;
}

function signupMode(): 'open' | 'invited' {
  return process.env.KLUI_SIGNUPS === 'invited' ? 'invited' : 'open';
}

function invitedList(): string[] {
  return (process.env.KLUI_INVITED ?? '')
    .split(',')
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

/** docs/01 §1: KLUI_SIGNUPS=invited gates signups to KLUI_INVITED (username or email). */
export function assertSignupAllowed(username: string, email: string | null): void {
  if (signupMode() === 'open') return;
  const invited = invitedList();
  const uname = username.toLowerCase();
  const mail = email?.toLowerCase();
  if (invited.includes(uname) || (mail !== undefined && invited.includes(mail))) return;
  throw httpError(
    403,
    'forbidden',
    `signups are invite-only on this instance; ask the instance admin to add "${username}" to KLUI_INVITED`,
  );
}

export async function hashPassword(password: string): Promise<string> {
  return hash(password, { algorithm: 2 } as Options);
}

export async function verifyPassword(user: User, password: string): Promise<boolean> {
  if (!user.password_hash) return false;
  try {
    return await verify(user.password_hash, password);
  } catch {
    return false;
  }
}

function duplicateConflict(err: unknown): never {
  if (err instanceof Prisma.PrismaClientKnownRequestError && err.code === 'P2002') {
    const target = String(err.meta?.target ?? '');
    if (target.includes('email')) {
      throw httpError(409, 'conflict', 'email is taken');
    }
    if (target.includes('github')) {
      throw httpError(409, 'conflict', 'this GitHub account is already linked to another Klui account');
    }
    throw httpError(409, 'conflict', 'username is taken');
  }
  throw err;
}

/** Create an account; the very first account ever becomes instance admin (docs/01 §1). */
export async function createUser(prisma: PrismaClient, input: CreateUserInput): Promise<User> {
  assertSignupAllowed(input.username, input.email);
  const password_hash = await hashPassword(input.password);
  try {
    const first = (await prisma.user.count()) === 0;
    return await prisma.user.create({
      data: {
        username: input.username,
        email: input.email,
        password_hash,
        is_instance_admin: first,
      },
    });
  } catch (err) {
    duplicateConflict(err);
  }
}

export async function findUserByUsername(prisma: PrismaClient, username: string): Promise<User | null> {
  return prisma.user.findUnique({ where: { username } });
}

export async function findUserNameAvailable(prisma: PrismaClient, base: string): Promise<string> {
  const cleaned = base.replace(/[^A-Za-z0-9_-]/g, '-').slice(0, 32) || 'github-user';
  let candidate = cleaned.length >= 3 ? cleaned : `${cleaned}-user`.slice(0, 32);
  for (let i = 0; i < 100; i++) {
    const exists = await prisma.user.findUnique({ where: { username: candidate } });
    if (!exists) return candidate;
    const suffix = `-${i + 2}`;
    candidate = `${cleaned.slice(0, 32 - suffix.length)}${suffix}`;
  }
  throw httpError(409, 'conflict', 'could not derive an available username from your GitHub login');
}

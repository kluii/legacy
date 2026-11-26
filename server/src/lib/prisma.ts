import { PrismaClient } from '@prisma/client';

/** One Prisma client per process; buildApp may override it for tests. */
export const prisma = new PrismaClient();

declare module 'fastify' {
  interface FastifyInstance {
    prisma: PrismaClient;
  }
}

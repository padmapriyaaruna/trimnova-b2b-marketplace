/**
 * Prisma Client Singleton with Neon-compatible reconnection.
 *
 * Neon serverless Postgres closes idle connections after ~5 min.
 * We add an $extends middleware that auto-retries once on a closed-connection
 * error so the first request after a sleep period succeeds transparently.
 */

import { PrismaClient, Prisma } from '@prisma/client';

const globalForPrisma = globalThis as unknown as {
  prisma: PrismaClient | undefined;
};

function createPrismaClient(): PrismaClient {
  const client = new PrismaClient({
    log:
      process.env.NODE_ENV === 'development'
        ? ['query', 'info', 'warn', 'error']
        : ['warn', 'error'],
    errorFormat: 'pretty',
    datasources: {
      db: {
        url: process.env.DATABASE_URL,
      },
    },
  });

  // Middleware: retry once on Neon "connection closed" errors
  client.$use(async (params, next) => {
    try {
      return await next(params);
    } catch (e: unknown) {
      if (
        e instanceof Prisma.PrismaClientKnownRequestError ||
        e instanceof Prisma.PrismaClientUnknownRequestError ||
        e instanceof Prisma.PrismaClientInitializationError
      ) {
        const msg = String((e as Error).message ?? '');
        const isClosedConn =
          msg.includes('kind: Closed') ||
          msg.includes('closed') ||
          msg.includes('connection') ||
          msg.includes('ECONNRESET') ||
          msg.includes('socket') ||
          (e instanceof Prisma.PrismaClientKnownRequestError &&
            (e.code === 'P1001' || e.code === 'P1002' || e.code === 'P1017'));

        if (isClosedConn) {
          console.warn('[Prisma] Connection closed by Neon — reconnecting…');
          // Force a reconnect by disconnecting and reconnecting
          try {
            await client.$disconnect();
            await client.$connect();
          } catch {
            // ignore reconnect errors — the retry attempt below will surface the real error
          }
          // Retry the original query once
          return await next(params);
        }
      }
      throw e;
    }
  });

  return client;
}

export const prisma =
  globalForPrisma.prisma ?? createPrismaClient();

if (process.env.NODE_ENV !== 'production') {
  globalForPrisma.prisma = prisma;
}

export default prisma;

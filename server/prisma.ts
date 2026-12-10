import { PrismaClient } from '@prisma/client';

declare global {
  var __resqnetPrisma: PrismaClient | undefined;
}

export function isTiDbConfigured(): boolean {
  const url = process.env.DATABASE_URL?.trim() ?? '';
  return url.startsWith('mysql://') || url.startsWith('mysqls://');
}

export function getPrisma(): PrismaClient {
  if (!globalThis.__resqnetPrisma) {
    globalThis.__resqnetPrisma = new PrismaClient({
      log: process.env.NODE_ENV === 'development' ? ['error', 'warn'] : ['error'],
    });
  }
  return globalThis.__resqnetPrisma;
}

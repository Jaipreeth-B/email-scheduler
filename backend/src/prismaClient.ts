import { Pool } from 'pg';
import { PrismaPg } from '@prisma/adapter-pg';
import { PrismaClient } from '../generated/prisma';
import { config } from './config';

if (!config.databaseUrl) {
  throw new Error(
    'DATABASE_URL is not set. Copy backend/.env.example to backend/.env and fill it in.'
  );
}

// Prisma 7 talks to Postgres through a "driver adapter": we own the `pg`
// connection pool and hand it to Prisma.
export const pool = new Pool({ connectionString: config.databaseUrl, max: config.databasePoolMax });
const adapter = new PrismaPg(pool);
const prisma = new PrismaClient({ adapter });

/** Close Prisma and the underlying pg pool (Prisma does not end a pool it did not create). */
export async function disconnectDatabase(): Promise<void> {
  await prisma.$disconnect();
  await pool.end();
}

export default prisma;

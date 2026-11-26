/**
 * Vitest global setup: ensure a Prisma client exists and the schema is applied
 * to the dev Postgres (docker compose -f docker-compose.dev.yml). Skipped only
 * when neither DATABASE_URL nor the migrations are needed — health/db tests
 * REQUIRE the real container (task acceptance).
 */
import 'dotenv/config';
import { execSync } from 'node:child_process';

export default function setup(): void {
  if (!process.env.DATABASE_URL) {
    throw new Error(
      'DATABASE_URL is not set — copy server/.env.example to server/.env and start the dev db: docker compose -f docker-compose.dev.yml up -d',
    );
  }
  execSync('npx prisma generate', { stdio: 'inherit' });
  execSync('npx prisma migrate deploy', { stdio: 'inherit' });
}

import 'dotenv/config';
import { defineConfig } from 'prisma/config';

/**
 * Prisma CLI configuration (Prisma 7).
 *
 * `dotenv/config` is what keeps local development working: Prisma 7 no longer
 * loads `.env` by itself. In the container the variables are already in the
 * process environment, so loading the file is a no-op.
 *
 * A placeholder URL keeps `prisma generate` usable in a build stage and in
 * `pretest`, where no database is reachable — generate never connects. Every
 * command that does connect (`migrate`, `studio`) receives the real
 * `DATABASE_URL` from the environment.
 */
const databaseUrl =
  process.env.DATABASE_URL ?? 'postgresql://localhost:5432/avyd';

export default defineConfig({
  schema: 'prisma/schema.prisma',
  migrations: {
    path: 'prisma/migrations',
  },
  datasource: {
    url: databaseUrl,
  },
});

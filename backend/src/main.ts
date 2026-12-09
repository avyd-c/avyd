import { NestFactory } from '@nestjs/core';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import fastifyCookie from '@fastify/cookie';
import { AppModule } from './app.module';
import * as dotenv from 'dotenv';
import { applyHttpGlobals } from './common/apply-http-globals';
import { buildFastifyAdapter } from './fastify-options';
import fastifyMultipart from '@fastify/multipart';
import fastifyStatic from '@fastify/static';
import { join } from 'path';
import { MAX_UPLOAD_BYTES } from './upload/upload-limits';

dotenv.config();

async function bootstrap() {
  const app = await NestFactory.create<NestFastifyApplication>(
    AppModule,
    buildFastifyAdapter(),
  );

  // Let Docker's SIGTERM drain in-flight requests instead of being killed at
  // the 10s default (#261). Nest then runs `onModuleDestroy`, which closes the
  // Prisma pool and the Redis client; `stop_grace_period` in compose gives
  // those hooks the time to finish. Without this, a redeploy drops requests
  // and leaves connections half-open.
  app.enableShutdownHooks();

  await app.register(fastifyMultipart, {
    limits: { fileSize: MAX_UPLOAD_BYTES },
  });

  // The response contract (envelope, validation errors, translated errors).
  // Shared with the e2e suite — see `apply-http-globals.ts`.
  applyHttpGlobals(app);

  await app.register(fastifyCookie, {
    secret: process.env.COOKIE_SECRET || 'default-secret',
  });

  await app.register(fastifyStatic, {
    root: join(__dirname, '../uploads'),
    prefix: '/uploads/',
    // Uploaded bytes are immutable (UUID filenames, never overwritten), so a
    // year of edge caching is safe. Nginx mirrors the same header for
    // /api/uploads/*; this covers direct backend reads (local dev, health).
    setHeaders: (res) => {
      res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    },
  });

  app.enableCors({
    origin: process.env.CORS_ORIGIN || 'http://localhost:3000',
    credentials: true,
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'],
  });

  const port = parseInt(process.env.PORT || '5000', 10);
  const host = process.env.HOST || '0.0.0.0';

  await app.listen(port, host);
}

// Top-level boot: there is no caller to await this against (the process is the
// caller, and CJS forbids top-level await), and the promise settles once the
// app is listening — nobody consumes that value. The rejection is deliberately
// left unhandled: a failed boot must still crash the process with a non-zero
// exit so Docker/the healthcheck sees it, instead of exiting 0 silently.
void bootstrap();

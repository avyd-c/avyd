import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import { NestFastifyApplication } from '@nestjs/platform-fastify';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';
import { applyHttpGlobals } from './../src/common/apply-http-globals';
import { buildFastifyAdapter } from './../src/fastify-options';

/** The slice of a supertest response the assertions below read. */
interface HttpResponse {
  status: number;
  text: string;
}

type HttpExpectation =
  | number
  | string
  | RegExp
  | object
  | ((res: HttpResponse) => void);

/**
 * The slice of the supertest chain this e2e exercises. `app.getHttpServer()`
 * is typed `any`, so without a concrete target type the whole chain degrades
 * to `any` and trips `no-unsafe-call` / `no-unsafe-member-access` /
 * `no-unsafe-return`. Extending `PromiseLike` keeps the chain awaitable.
 */
interface HttpCheck extends PromiseLike<void> {
  get: (url: string) => HttpCheck;
  expect: (
    expected: HttpExpectation,
    value?: string | RegExp | object,
  ) => HttpCheck;
}

describe('AppController (e2e)', () => {
  let app: INestApplication<App>;

  beforeEach(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication<NestFastifyApplication>(
      buildFastifyAdapter(),
    );
    // The same globals production boots with — without them this suite would
    // assert a different stack than the one that serves traffic.
    applyHttpGlobals(app);
    await app.init();
    const server = app.getHttpAdapter().getInstance() as unknown as {
      ready: () => Promise<void>;
    };
    await server.ready();
  });

  afterEach(async () => {
    await app.close();
  });

  it('/ (GET)', async () => {
    const check = request(app.getHttpServer()) as unknown as HttpCheck;

    // The healthcheck handler returns a bare string; the interceptor wraps it
    // into the full envelope, with `data: null` and the message untranslated
    // (`Hello World!` is not an i18n key, so `t()` returns it verbatim).
    await check.get('/').expect(200).expect({
      statusCode: 200,
      success: true,
      message: 'Hello World!',
      data: null,
    });
  });

  it('/health/metrics (GET)', async () => {
    const check = request(app.getHttpServer()) as unknown as HttpCheck;

    await check
      .get('/health/metrics')
      .expect(200)
      .expect('content-type', /text\/plain/)
      .expect((res) => {
        // The raw Prometheus exposition, never the JSON envelope.
        expect(res.text.startsWith('#')).toBe(true);
        expect(res.text).not.toContain('"success"');
        expect(res.text).not.toContain('"statusCode"');
      });
  });

  it('/health/metrics/ (GET) ignores the trailing slash', async () => {
    const check = request(app.getHttpServer()) as unknown as HttpCheck;

    await check
      .get('/health/metrics/')
      .expect(200)
      .expect('content-type', /text\/plain/);
  });
});

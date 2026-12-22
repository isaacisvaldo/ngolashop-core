import { Test, TestingModule } from '@nestjs/testing';
import { INestApplication } from '@nestjs/common';
import request from 'supertest';
import { App } from 'supertest/types';
import { AppModule } from './../src/app.module';

describe('API (e2e)', () => {
  let app: INestApplication<App>;

  beforeAll(async () => {
    const moduleFixture: TestingModule = await Test.createTestingModule({
      imports: [AppModule],
    }).compile();

    app = moduleFixture.createNestApplication();
    await app.init();
  });

  afterAll(() => app.close());

  it('GET /plan devolve os planos criados pelas migrações', async () => {
    const res = await request(app.getHttpServer()).get('/plan').expect(200);
    const slugs = (res.body as { slug: string }[]).map((p) => p.slug);
    expect(slugs).toEqual(expect.arrayContaining(['gratis', 'crescer', 'pro', 'negocio']));
  });
});

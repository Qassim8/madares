import type { Server } from 'node:http';
import type { INestApplication } from '@nestjs/common';
import type { ApiErrorBody, HealthResponse } from '@school/shared';
import request from 'supertest';
import { createTestApp } from './create-test-app.js';

function serverOf(app: INestApplication): Server {
  return app.getHttpServer() as Server;
}

describe('GET /api/health (تكامل مع قاعدة الاختبار الحقيقية)', () => {
  let app: INestApplication;

  beforeAll(async () => {
    app = await createTestApp();
  });

  afterAll(async () => {
    await app.close();
  });

  it('يعيد 200 وحالة القاعدة عندما تكون متاحة', async () => {
    const response = await request(serverOf(app)).get('/api/health').expect(200);
    const body = response.body as HealthResponse;

    expect(body.status).toBe('ok');
    expect(body.database).toBe('up');
    expect(Number.isNaN(Date.parse(body.timestamp))).toBe(false);
  });

  it('يعيد معرّف الطلب في الترويسة', async () => {
    const response = await request(serverOf(app)).get('/api/health').expect(200);

    expect(response.headers['x-request-id']).toEqual(expect.any(String));
  });

  it('يعيد المسار غير الموجود بالشكل الموحد للخطأ', async () => {
    const response = await request(serverOf(app)).get('/api/does-not-exist').expect(404);
    const body = response.body as ApiErrorBody;

    expect(body.statusCode).toBe(404);
    expect(body.code).toBe('NOT_FOUND');
    expect(body.requestId).toEqual(expect.any(String));
    expect(JSON.stringify(body)).not.toContain('stack');
  });

  it('يقيّد CORS بعنوان الواجهة ولا يعكس أي أصل آخر', async () => {
    const allowed = await request(serverOf(app))
      .get('/api/health')
      .set('Origin', 'http://localhost:5173');
    const foreign = await request(serverOf(app))
      .get('/api/health')
      .set('Origin', 'http://evil.test');

    expect(allowed.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    // الترويسة تبقى على الأصل المضبوط، فيرفضها المتصفح لأي صفحة من أصل آخر.
    expect(foreign.headers['access-control-allow-origin']).toBe('http://localhost:5173');
    expect(foreign.headers['access-control-allow-origin']).not.toBe('http://evil.test');
  });
});

describe('GET /api/health عندما تكون القاعدة متوقفة', () => {
  let app: INestApplication;

  beforeAll(async () => {
    // منفذ مغلق: الاتصال يُرفض فوراً.
    app = await createTestApp({ DATABASE_URL: 'postgres://school:school@127.0.0.1:1/none' });
  });

  afterAll(async () => {
    await app.close();
  });

  it('يعيد 503 برمز DATABASE_UNAVAILABLE دون تفاصيل داخلية', async () => {
    const response = await request(serverOf(app)).get('/api/health').expect(503);
    const body = response.body as ApiErrorBody;

    expect(body.statusCode).toBe(503);
    expect(body.code).toBe('DATABASE_UNAVAILABLE');
    expect(JSON.stringify(body)).not.toContain('ECONNREFUSED');
    expect(JSON.stringify(body)).not.toContain('stack');
  });
});

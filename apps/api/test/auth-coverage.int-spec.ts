import type { INestApplication } from '@nestjs/common';
import { CSRF_HEADER, CSRF_HEADER_VALUE, type ApiErrorBody } from '@school/shared';
import request from 'supertest';
import { createTestApp } from './create-test-app.js';
import { serverOf, uniqueIp } from './support/auth.js';
import { collectRoutes, concretePath, type Route } from './support/routes.js';

/**
 * الحارس: كل نقطة نهاية محمية ما لم تحمل @Public()، وقائمة العامة مثبتة هنا.
 * إضافة نقطة عامة جديدة تفشل هذا الاختبار حتى يُحدَّث PUBLIC_ROUTES بقرار مكتوب.
 */
const PUBLIC_ROUTES = [
  'GET /api/health',
  'POST /api/auth/login',
  'POST /api/auth/password-reset-requests',
];

describe('تغطية المصادقة: لا نقطة نهاية بلا حماية', () => {
  let app: INestApplication;
  let routes: Route[];

  beforeAll(async () => {
    app = await createTestApp();
    routes = collectRoutes(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('يرى مسارات التطبيق فعلاً (ليس فحصاً فارغاً)', () => {
    expect(routes.map((r) => r.key)).toEqual(
      expect.arrayContaining([...PUBLIC_ROUTES, 'GET /api/auth/me', 'POST /api/auth/logout']),
    );
  });

  it('النقاط العامة (@Public) هي القائمة المعتمدة بالضبط', () => {
    expect(routes.filter((r) => r.isPublic).map((r) => r.key)).toEqual([...PUBLIC_ROUTES].sort());
  });

  it('كل نقطة غير عامة ترد 401 دون جلسة (الـ Guard العام مسجّل فعلاً)', async () => {
    const protectedRoutes = routes.filter((r) => !r.isPublic);
    expect(protectedRoutes.length).toBeGreaterThan(0);

    for (const route of protectedRoutes) {
      const path = concretePath(route);
      const verb = route.method.toLowerCase() as 'get' | 'post' | 'put' | 'patch' | 'delete';
      const response = await request(serverOf(app))
        [verb](path)
        .set('X-Forwarded-For', uniqueIp())
        .set(CSRF_HEADER, CSRF_HEADER_VALUE)
        .send({});
      expect({ route: route.key, status: response.status }).toEqual({
        route: route.key,
        status: 401,
      });
      expect((response.body as ApiErrorBody).code).toBe('UNAUTHORIZED');
    }
  });
});

import type { INestApplication } from '@nestjs/common';
import { isPermissionKey, type ApiErrorBody } from '@school/shared';
import {
  NO_PERMISSION_REASON_KEY,
  PLATFORM_ADMIN_ONLY_KEY,
  REQUIRED_PERMISSION_KEY,
} from '../src/modules/access/access.constants.js';
import { PermissionGuard, PlatformAdminGuard } from '../src/modules/access/guards.js';
import { createTestApp } from './create-test-app.js';
import type { TestClient } from './support/auth.js';
import { createMember, schoolClient } from './support/rbac.js';
import { collectRoutes, concretePath, type Route } from './support/routes.js';
import { createTestTenant } from './support/tenants.js';

/**
 * الحارس الثاني (02b): كل نقطة نهاية مدرسية تحمل @RequirePermission (بحارسها فعلاً) أو
 * @NoPermissionRequired بسبب مكتوب، وكل مسار منصة يحمل @PlatformAdminOnly. نقطة جديدة بلا
 * قرار صريح تفشل هذا الاختبار.
 *
 * المستثنى: النقاط العامة (اختبار auth-coverage)، و/api/auth (الهوية والجلسة نفسها، بلا مدرسة).
 */
const IDENTITY_PREFIX = '/api/auth/';
const PLATFORM_PREFIX = '/api/platform/';

function isSchoolRoute(route: Route): boolean {
  return (
    !route.isPublic &&
    !route.path.startsWith(IDENTITY_PREFIX) &&
    !route.path.startsWith(PLATFORM_PREFIX)
  );
}

function send(client: TestClient, route: Route): ReturnType<TestClient['get']> {
  const path = concretePath(route);
  switch (route.method) {
    case 'GET':
      return client.get(path);
    case 'POST':
      return client.post(path, {});
    case 'PUT':
      return client.put(path, {});
    case 'PATCH':
      return client.patch(path, {});
    case 'DELETE':
      return client.delete(path);
    default:
      throw new Error(`طريقة غير متوقعة: ${route.key}`);
  }
}

describe('تغطية الصلاحيات: لا نقطة مدرسية بلا قرار صلاحية', () => {
  let app: INestApplication;
  let routes: Route[];

  beforeAll(async () => {
    app = await createTestApp();
    routes = collectRoutes(app);
  });

  afterAll(async () => {
    await app.close();
  });

  it('يرى النقاط المدرسية ومسارات المنصة فعلاً (ليس فحصاً فارغاً)', () => {
    const keys = routes.map((r) => r.key);
    expect(keys).toEqual(
      expect.arrayContaining([
        'GET /api/users',
        'POST /api/roles',
        'GET /api/password-reset-requests',
        'GET /api/platform/password-reset-requests',
      ]),
    );
  });

  it('كل نقطة مدرسية: صلاحية من الكتالوج مع PermissionGuard، أو استثناء بسبب مكتوب', () => {
    const school = routes.filter(isSchoolRoute);
    expect(school.length).toBeGreaterThan(0);
    for (const route of school) {
      const permission = route.metadata<string>(REQUIRED_PERMISSION_KEY);
      const reason = route.metadata<string>(NO_PERMISSION_REASON_KEY);
      const decision =
        permission !== undefined
          ? {
              known: isPermissionKey(permission),
              guarded: route.guards.includes(PermissionGuard),
            }
          : { exemptWithReason: typeof reason === 'string' && reason.trim().length > 0 };
      const expected =
        permission !== undefined ? { known: true, guarded: true } : { exemptWithReason: true };
      expect({ route: route.key, decision }).toEqual({ route: route.key, decision: expected });
    }
  });

  it('كل مسار /api/platform يحمل @PlatformAdminOnly بحارسه، ولا شيء خارجه يحمله', () => {
    for (const route of routes) {
      const platformOnly =
        route.metadata<boolean>(PLATFORM_ADMIN_ONLY_KEY) === true &&
        route.guards.includes(PlatformAdminGuard);
      expect({ route: route.key, platformOnly }).toEqual({
        route: route.key,
        platformOnly: route.path.startsWith(PLATFORM_PREFIX),
      });
    }
  });

  it('عضو بلا أدوار: كل نقطة مدرسية محمية ترد 403 PERMISSION_DENIED', async () => {
    const tenantId = (await createTestTenant()).id;
    const client = await schoolClient(app, await createMember(tenantId), tenantId);
    const guarded = routes.filter(
      (r) => isSchoolRoute(r) && r.metadata<string>(REQUIRED_PERMISSION_KEY) !== undefined,
    );
    for (const route of guarded) {
      const response = await send(client, route);
      expect({
        route: route.key,
        status: response.status,
        code: (response.body as ApiErrorBody).code,
      }).toEqual({ route: route.key, status: 403, code: 'PERMISSION_DENIED' });
    }
  });

  it('غير مدير المنصة (حتى مالك مدرسة): كل مسار منصة يرد 403 PLATFORM_ADMIN_REQUIRED', async () => {
    const tenantId = (await createTestTenant()).id;
    const client = await schoolClient(
      app,
      await createMember(tenantId, { isOwner: true }),
      tenantId,
    );
    for (const route of routes.filter((r) => r.path.startsWith(PLATFORM_PREFIX))) {
      const response = await send(client, route);
      expect({
        route: route.key,
        status: response.status,
        code: (response.body as ApiErrorBody).code,
      }).toEqual({ route: route.key, status: 403, code: 'PLATFORM_ADMIN_REQUIRED' });
    }
  });
});

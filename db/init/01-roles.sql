-- أدوار قاعدة البيانات (الخطوة 01). يعمل مرة عند تهيئة حاوية PostgreSQL فارغة
-- (/docker-entrypoint-initdb.d) بصلاحية superuser الحاوية، على القاعدة POSTGRES_DB.
-- يمكن إعادة تشغيله يدوياً بأمان: ينشئ الناقص ويعيد فرض الخصائص وكلمات المرور.
--
--   school_owner    يملك القاعدة وschema public والجداول، ويشغّل dbmate فقط. لا يستعمله التطبيق.
--   school_app      يتصل به Nest. ليس مالكاً ولا superuser، وNOBYPASSRLS، ولا DDL.
--   school_platform مسار مدير المنصة فقط (جدول tenants وحده). ليس مالكاً، وNOBYPASSRLS.
--   school_auth     الهوية والجلسات فقط (AuthModule، الخطوة 02a). ليس مالكاً، وNOBYPASSRLS.
--
-- كلمات المرور من متغيرات البيئة (قيم تطوير في docker-compose.yml، وليست أسراراً).
-- صلاحيات الجداول تُمنح في الترحيلات (db/migrations) لا هنا، كي تنطبق على كل البيئات.

\set ON_ERROR_STOP on

\getenv owner_password SCHOOL_OWNER_PASSWORD
\getenv app_password SCHOOL_APP_PASSWORD
\getenv platform_password SCHOOL_PLATFORM_PASSWORD
\getenv auth_password SCHOOL_AUTH_PASSWORD

\if :{?owner_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'SCHOOL_OWNER_PASSWORD غير مضبوط'; END $$;
\endif
\if :{?app_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'SCHOOL_APP_PASSWORD غير مضبوط'; END $$;
\endif
\if :{?platform_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'SCHOOL_PLATFORM_PASSWORD غير مضبوط'; END $$;
\endif
\if :{?auth_password}
\else
  DO $$ BEGIN RAISE EXCEPTION 'SCHOOL_AUTH_PASSWORD غير مضبوط'; END $$;
\endif

-- إنشاء الأدوار الناقصة
SELECT format('CREATE ROLE %I', r)
FROM unnest(ARRAY['school_owner', 'school_app', 'school_platform', 'school_auth']) AS r
WHERE NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = r)
\gexec

-- فرض الخصائص في كل تشغيل (لا superuser، ولا تجاوز RLS، ولا إنشاء قواعد أو أدوار)
SELECT format(
  'ALTER ROLE %I WITH LOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOREPLICATION NOBYPASSRLS INHERIT PASSWORD %L',
  r.name, r.password)
FROM (VALUES
  ('school_owner', :'owner_password'),
  ('school_app', :'app_password'),
  ('school_platform', :'platform_password'),
  ('school_auth', :'auth_password')
) AS r(name, password)
\gexec

-- school_owner يملك القاعدة، فيملك schema public (pg_database_owner) وينشئ فيها الجداول.
ALTER DATABASE :"DBNAME" OWNER TO school_owner;

-- لا اتصال ولا جداول مؤقتة لأي دور افتراضياً؛ الاتصال فقط لدوري التشغيل.
REVOKE ALL ON DATABASE :"DBNAME" FROM PUBLIC;
GRANT CONNECT ON DATABASE :"DBNAME" TO school_app, school_platform, school_auth;

-- migrate:up
-- الخطوة 00: امتدادات لازمة فقط، لا جداول أعمال.
-- pgcrypto: دوال التشفير والتجزئة (ويوفّر gen_random_uuid() أيضاً في الإصدارات القديمة).
CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- migrate:down
DROP EXTENSION IF EXISTS pgcrypto;

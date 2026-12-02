/**
 * مفتاح حقن Kysely الخام لدور school_app. لا يُصدَّر من DatabaseModule، فلا يمكن حقنه
 * خارجها (Nest يمنع حقن provider غير مُصدَّر). الوصول للبيانات عبر TenantDatabase فقط.
 */
export const APP_KYSELY = Symbol('APP_KYSELY');

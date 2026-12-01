import { randomUUID } from 'node:crypto';
import type { Params } from 'nestjs-pino';
import type { AppConfig } from '../config/app-config.js';

const MAX_REQUEST_ID_LENGTH = 100;

/** إعدادات التسجيل المنظم (JSON) بمستوى قابل للضبط عبر LOG_LEVEL. */
export function createPinoOptions(config: AppConfig): Params {
  return {
    pinoHttp: {
      level: config.logLevel,
      // معرّف الطلب يُعاد في الترويسة x-request-id وفي جسم الخطأ، ويربط الطلب بسجلاته.
      genReqId: (req, res) => {
        const incoming = req.headers['x-request-id'];
        const id =
          typeof incoming === 'string' &&
          incoming.length > 0 &&
          incoming.length <= MAX_REQUEST_ID_LENGTH
            ? incoming
            : randomUUID();
        res.setHeader('x-request-id', id);
        return id;
      },
      redact: ['req.headers.authorization', 'req.headers.cookie', 'res.headers["set-cookie"]'],
      // تنسيق مقروء في التطوير فقط؛ JSON في بقية البيئات.
      transport:
        config.nodeEnv === 'development'
          ? { target: 'pino-pretty', options: { singleLine: true, translateTime: 'SYS:HH:MM:ss' } }
          : undefined,
    },
  };
}

import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { AccessModule } from '../modules/access/access.module.js';
import { AuthModule } from '../modules/auth/auth.module.js';
import { PlatformModule } from '../platform/platform.module.js';

/**
 * سياق أوامر التهيئة الأولى (بلا HTTP). مؤقت حتى تُبنى واجهة المنصة.
 * مثل AppModule، يُسمح له وحده (مع app.module.ts) باستيراد platform.module.js.
 * DatabaseModule وAccessModule (02b): الأدوار الافتراضية للمدرسة الجديدة بدور school_app.
 */
@Module({ imports: [ConfigModule, DatabaseModule, PlatformModule, AuthModule, AccessModule] })
export class CliModule {}

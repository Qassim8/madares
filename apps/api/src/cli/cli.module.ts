import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { AuthModule } from '../modules/auth/auth.module.js';
import { PlatformModule } from '../platform/platform.module.js';

/**
 * سياق أوامر التهيئة الأولى (بلا HTTP). مؤقت حتى تُبنى واجهة المنصة.
 * مثل AppModule، يُسمح له وحده (مع app.module.ts) باستيراد platform.module.js.
 */
@Module({ imports: [ConfigModule, PlatformModule, AuthModule] })
export class CliModule {}

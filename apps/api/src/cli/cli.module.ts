import { Module } from '@nestjs/common';
import { ConfigModule } from '../config/config.module.js';
import { DatabaseModule } from '../database/database.module.js';
import { AccessModule } from '../modules/access/access.module.js';
import { AuthModule } from '../modules/auth/auth.module.js';
import { BranchesModule } from '../modules/branches/branches.module.js';
import { PlatformModule } from '../platform/platform.module.js';

/**
 * سياق أوامر التهيئة الأولى (بلا HTTP). مؤقت حتى تُبنى واجهة المنصة.
 * مثل AppModule، يُسمح له وحده (مع app.module.ts) باستيراد platform.module.js.
 * DatabaseModule وAccessModule وBranchesModule (02b، 04): الأدوار الافتراضية والفرع الرئيسي للمدرسة
 * الجديدة بدور school_app.
 */
@Module({
  imports: [ConfigModule, DatabaseModule, PlatformModule, AuthModule, AccessModule, BranchesModule],
})
export class CliModule {}

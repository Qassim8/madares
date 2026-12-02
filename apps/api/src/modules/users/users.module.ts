import { Module } from '@nestjs/common';
import { SchoolResetRequestsController, UsersController } from './users.controller.js';
import { UsersService } from './users.service.js';

/**
 * إدارة مستخدمي المدرسة المختارة (الخطوة 02b). الكتابة على الهوية تمر عبر خدمات AuthModule
 * (school_auth)، والصلاحيات عبر AccessModule. كلاهما عام (@Global).
 */
@Module({
  controllers: [UsersController, SchoolResetRequestsController],
  providers: [UsersService],
})
export class UsersModule {}

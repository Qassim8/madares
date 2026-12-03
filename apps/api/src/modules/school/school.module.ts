import { Module } from '@nestjs/common';
import { SchoolController } from './school.controller.js';
import { SchoolService } from './school.service.js';

/** إعدادات المدرسة (الخطوة 04): أيام الدوام والعطلات. الصلاحيات عبر AccessModule (عام). */
@Module({ controllers: [SchoolController], providers: [SchoolService] })
export class SchoolModule {}

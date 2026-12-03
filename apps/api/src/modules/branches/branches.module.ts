import { Global, Module } from '@nestjs/common';
import { BranchesService } from './branches.service.js';
import { SchoolProvisioningService } from './school-provisioning.service.js';

/** الفرع الرئيسي المخفي (04، DEC-020). عامة: الخدمات التشغيلية القادمة تحقن BranchesService. */
@Global()
@Module({
  providers: [BranchesService, SchoolProvisioningService],
  exports: [BranchesService, SchoolProvisioningService],
})
export class BranchesModule {}

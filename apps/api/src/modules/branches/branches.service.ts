import { Injectable } from '@nestjs/common';
import type { TenantTransaction } from '../../database/database.types.js';

/**
 * الفرع الرئيسي المخفي (DEC-020). لا endpoint ولا ظهور في أي رد: القيمة الافتراضية لـ branch_id
 * في كل خدمة تشغيلية قادمة. لا تُقبل branch_id من جسم الطلب قبل 1.2.
 */
@Injectable()
export class BranchesService {
  /**
   * معرّف الفرع الرئيسي لمدرسة المعاملة الحالية. غيابه خلل في الثوابت (كل مدرسة تُهيَّأ بفرع
   * رئيسي)، فيُرمى خطأ صريح بدل الاستمرار بفرع مجهول.
   */
  async mainBranchId(trx: TenantTransaction): Promise<string> {
    const row = await trx
      .selectFrom('branches')
      .select('id')
      .where('is_main', '=', true)
      .executeTakeFirst();
    if (!row) throw new Error('لا فرع رئيسي لهذه المدرسة: لم تُهيَّأ بـ SchoolProvisioningService');
    return row.id;
  }
}

/** Role labels shown in Persian across the interface. */

import type { UserRole } from '../lib/api'

export const roleLabels: Record<UserRole, string> = {
  super_admin: 'مدیر سامانه',
  owner: 'مالک داروخانه',
  manager: 'مدیر داروخانه',
  employee: 'کارمند داروخانه',
  company_representative: 'نماینده شرکت',
  distributor: 'پخش‌کننده',
}

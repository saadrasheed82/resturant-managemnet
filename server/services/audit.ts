// Audit log (FR-56). Call inside the same transaction as the action, so an action never
// succeeds without its log and a failed action leaves no log.
import type { Conn } from '../db/client.js';
import { auditLog } from '../db/schema.js';

export const AUDIT_ACTIONS = [
  'order.confirm',
  'order.reject',
  'order.cancel_by_customer',
  'order.staff_place',
  'item.cancel',
  'discount.add',
  'payment.record',
  'cash.closing',
  'menu.create',
  'menu.update',
  'menu.price_change',
  'menu.sold_out',
  'category.save',
  'station.save',
  'table.save',
  'table.regenerate_qr',
  'staff.create',
  'staff.update',
  'staff.password_reset',
  'settings.update',
  'demo.reset',
] as const;
export type AuditAction = (typeof AUDIT_ACTIONS)[number];

export async function audit(
  tx: Conn,
  staffId: number | null,
  action: AuditAction,
  entity: string,
  entityId: number | null,
  details: Record<string, unknown> = {},
): Promise<void> {
  await tx.insert(auditLog).values({ staffId, action, entity, entityId, details });
}

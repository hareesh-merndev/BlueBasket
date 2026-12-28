import AdminRole from '../models/AdminRole.js';
import AdminPermission from '../models/AdminPermission.js';
import { PERMISSIONS, PERMISSION_KEYS, SYSTEM_ROLES } from '../config/permissions.js';

/** Keeps the permission list current and creates the built-in roles once, without undoing later edits. */
export async function ensureRoles() {
  for (const p of PERMISSIONS) await AdminPermission.updateOne({ key: p.key }, p, { upsert: true });
  await AdminPermission.deleteMany({ key: { $nin: PERMISSION_KEYS } });
  for (const r of SYSTEM_ROLES) await AdminRole.updateOne({ slug: r.slug }, { $setOnInsert: { ...r, system: true } }, { upsert: true });
}

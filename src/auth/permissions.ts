export type PosRole = 'admin' | 'staff';

/**
 * Central permission names. Split a case here when admin and staff should diverge.
 * `store.select` is choosing or switching the login store.
 * `store.manage` is creating and deleting stores in settings.
 */
export type Permission =
  | 'business.access'
  | 'store.select'
  | 'store.manage'
  | 'store.createInitial'
  | 'whitelist.manage';

export function normalizeRole(role: string | null | undefined): PosRole | null {
  const value = (role ?? '').trim().toLowerCase();
  if (value === 'admin' || value === 'staff') return value;
  return null;
}

export function hasPermission(role: string | null | undefined, permission: Permission): boolean {
  const normalized = normalizeRole(role);
  if (!normalized) return false;
  if (permission === 'business.access' || permission === 'store.select') return true;
  return normalized === 'admin';
}

/**
 * 事後更改付款方式：管理員可改任何門市的單；店員只能改在目前登入門市結帳的單（branchId）。
 * 跟後端 PATCH /checkout/orders/{orderId}/payments 的 403 PAYMENT_EDIT_FORBIDDEN 一致。
 */
export function canEditOrderPayments(
  role: string | null | undefined,
  loginStoreName: string | null | undefined,
  orderBranchId: string | null | undefined,
): boolean {
  const normalized = normalizeRole(role);
  if (normalized === 'admin') return true;
  if (normalized !== 'staff') return false;
  const login = (loginStoreName ?? '').trim();
  return login !== '' && (orderBranchId ?? '') === login;
}

export type AccountGuard = 'self' | 'last-admin';

function sameEmail(left: string, right: string): boolean {
  return left.trim().toLowerCase() === right.trim().toLowerCase();
}

/** Mirrors backend delete guards: last admin is rejected before self-protection. */
export function deletionBlock(args: {
  actorEmail: string;
  targetEmail: string;
  targetRole: string;
  adminCount: number;
}): AccountGuard | null {
  const targetIsAdmin = normalizeRole(args.targetRole) === 'admin';
  if (targetIsAdmin && args.adminCount <= 1) return 'last-admin';
  if (sameEmail(args.actorEmail, args.targetEmail)) return 'self';
  return null;
}

/** Mirrors backend demotion guards. Name and note edits are not a demotion. */
export function demotionBlock(args: {
  actorEmail: string;
  targetEmail: string;
  targetRole: string;
  nextRole: string;
  adminCount: number;
}): AccountGuard | null {
  const leavingAdmin = normalizeRole(args.targetRole) === 'admin' && normalizeRole(args.nextRole) !== 'admin';
  if (!leavingAdmin) return null;
  if (args.adminCount <= 1) return 'last-admin';
  if (sameEmail(args.actorEmail, args.targetEmail)) return 'self';
  return null;
}

export function accountGuardMessage(guard: AccountGuard, action: 'delete' | 'demote'): string {
  if (guard === 'last-admin') return '至少要保留一位管理員';
  return action === 'delete' ? '不能刪除自己的帳號' : '不能變更自己的角色';
}

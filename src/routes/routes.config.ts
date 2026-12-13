import { ROLE_CONFIG } from '@/types/role';
import type { UserRole } from '@/types/role';

export interface RouteConfig {
  path: string;
  allowedRoles: UserRole[];
}

export const ROUTES = {
  // Public routes that use the current header and footer.
  HOME: '/',
  LOGIN: '/login',
  SIGNUP: '/signup',
} as const;

// Where a role goes when a page is not for it: the same page as after login (types/role.ts).
export const DEFAULT_ROLE_REDIRECT: Record<UserRole, string> = {
  homeowner: ROLE_CONFIG.homeowner.defaultPath,
  staff: ROLE_CONFIG.staff.defaultPath,
  designer: ROLE_CONFIG.designer.defaultPath,
  supplier: ROLE_CONFIG.supplier.defaultPath,
  admin: ROLE_CONFIG.admin.defaultPath,
};

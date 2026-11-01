import { SetMetadata } from '@nestjs/common';

export const REQUIRE_PERMISSION_KEY = 'rbac:require-permission';

export interface RequiredPermission {
  permission: string;
  action: string;
}

/**
 * Use together with `@UseGuards(JwtAuthGuard, PermissionGuard)`.
 */
export const RequirePermission = (permission: string, action: string) =>
  SetMetadata(REQUIRE_PERMISSION_KEY, {
    permission,
    action,
  } satisfies RequiredPermission);

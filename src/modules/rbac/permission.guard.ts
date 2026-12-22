import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
} from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { RbacService } from '@/modules/rbac/rbac.service';
import {
  REQUIRE_PERMISSION_KEY,
  RequiredPermission,
} from '@/modules/rbac/require-permission.decorator';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

@Injectable()
export class PermissionGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly rbacService: RbacService,
  ) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const required = this.reflector.getAllAndOverride<
      RequiredPermission | undefined
    >(REQUIRE_PERMISSION_KEY, [context.getHandler(), context.getClass()]);

    // Default-deny: a route guarded without @RequirePermission is a bug.
    if (!required) {
      throw new ForbiddenException();
    }

    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    if (!user) {
      throw new ForbiddenException();
    }

    await this.rbacService.assertPermission(
      user,
      required.permission,
      required.action,
    );
    return true;
  }
}

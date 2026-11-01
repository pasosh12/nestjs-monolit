import { CanActivate, ExecutionContext, Injectable } from '@nestjs/common';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

/**
 * Bootstrap access by `User.role`, independent of RBAC grants, so an
 * admin can't lock themselves out of RBAC management.
 * Use after JwtAuthGuard.
 */
@Injectable()
export class AdminGuard implements CanActivate {
  canActivate(context: ExecutionContext): boolean {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: AuthenticatedUser }>();
    return user?.role === UserRole.ADMIN;
  }
}

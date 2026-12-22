import { ExecutionContext, ForbiddenException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { PermissionGuard } from './permission.guard';
import { RbacService } from './rbac.service';
import { RequirePermission } from './require-permission.decorator';
import { UserRole } from '@/modules/users/enums/user-role.enum';

class TestController {
  @RequirePermission('users', 'read')
  guarded() {}

  unguarded() {}
}

describe('PermissionGuard', () => {
  const rbac = { assertPermission: jest.fn() };
  const guard = new PermissionGuard(
    new Reflector(),
    rbac as unknown as RbacService,
  );
  const user = { userId: 1, email: 'u@example.com', role: UserRole.USER };

  const contextFor = (
    handler: keyof TestController,
    requestUser: object | undefined = user,
  ) =>
    ({
      getHandler: () => TestController.prototype[handler],
      getClass: () => TestController,
      switchToHttp: () => ({ getRequest: () => ({ user: requestUser }) }),
    }) as unknown as ExecutionContext;

  beforeEach(() => jest.clearAllMocks());

  it('checks the permission from metadata', async () => {
    rbac.assertPermission.mockResolvedValue(undefined);

    await expect(guard.canActivate(contextFor('guarded'))).resolves.toBe(true);
    expect(rbac.assertPermission).toHaveBeenCalledWith(user, 'users', 'read');
  });

  it('propagates a denial', async () => {
    rbac.assertPermission.mockRejectedValue(new ForbiddenException());

    await expect(
      guard.canActivate(contextFor('guarded')),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });

  it('denies a route without @RequirePermission', async () => {
    await expect(
      guard.canActivate(contextFor('unguarded')),
    ).rejects.toBeInstanceOf(ForbiddenException);
    expect(rbac.assertPermission).not.toHaveBeenCalled();
  });

  it('denies a request without an authenticated user', async () => {
    await expect(
      guard.canActivate(contextFor('guarded', undefined)),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

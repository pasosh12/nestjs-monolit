import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException } from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { RbacService } from './rbac.service';
import { RbacCacheService } from './rbac-cache.service';
import { Role } from './role.entity';
import { Permission } from './permission.entity';
import { RoleGrant } from './role-grant.entity';
import { UserRoleAssignment } from './user-role.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';

describe('RbacService', () => {
  let service: RbacService;
  let cache: RbacCacheService;

  const roles: Partial<Role>[] = [
    { id: 'r-admin', name: 'admin' },
    { id: 'r-support', name: 'support' },
    { id: 'r-user', name: 'user' },
    { id: 'r-editor', name: 'editor' },
  ];
  const permissions: Partial<Permission>[] = [
    { id: 'p-users', name: 'users', actions: ['read', 'update', 'delete'] },
  ];
  let grants: Partial<RoleGrant>[];
  const userRoles = { find: jest.fn() };

  const actor = (role: UserRole) => ({
    userId: 1,
    email: 'u@example.com',
    role,
  });

  beforeEach(async () => {
    grants = [
      { roleId: 'r-admin', permissionId: 'p-users', actions: [] },
      { roleId: 'r-support', permissionId: 'p-users', actions: ['read'] },
      { roleId: 'r-editor', permissionId: 'p-users', actions: ['update'] },
    ];
    userRoles.find.mockResolvedValue([]);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RbacService,
        RbacCacheService,
        { provide: getRepositoryToken(Role), useValue: { find: () => roles } },
        {
          provide: getRepositoryToken(Permission),
          useValue: { find: () => permissions },
        },
        {
          provide: getRepositoryToken(RoleGrant),
          useValue: { find: () => grants },
        },
        {
          provide: getRepositoryToken(UserRoleAssignment),
          useValue: userRoles,
        },
      ],
    }).compile();

    service = module.get(RbacService);
    cache = module.get(RbacCacheService);
    await cache.load();
  });

  it('treats empty grant actions as all permission actions', async () => {
    for (const action of ['read', 'update', 'delete']) {
      await expect(
        service.hasPermission(actor(UserRole.ADMIN), 'users', action),
      ).resolves.toBe(true);
    }
  });

  it('limits a grant to its listed actions', async () => {
    const support = actor(UserRole.SUPPORT);

    await expect(service.hasPermission(support, 'users', 'read')).resolves.toBe(
      true,
    );
    await expect(
      service.hasPermission(support, 'users', 'delete'),
    ).resolves.toBe(false);
  });

  it('denies a role without grants and an unknown permission', async () => {
    await expect(
      service.hasPermission(actor(UserRole.USER), 'users', 'read'),
    ).resolves.toBe(false);
    await expect(
      service.hasPermission(actor(UserRole.ADMIN), 'billing', 'read'),
    ).resolves.toBe(false);
  });

  it('adds explicitly assigned roles to the implicit one', async () => {
    userRoles.find.mockResolvedValue([{ userId: 1, roleId: 'r-editor' }]);

    await expect(
      service.hasPermission(actor(UserRole.USER), 'users', 'update'),
    ).resolves.toBe(true);
  });

  it('applies grant changes after reload without restart', async () => {
    const support = actor(UserRole.SUPPORT);
    grants[1].actions = ['read', 'delete'];

    await expect(
      service.hasPermission(support, 'users', 'delete'),
    ).resolves.toBe(false);
    await cache.invalidate();
    await expect(
      service.hasPermission(support, 'users', 'delete'),
    ).resolves.toBe(true);
  });

  it('assertPermission throws 403 when denied', async () => {
    await expect(
      service.assertPermission(actor(UserRole.USER), 'users', 'read'),
    ).rejects.toBeInstanceOf(ForbiddenException);
  });
});

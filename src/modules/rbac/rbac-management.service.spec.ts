import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  NotFoundException,
} from '@nestjs/common';
import { getRepositoryToken } from '@nestjs/typeorm';
import { QueryFailedError } from 'typeorm';
import { RbacManagementService } from './rbac-management.service';
import { RbacCacheService } from './rbac-cache.service';
import { Role } from './role.entity';
import { Permission } from './permission.entity';
import { RoleGrant } from './role-grant.entity';
import { UserRoleAssignment } from './user-role.entity';
import { UserService } from '@/modules/users/user.service';

jest.mock('typeorm-transactional', () => ({
  Transactional: () => () => undefined,
}));

const repo = () => ({
  find: jest.fn(),
  findBy: jest.fn(),
  findOneBy: jest.fn(),
  exists: jest.fn().mockResolvedValue(false),
  create: jest.fn((x: unknown) => x),
  save: jest.fn((x: unknown) => Promise.resolve(x)),
  delete: jest.fn(),
  insert: jest.fn(),
});

describe('RbacManagementService', () => {
  let service: RbacManagementService;
  const roles = repo();
  const permissions = repo();
  const grants = repo();
  const userRoles = repo();
  const cache = { invalidate: jest.fn() };
  const users = { findById: jest.fn() };

  const usersPermission = {
    id: 'p-users',
    name: 'users',
    actions: ['read', 'update'],
  };

  beforeEach(async () => {
    jest.clearAllMocks();
    for (const r of [roles, permissions, grants, userRoles]) {
      r.exists.mockResolvedValue(false);
    }

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        RbacManagementService,
        { provide: getRepositoryToken(Role), useValue: roles },
        { provide: getRepositoryToken(Permission), useValue: permissions },
        { provide: getRepositoryToken(RoleGrant), useValue: grants },
        {
          provide: getRepositoryToken(UserRoleAssignment),
          useValue: userRoles,
        },
        { provide: RbacCacheService, useValue: cache },
        { provide: UserService, useValue: users },
      ],
    }).compile();

    service = module.get(RbacManagementService);
  });

  describe('roles', () => {
    it('reloads the cache after a change', async () => {
      await service.createRole({ name: 'editor' });

      expect(cache.invalidate).toHaveBeenCalled();
    });

    it('maps a duplicate name to 409', async () => {
      roles.save.mockRejectedValueOnce(
        new QueryFailedError('INSERT', [], { code: '23505' } as never),
      );

      await expect(
        service.createRole({ name: 'editor' }),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(cache.invalidate).not.toHaveBeenCalled();
    });

    it('does not rename or delete system roles', async () => {
      roles.findOneBy.mockResolvedValue({ id: 'r-admin', name: 'admin' });

      await expect(
        service.updateRole('r-admin', { name: 'root' }),
      ).rejects.toBeInstanceOf(BadRequestException);
      await expect(service.deleteRole('r-admin')).rejects.toBeInstanceOf(
        BadRequestException,
      );
    });

    it('does not delete a role with grants', async () => {
      roles.findOneBy.mockResolvedValue({ id: 'r-editor', name: 'editor' });
      grants.exists.mockResolvedValue(true);

      await expect(service.deleteRole('r-editor')).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(roles.delete).not.toHaveBeenCalled();
    });

    it('returns 404 for a missing role', async () => {
      roles.findOneBy.mockResolvedValue(null);

      await expect(service.deleteRole('missing')).rejects.toBeInstanceOf(
        NotFoundException,
      );
    });
  });

  describe('permissions', () => {
    it('does not delete a permission with grants', async () => {
      permissions.findOneBy.mockResolvedValue(usersPermission);
      grants.exists.mockResolvedValue(true);

      await expect(service.deletePermission('p-users')).rejects.toBeInstanceOf(
        ConflictException,
      );
    });

    it('does not remove an action a grant still uses', async () => {
      permissions.findOneBy.mockResolvedValue({ ...usersPermission });
      grants.find.mockResolvedValue([{ actions: ['update'] }]);

      await expect(
        service.updatePermission('p-users', {
          name: 'users',
          actions: ['read'],
        }),
      ).rejects.toThrow('Actions are used by grants: update');
    });

    it('allows removing an action no grant lists explicitly', async () => {
      permissions.findOneBy.mockResolvedValue({ ...usersPermission });
      grants.find.mockResolvedValue([{ actions: [] }]);

      await expect(
        service.updatePermission('p-users', {
          name: 'users',
          actions: ['read'],
        }),
      ).resolves.toMatchObject({ actions: ['read'] });
    });
  });

  describe('grants', () => {
    it('rejects actions the permission does not define', async () => {
      roles.findOneBy.mockResolvedValue({ id: 'r-editor', name: 'editor' });
      permissions.findOneBy.mockResolvedValue(usersPermission);

      await expect(
        service.createGrant({
          roleId: 'r-editor',
          permissionId: 'p-users',
          actions: ['read', 'purge'],
        }),
      ).rejects.toThrow('Unknown actions for permission "users": purge');
    });

    it('creates a grant with valid actions', async () => {
      roles.findOneBy.mockResolvedValue({ id: 'r-editor', name: 'editor' });
      permissions.findOneBy.mockResolvedValue(usersPermission);

      await expect(
        service.createGrant({
          roleId: 'r-editor',
          permissionId: 'p-users',
          actions: ['read'],
        }),
      ).resolves.toMatchObject({ roleId: 'r-editor', actions: ['read'] });
      expect(cache.invalidate).toHaveBeenCalled();
    });
  });

  describe('user roles', () => {
    it('rejects unknown role ids', async () => {
      users.findById.mockResolvedValue({ id: 1 });
      roles.findBy.mockResolvedValue([]);

      await expect(
        service.setUserRoles(1, ['r-missing']),
      ).rejects.toBeInstanceOf(NotFoundException);
      expect(userRoles.delete).not.toHaveBeenCalled();
    });

    it('replaces assignments', async () => {
      users.findById.mockResolvedValue({ id: 1 });
      roles.findBy.mockResolvedValue([{ id: 'r-editor' }]);

      await service.setUserRoles(1, ['r-editor']);

      expect(userRoles.delete).toHaveBeenCalledWith({ userId: 1 });
      expect(userRoles.insert).toHaveBeenCalledWith([
        { userId: 1, roleId: 'r-editor' },
      ]);
    });
  });
});

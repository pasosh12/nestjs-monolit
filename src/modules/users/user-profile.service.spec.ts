import { Test, TestingModule } from '@nestjs/testing';
import { ForbiddenException, NotFoundException } from '@nestjs/common';
import { UserProfileService } from './user-profile.service';
import { UserService } from './user.service';
import { User } from './user.entity';
import { UserRole } from './enums/user-role.enum';
import { UserStatus } from './enums/user-status.enum';
import { RbacService } from '@/modules/rbac/rbac.service';

const makeUser = (overrides: Partial<User> = {}): User =>
  Object.assign(new User(), {
    id: 2,
    email: 'target@example.com',
    password: 'hash',
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    photoUrl: null,
    emailVerifiedAt: null,
    lastLoginAt: null,
    deletedAt: null,
    created_at: new Date('2026-01-01'),
    ...overrides,
  });

describe('UserProfileService', () => {
  let service: UserProfileService;
  const users = { findById: jest.fn() };
  const rbac = { assertPermission: jest.fn() };
  const actor = { userId: 1, email: 'me@example.com', role: UserRole.USER };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserProfileService,
        { provide: UserService, useValue: users },
        { provide: RbacService, useValue: rbac },
      ],
    }).compile();

    service = module.get(UserProfileService);
  });

  it('returns own profile without a permission check', async () => {
    users.findById.mockResolvedValue(makeUser({ id: 1 }));

    const profile = await service.getProfile(1, actor);

    expect(rbac.assertPermission).not.toHaveBeenCalled();
    expect(Object.keys(profile.fields)).toEqual([
      'role',
      'emailVerifiedAt',
      'lastLoginAt',
      'createdAt',
    ]);
  });

  it('requires users.read for another profile', async () => {
    users.findById.mockResolvedValue(makeUser());

    const profile = await service.getProfile(2, actor);

    expect(rbac.assertPermission).toHaveBeenCalledWith(actor, 'users', 'read');
    expect(profile.fields).toHaveProperty('status', UserStatus.ACTIVE);
  });

  it('denies before looking the user up', async () => {
    rbac.assertPermission.mockRejectedValueOnce(new ForbiddenException());

    await expect(service.getProfile(999, actor)).rejects.toBeInstanceOf(
      ForbiddenException,
    );
    expect(users.findById).not.toHaveBeenCalled();
  });

  it.each([
    ['missing', null],
    ['deleted', makeUser({ status: UserStatus.DELETED })],
  ])('returns 404 for a %s user', async (_, user) => {
    users.findById.mockResolvedValue(user);

    await expect(service.getProfile(2, actor)).rejects.toBeInstanceOf(
      NotFoundException,
    );
  });

  it('never exposes the password hash', async () => {
    users.findById.mockResolvedValue(makeUser({ id: 1 }));

    const profile = await service.getProfile(1, actor);

    expect(JSON.stringify(profile)).not.toContain('hash');
    expect(profile).toEqual({
      id: 1,
      email: 'target@example.com',
      photo: null,
      fields: expect.any(Object) as unknown,
    });
  });
});

import { Test, TestingModule } from '@nestjs/testing';
import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  NotFoundException,
} from '@nestjs/common';
import { UserProfileService } from './user-profile.service';
import { UserService } from './user.service';
import { User } from './user.entity';
import { UserRole } from './enums/user-role.enum';
import { UserStatus } from './enums/user-status.enum';
import { RbacService } from '@/modules/rbac/rbac.service';
import { ChallengeService } from '@/modules/auth/challenge/challenge.service';

jest.mock('typeorm-transactional', () => ({
  Transactional: () => () => undefined,
}));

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
  const users = {
    findById: jest.fn(),
    findByEmail: jest.fn(),
    save: jest.fn((user: User) => Promise.resolve(user)),
  };
  const rbac = { assertPermission: jest.fn() };
  const ticket = { challengeId: 'c1', expiresAt: new Date() };
  const challenges = {
    create: jest.fn().mockResolvedValue(ticket),
    verify: jest.fn(),
    resend: jest.fn().mockResolvedValue(ticket),
  };
  const actor = { userId: 1, email: 'me@example.com', role: UserRole.USER };

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        UserProfileService,
        { provide: UserService, useValue: users },
        { provide: RbacService, useValue: rbac },
        { provide: ChallengeService, useValue: challenges },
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

  describe('updateProfile', () => {
    const admin = { userId: 1, email: 'a@example.com', role: UserRole.ADMIN };

    it('lets self change the photo', async () => {
      users.findById.mockResolvedValue(makeUser({ id: 1 }));

      const profile = await service.updateProfile(
        1,
        { photoUrl: 'https://cdn.example.com/me.png' },
        actor,
      );

      expect(rbac.assertPermission).not.toHaveBeenCalled();
      expect(profile.photo).toBe('https://cdn.example.com/me.png');
    });

    it('does not let self change email, even with users.update', async () => {
      await expect(
        service.updateProfile(1, { email: 'new@example.com' }, admin),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(users.save).not.toHaveBeenCalled();
    });

    it('requires users.update for another user', async () => {
      rbac.assertPermission.mockRejectedValueOnce(new ForbiddenException());

      await expect(
        service.updateProfile(2, { photoUrl: null }, actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(rbac.assertPermission).toHaveBeenCalledWith(
        actor,
        'users',
        'update',
      );
      expect(users.findById).not.toHaveBeenCalled();
    });

    it('lets an admin change email and resets verification', async () => {
      users.findById.mockResolvedValue(
        makeUser({ emailVerifiedAt: new Date() }),
      );
      users.findByEmail.mockResolvedValue(null);

      const profile = await service.updateProfile(
        2,
        { email: '  New@Example.com ' },
        admin,
      );

      expect(profile.email).toBe('new@example.com');
      expect(profile.fields.emailVerifiedAt).toBeNull();
    });

    it('rejects an email that belongs to someone else', async () => {
      users.findById.mockResolvedValue(makeUser());
      users.findByEmail.mockResolvedValue(makeUser({ id: 3 }));

      await expect(
        service.updateProfile(2, { email: 'taken@example.com' }, admin),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(users.save).not.toHaveBeenCalled();
    });

    it.each([
      ['unknown fields', { password: 'x' }],
      ['an empty body', {}],
      ['a non-object body', null],
      ['an invalid url', { photoUrl: 'javascript:alert(1)' }],
    ])('rejects %s with 400', async (_, body) => {
      users.findById.mockResolvedValue(makeUser({ id: 1 }));

      await expect(
        service.updateProfile(1, body, actor),
      ).rejects.toBeInstanceOf(BadRequestException);
      expect(users.save).not.toHaveBeenCalled();
    });

    it('returns 404 for a missing user', async () => {
      users.findById.mockResolvedValue(null);

      await expect(
        service.updateProfile(2, { photoUrl: null }, admin),
      ).rejects.toBeInstanceOf(NotFoundException);
    });
  });

  describe('email change', () => {
    const me = () => makeUser({ id: 1, email: 'me@example.com' });

    it('sends a code to the new email without changing it yet', async () => {
      users.findById.mockResolvedValue(me());
      users.findByEmail.mockResolvedValue(null);

      await expect(
        service.requestEmailChange(1, 'new@example.com', actor),
      ).resolves.toEqual({ confirmationRequired: true, ...ticket });
      expect(challenges.create).toHaveBeenCalledWith(
        1,
        'email-change',
        'new@example.com',
      );
      expect(users.save).not.toHaveBeenCalled();
    });

    it('is forbidden for another user, even with permissions', async () => {
      await expect(
        service.requestEmailChange(2, 'new@example.com', actor),
      ).rejects.toBeInstanceOf(ForbiddenException);
      expect(challenges.create).not.toHaveBeenCalled();
    });

    it('rejects the current email and a taken one', async () => {
      users.findById.mockResolvedValue(me());

      await expect(
        service.requestEmailChange(1, 'me@example.com', actor),
      ).rejects.toBeInstanceOf(BadRequestException);

      users.findByEmail.mockResolvedValue(makeUser({ id: 3 }));
      await expect(
        service.requestEmailChange(1, 'taken@example.com', actor),
      ).rejects.toBeInstanceOf(ConflictException);
      expect(challenges.create).not.toHaveBeenCalled();
    });

    it('changes and verifies the email on a valid code', async () => {
      challenges.verify.mockResolvedValue({
        userId: 1,
        email: 'new@example.com',
      });
      users.findById.mockResolvedValue(me());

      const profile = await service.confirmEmailChange(
        1,
        'c1',
        '123456',
        actor,
      );

      expect(challenges.verify).toHaveBeenCalledWith(
        'c1',
        'email-change',
        '123456',
      );
      expect(profile.email).toBe('new@example.com');
      expect(profile.fields.emailVerifiedAt).toBeInstanceOf(Date);
    });

    it("rejects another user's challenge", async () => {
      challenges.verify.mockResolvedValue({
        userId: 9,
        email: 'x@example.com',
      });

      await expect(
        service.confirmEmailChange(1, 'c1', '123456', actor),
      ).rejects.toThrow('Invalid code');
      expect(users.save).not.toHaveBeenCalled();
    });
  });
});

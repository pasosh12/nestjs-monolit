import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { QueryFailedError } from 'typeorm';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { ConfigService } from '@/core/config/config.service';
import { UserService } from '@/modules/users/user.service';
import { User } from '@/modules/users/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { UserStatus } from '@/modules/users/enums/user-status.enum';

const PASSWORD = 'Passw0rd!';
const PASSWORD_HASH = bcrypt.hashSync(PASSWORD, 4);

const makeUser = (overrides: Partial<User> = {}): User =>
  Object.assign(new User(), {
    id: 1,
    email: 'user@example.com',
    password: PASSWORD_HASH,
    role: UserRole.USER,
    status: UserStatus.ACTIVE,
    photoUrl: null,
    emailVerifiedAt: null,
    lastLoginAt: null,
    deletedAt: null,
    created_at: new Date(),
    ...overrides,
  });

describe('AuthService', () => {
  let service: AuthService;
  const tokens = { accessToken: 'access', refreshToken: 'refresh' };
  const userService = {
    findByEmail: jest.fn(),
    findById: jest.fn(),
    create: jest.fn(),
    markLogin: jest.fn(),
  };
  const tokenService = {
    createTokenPair: jest.fn().mockResolvedValue(tokens),
    verifyRefreshToken: jest.fn(),
  };
  const config = { get: jest.fn().mockReturnValue(false) };

  beforeEach(async () => {
    jest.clearAllMocks();
    config.get.mockReturnValue(false);

    const module: TestingModule = await Test.createTestingModule({
      providers: [
        AuthService,
        { provide: UserService, useValue: userService },
        { provide: TokenService, useValue: tokenService },
        { provide: ConfigService, useValue: config },
      ],
    }).compile();

    service = module.get(AuthService);
  });

  describe('register', () => {
    it('hashes the password and never returns it', async () => {
      userService.findByEmail.mockResolvedValue(null);
      userService.create.mockImplementation((email: string, hash: string) =>
        Promise.resolve(makeUser({ email, password: hash })),
      );

      const result = await service.register({
        email: 'new@example.com',
        password: PASSWORD,
        confirmPassword: PASSWORD,
      });

      const [, storedHash] = userService.create.mock.calls[0] as [
        string,
        string,
      ];
      expect(storedHash).not.toBe(PASSWORD);
      expect(await bcrypt.compare(PASSWORD, storedHash)).toBe(true);
      expect(result.user).not.toHaveProperty('password');
      expect(result.user.email).toBe('new@example.com');
    });

    it('rejects an existing email', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());

      await expect(
        service.register({
          email: 'user@example.com',
          password: PASSWORD,
          confirmPassword: PASSWORD,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });

    it('maps a unique violation from a concurrent insert to 409', async () => {
      userService.findByEmail.mockResolvedValue(null);
      userService.create.mockRejectedValue(
        new QueryFailedError('INSERT', [], { code: '23505' } as never),
      );

      await expect(
        service.register({
          email: 'new@example.com',
          password: PASSWORD,
          confirmPassword: PASSWORD,
        }),
      ).rejects.toBeInstanceOf(ConflictException);
    });
  });

  describe('signIn', () => {
    it('issues tokens and marks login for valid credentials', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());

      const result = await service.signIn('user@example.com', PASSWORD);

      expect(result.tokens).toBe(tokens);
      expect(result.user).not.toHaveProperty('password');
      expect(userService.markLogin).toHaveBeenCalledWith(1);
    });

    it.each([
      ['unknown email', null, PASSWORD],
      ['wrong password', makeUser(), 'wrong'],
      ['blocked user', makeUser({ status: UserStatus.BLOCKED }), PASSWORD],
    ])('returns the same 401 for %s', async (_, user, password) => {
      userService.findByEmail.mockResolvedValue(user);

      await expect(
        service.signIn('user@example.com', password),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
      expect(tokenService.createTokenPair).not.toHaveBeenCalled();
    });

    it('does not issue tokens while login confirmation is required', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());
      config.get.mockImplementation(
        (key: string) => key === 'AUTH_EMAIL_CONFIRMATION_LOGIN_ENABLED',
      );

      await expect(
        service.signIn('user@example.com', PASSWORD),
      ).rejects.toBeInstanceOf(NotImplementedException);
      expect(tokenService.createTokenPair).not.toHaveBeenCalled();
    });
  });

  describe('refresh', () => {
    it('issues a new pair for an active user', async () => {
      tokenService.verifyRefreshToken.mockResolvedValue({ sub: 1 });
      userService.findById.mockResolvedValue(makeUser());

      await expect(service.refresh('token')).resolves.toBe(tokens);
    });

    it.each([
      ['missing user', null],
      ['deleted user', makeUser({ status: UserStatus.DELETED })],
    ])('rejects a %s', async (_, user) => {
      tokenService.verifyRefreshToken.mockResolvedValue({ sub: 1 });
      userService.findById.mockResolvedValue(user);

      await expect(service.refresh('token')).rejects.toBeInstanceOf(
        UnauthorizedException,
      );
    });
  });
});

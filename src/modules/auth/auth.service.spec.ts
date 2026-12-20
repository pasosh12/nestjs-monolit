import { Test, TestingModule } from '@nestjs/testing';
import {
  ConflictException,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { QueryFailedError } from 'typeorm';
import { AuthService } from './auth.service';
import { TokenService } from './token.service';
import { ChallengeService } from './challenge/challenge.service';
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
    save: jest.fn((u: User) => Promise.resolve(u)),
    markLogin: jest.fn(),
  };
  const ticket = { challengeId: 'c1', expiresAt: new Date() };
  const challengeService = {
    create: jest.fn().mockResolvedValue(ticket),
    verify: jest.fn(),
    resend: jest.fn().mockResolvedValue(ticket),
  };
  const enableFlags = (...keys: string[]) =>
    config.get.mockImplementation((key: string) => keys.includes(key));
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
        { provide: ChallengeService, useValue: challengeService },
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
      if (!('user' in result)) throw new Error('expected a user');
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
      if (!('tokens' in result)) throw new Error('expected tokens');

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

    it('sends a code instead of tokens while login confirmation is on', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());
      enableFlags('AUTH_EMAIL_CONFIRMATION_LOGIN_ENABLED');

      await expect(
        service.signIn('user@example.com', PASSWORD),
      ).resolves.toEqual({ confirmationRequired: true, ...ticket });
      expect(challengeService.create).toHaveBeenCalledWith(
        1,
        'login',
        'user@example.com',
      );
      expect(tokenService.createTokenPair).not.toHaveBeenCalled();
    });

    it('rejects a pending user with the same 401', async () => {
      userService.findByEmail.mockResolvedValue(
        makeUser({ status: UserStatus.PENDING }),
      );

      await expect(
        service.signIn('user@example.com', PASSWORD),
      ).rejects.toThrow(new UnauthorizedException('Invalid email or password'));
    });
  });

  describe('with registration confirmation on', () => {
    const dto = {
      email: 'new@example.com',
      password: PASSWORD,
      confirmPassword: PASSWORD,
    };

    beforeEach(() =>
      enableFlags('AUTH_EMAIL_CONFIRMATION_REGISTRATION_ENABLED'),
    );

    it('creates a pending user and sends a code', async () => {
      userService.findByEmail.mockResolvedValue(null);
      userService.create.mockImplementation((email: string) =>
        Promise.resolve(makeUser({ id: 7, email, status: UserStatus.PENDING })),
      );

      await expect(service.register(dto)).resolves.toEqual({
        confirmationRequired: true,
        ...ticket,
      });
      expect(userService.create).toHaveBeenCalledWith(
        'new@example.com',
        expect.any(String),
        UserStatus.PENDING,
      );
      expect(challengeService.create).toHaveBeenCalledWith(
        7,
        'registration',
        'new@example.com',
      );
    });

    it('lets a pending user register again with a new password', async () => {
      const pending = makeUser({ status: UserStatus.PENDING });
      userService.findByEmail.mockResolvedValue(pending);

      await service.register(dto);

      expect(userService.create).not.toHaveBeenCalled();
      const saved = userService.save.mock.calls[0][0];
      expect(await bcrypt.compare(PASSWORD, saved.password)).toBe(true);
      expect(challengeService.create).toHaveBeenCalled();
    });

    it('still rejects an active email', async () => {
      userService.findByEmail.mockResolvedValue(makeUser());

      await expect(service.register(dto)).rejects.toBeInstanceOf(
        ConflictException,
      );
      expect(challengeService.create).not.toHaveBeenCalled();
    });

    it('activates the user on a valid code', async () => {
      const pending = makeUser({ status: UserStatus.PENDING });
      challengeService.verify.mockResolvedValue({ userId: 1 });
      userService.findById.mockResolvedValue(pending);

      const result = await service.confirmRegistration('c1', '123456');

      expect(challengeService.verify).toHaveBeenCalledWith(
        'c1',
        'registration',
        '123456',
      );
      expect(result.user.status).toBe(UserStatus.ACTIVE);
      expect(result.user.emailVerifiedAt).toBeInstanceOf(Date);
    });
  });

  describe('confirmLogin', () => {
    it('issues tokens after a valid code', async () => {
      enableFlags('AUTH_EMAIL_CONFIRMATION_LOGIN_ENABLED');
      challengeService.verify.mockResolvedValue({ userId: 1 });
      userService.findById.mockResolvedValue(makeUser());

      const result = await service.confirmLogin('c1', '123456');

      expect(result.tokens).toBe(tokens);
      expect(userService.markLogin).toHaveBeenCalledWith(1);
    });
  });

  it.each([
    ['confirmRegistration', () => service.confirmRegistration('c1', '1')],
    ['confirmLogin', () => service.confirmLogin('c1', '1')],
    ['resendCode', () => service.resendCode('login', 'c1')],
  ])('%s is 404 while its flag is off', async (_, call) => {
    await expect(call()).rejects.toBeInstanceOf(NotFoundException);
    expect(challengeService.verify).not.toHaveBeenCalled();
    expect(challengeService.resend).not.toHaveBeenCalled();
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

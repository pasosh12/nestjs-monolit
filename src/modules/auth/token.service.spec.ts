import { Test, TestingModule } from '@nestjs/testing';
import { UnauthorizedException } from '@nestjs/common';
import { JwtModule, JwtService } from '@nestjs/jwt';
import {
  ACCESS_TOKEN_COOKIE,
  REFRESH_TOKEN_COOKIE,
  TokenService,
} from './token.service';
import { ConfigService } from '@/core/config/config.service';
import { User } from '@/modules/users/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';

const env: Record<string, unknown> = {
  JWT_ACCESS_SECRET: 'a'.repeat(32),
  JWT_REFRESH_SECRET: 'r'.repeat(32),
  JWT_ACCESS_TTL: '15m',
  JWT_REFRESH_TTL: '30d',
  NODE_ENV: 'development',
};

describe('TokenService', () => {
  let service: TokenService;
  let jwt: JwtService;
  const user = Object.assign(new User(), {
    id: 7,
    email: 'user@example.com',
    role: UserRole.USER,
  });

  beforeEach(async () => {
    const module: TestingModule = await Test.createTestingModule({
      imports: [JwtModule.register({})],
      providers: [
        TokenService,
        { provide: ConfigService, useValue: { get: (k: string) => env[k] } },
      ],
    }).compile();

    service = module.get(TokenService);
    jwt = module.get(JwtService);
  });

  it('signs access and refresh tokens with different secrets', async () => {
    const { accessToken, refreshToken } = await service.createTokenPair(user);

    await expect(
      jwt.verifyAsync(accessToken, { secret: env.JWT_ACCESS_SECRET as string }),
    ).resolves.toMatchObject({ sub: 7, tokenType: 'access' });
    await expect(
      jwt.verifyAsync(refreshToken, {
        secret: env.JWT_ACCESS_SECRET as string,
      }),
    ).rejects.toThrow();
  });

  it('keeps sensitive data out of the payload', async () => {
    const token = await service.createAccessToken(
      Object.assign(user, { password: 'hash' }),
    );

    expect(Object.keys(jwt.decode(token)).sort()).toEqual(
      ['email', 'exp', 'iat', 'role', 'sub', 'tokenType'].sort(),
    );
  });

  it('accepts a valid refresh token', async () => {
    const token = await service.createRefreshToken(user);

    await expect(service.verifyRefreshToken(token)).resolves.toMatchObject({
      sub: 7,
      tokenType: 'refresh',
    });
  });

  it.each([
    ['missing', () => Promise.resolve(undefined)],
    ['garbage', () => Promise.resolve('not-a-jwt')],
    // Signed with the refresh secret but typed as access.
    [
      'wrong type',
      async () =>
        jwt.signAsync(
          { sub: 7, tokenType: 'access' },
          { secret: env.JWT_REFRESH_SECRET as string },
        ),
    ],
    [
      'expired',
      async () =>
        jwt.signAsync(
          { sub: 7, tokenType: 'refresh' },
          { secret: env.JWT_REFRESH_SECRET as string, expiresIn: -1 },
        ),
    ],
  ])('rejects a %s refresh token', async (_, makeToken) => {
    await expect(
      service.verifyRefreshToken(await makeToken()),
    ).rejects.toBeInstanceOf(UnauthorizedException);
  });

  it('sets HttpOnly cookies that expire with their tokens', async () => {
    const pair = await service.createTokenPair(user);
    const reply = {
      setCookie: jest.fn<void, [string, string, { expires: Date }]>(),
    };

    service.setTokenCookies(reply as never, pair);

    const cookies = Object.fromEntries(
      reply.setCookie.mock.calls.map(([name, , opts]) => [name, opts]),
    );
    for (const [name, token] of [
      [ACCESS_TOKEN_COOKIE, pair.accessToken],
      [REFRESH_TOKEN_COOKIE, pair.refreshToken],
    ]) {
      expect(cookies[name]).toMatchObject({
        httpOnly: true,
        sameSite: 'lax',
        path: '/',
        secure: false,
      });
      expect(cookies[name].expires.getTime()).toBe(
        jwt.decode<{ exp: number }>(token).exp * 1000,
      );
    }
  });
});

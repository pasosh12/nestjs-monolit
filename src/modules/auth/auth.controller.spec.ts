import { Test, TestingModule } from '@nestjs/testing';
import { AuthController } from './auth.controller';
import { AuthService } from './auth.service';
import { REFRESH_TOKEN_COOKIE, TokenService } from './token.service';

describe('AuthController', () => {
  let controller: AuthController;
  const tokens = { accessToken: 'access', refreshToken: 'refresh' };
  const authService = { signIn: jest.fn(), refresh: jest.fn() };
  const tokenService = {
    setTokenCookies: jest.fn(),
    clearTokenCookies: jest.fn(),
  };
  const reply = {} as never;

  beforeEach(async () => {
    jest.clearAllMocks();

    const module: TestingModule = await Test.createTestingModule({
      controllers: [AuthController],
      providers: [
        { provide: AuthService, useValue: authService },
        { provide: TokenService, useValue: tokenService },
      ],
    }).compile();

    controller = module.get(AuthController);
  });

  it('login puts tokens into cookies, not into the body', async () => {
    const user = { id: 1, email: 'user@example.com' };
    authService.signIn.mockResolvedValue({ user, tokens });

    const body = await controller.login(
      { email: 'user@example.com', password: 'secret' },
      reply,
    );

    expect(body).toEqual({ user });
    expect(tokenService.setTokenCookies).toHaveBeenCalledWith(reply, tokens);
  });

  it('refresh reads the refresh cookie and rotates both tokens', async () => {
    authService.refresh.mockResolvedValue(tokens);

    await controller.refresh(
      { cookies: { [REFRESH_TOKEN_COOKIE]: 'old' } } as never,
      reply,
    );

    expect(authService.refresh).toHaveBeenCalledWith('old');
    expect(tokenService.setTokenCookies).toHaveBeenCalledWith(reply, tokens);
  });

  it('logout clears cookies', () => {
    controller.logout(reply);

    expect(tokenService.clearTokenCookies).toHaveBeenCalledWith(reply);
  });
});

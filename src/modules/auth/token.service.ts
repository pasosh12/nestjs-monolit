import { Injectable, UnauthorizedException } from '@nestjs/common';
import { JwtService, JwtSignOptions } from '@nestjs/jwt';
import { FastifyReply } from 'fastify';
import { CookieSerializeOptions } from '@fastify/cookie';
import { ConfigService } from '@/core/config/config.service';
import { User } from '@/modules/users/user.entity';
import {
  JwtPayload,
  TokenPair,
  TokenType,
} from '@/modules/auth/types/jwt-payload.type';

export const ACCESS_TOKEN_COOKIE = 'access_token';
export const REFRESH_TOKEN_COOKIE = 'refresh_token';

@Injectable()
export class TokenService {
  constructor(
    private readonly jwtService: JwtService,
    private readonly config: ConfigService,
  ) {}

  async createAccessToken(user: User): Promise<string> {
    return this.sign(user, 'access');
  }

  async createRefreshToken(user: User): Promise<string> {
    return this.sign(user, 'refresh');
  }

  async createTokenPair(user: User): Promise<TokenPair> {
    const [accessToken, refreshToken] = await Promise.all([
      this.createAccessToken(user),
      this.createRefreshToken(user),
    ]);
    return { accessToken, refreshToken };
  }

  /**
   * Verifies signature, expiry and token type. Any failure is reported
   * as a plain 401 so the client can't tell what exactly was wrong.
   */
  async verifyRefreshToken(token: string | undefined): Promise<JwtPayload> {
    if (!token) {
      throw new UnauthorizedException();
    }
    try {
      const payload = await this.jwtService.verifyAsync<JwtPayload>(token, {
        secret: this.config.get('JWT_REFRESH_SECRET'),
      });
      if (payload.tokenType !== 'refresh') {
        throw new UnauthorizedException();
      }
      return payload;
    } catch {
      throw new UnauthorizedException();
    }
  }

  setTokenCookies(reply: FastifyReply, pair: TokenPair): void {
    reply.setCookie(ACCESS_TOKEN_COOKIE, pair.accessToken, {
      ...this.cookieOptions(),
      expires: this.expiresAt(pair.accessToken),
    });
    reply.setCookie(REFRESH_TOKEN_COOKIE, pair.refreshToken, {
      ...this.cookieOptions(),
      expires: this.expiresAt(pair.refreshToken),
    });
  }

  clearTokenCookies(reply: FastifyReply): void {
    reply.clearCookie(ACCESS_TOKEN_COOKIE, this.cookieOptions());
    reply.clearCookie(REFRESH_TOKEN_COOKIE, this.cookieOptions());
  }

  private async sign(user: User, tokenType: TokenType): Promise<string> {
    const payload: JwtPayload = {
      sub: user.id,
      email: user.email,
      role: user.role,
      tokenType,
    };
    const isAccess = tokenType === 'access';

    return this.jwtService.signAsync(payload, {
      secret: this.config.get(
        isAccess ? 'JWT_ACCESS_SECRET' : 'JWT_REFRESH_SECRET',
      ),
      expiresIn: this.config.get(
        isAccess ? 'JWT_ACCESS_TTL' : 'JWT_REFRESH_TTL',
      ) as JwtSignOptions['expiresIn'],
    });
  }

  /**
   * Cookie lifetime is taken from the token itself, so it always
   * matches the configured JWT TTL.
   */
  private expiresAt(token: string): Date {
    const { exp } = this.jwtService.decode<{ exp: number }>(token);
    return new Date(exp * 1000);
  }

  private cookieOptions(): CookieSerializeOptions {
    return {
      httpOnly: true,
      secure: this.config.get('NODE_ENV') === 'production',
      sameSite: 'lax',
      path: '/',
    };
  }
}

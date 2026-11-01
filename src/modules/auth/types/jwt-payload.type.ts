import { UserRole } from '@/modules/users/enums/user-role.enum';

export type TokenType = 'access' | 'refresh';

export interface JwtPayload {
  sub: number;
  email: string;
  role: UserRole;
  tokenType: TokenType;
}

export interface TokenPair {
  accessToken: string;
  refreshToken: string;
}

/**
 * Shape of `request.user` after JwtAuthGuard passes.
 */
export interface AuthenticatedUser {
  userId: number;
  email: string;
  role: UserRole;
}

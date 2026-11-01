import {
  ConflictException,
  Injectable,
  NotImplementedException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { QueryFailedError } from 'typeorm';
import { ConfigService } from '@/core/config/config.service';
import { UserService } from '@/modules/users/user.service';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import {
  toUserResponse,
  UserResponse,
} from '@/modules/users/dto/user-response.dto';
import { CreateUserDto } from '@/modules/auth/dto/create-user.dto';
import { TokenService } from '@/modules/auth/token.service';
import { TokenPair } from '@/modules/auth/types/jwt-payload.type';

const BCRYPT_COST = 12;
const PG_UNIQUE_VIOLATION = '23505';
const INVALID_CREDENTIALS = 'Invalid email or password';

/**
 * Compared against when the email is unknown, so a login attempt for a
 * missing user takes as long as one with a wrong password.
 */
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password', BCRYPT_COST);

export interface LoginResult {
  user: UserResponse;
  tokens: TokenPair;
}

@Injectable()
export class AuthService {
  constructor(
    private readonly userService: UserService,
    private readonly tokenService: TokenService,
    private readonly config: ConfigService,
  ) {}

  async register(
    createUserDto: CreateUserDto,
  ): Promise<{ message: string; user: UserResponse }> {
    const { email, password } = createUserDto;

    const userExist = await this.userService.findByEmail(email);
    if (userExist) {
      throw new ConflictException('User already exist');
    }

    const hashedPassword = await bcrypt.hash(password, BCRYPT_COST);
    try {
      const newUser = await this.userService.create(email, hashedPassword);
      return {
        message: 'User successfully registered',
        user: toUserResponse(newUser),
      };
    } catch (error) {
      // Two concurrent registrations can both pass the check above.
      if (
        error instanceof QueryFailedError &&
        (error.driverError as { code?: string })?.code === PG_UNIQUE_VIOLATION
      ) {
        throw new ConflictException('User already exist');
      }
      throw error;
    }
  }

  async signIn(email: string, password: string): Promise<LoginResult> {
    const user = await this.userService.findByEmail(email);

    const isMatch = await bcrypt.compare(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !isMatch || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (this.config.get('AUTH_EMAIL_CONFIRMATION_LOGIN_ENABLED')) {
      // Fail closed until the OTP challenge flow exists: never issue
      // tokens while login confirmation is required.
      throw new NotImplementedException(
        'Login email confirmation is not implemented yet',
      );
    }

    await this.userService.markLogin(user.id);
    const tokens = await this.tokenService.createTokenPair(user);

    return { user: toUserResponse(user), tokens };
  }

  async refresh(refreshToken: string | undefined): Promise<TokenPair> {
    const payload = await this.tokenService.verifyRefreshToken(refreshToken);

    const user = await this.userService.findById(payload.sub);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException();
    }

    return this.tokenService.createTokenPair(user);
  }
}

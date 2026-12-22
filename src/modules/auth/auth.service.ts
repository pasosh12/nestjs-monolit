import {
  ConflictException,
  Injectable,
  Logger,
  NotFoundException,
  UnauthorizedException,
} from '@nestjs/common';
import bcrypt from 'bcrypt';
import { ConfigService } from '@/core/config/config.service';
import { isUniqueViolation } from '@/common/database/is-unique-violation';
import { UserService } from '@/modules/users/user.service';
import { User } from '@/modules/users/user.entity';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import {
  toUserResponse,
  UserResponse,
} from '@/modules/users/dto/user-response.dto';
import { CreateUserDto } from '@/modules/auth/dto/create-user.dto';
import { TokenService } from '@/modules/auth/token.service';
import { TokenPair } from '@/modules/auth/types/jwt-payload.type';
import {
  ChallengeService,
  confirmationRequired,
  ConfirmationRequired,
} from '@/modules/auth/challenge/challenge.service';

const BCRYPT_COST = 12;
const INVALID_CREDENTIALS = 'Invalid email or password';

/**
 * Compared against when the email is unknown, so a login attempt for a
 * missing user takes as long as one with a wrong password.
 */
const DUMMY_PASSWORD_HASH = bcrypt.hashSync('dummy-password', BCRYPT_COST);

export interface RegisterResult {
  message: string;
  user: UserResponse;
}

export interface LoginResult {
  user: UserResponse;
  tokens: TokenPair;
}

type ConfirmedFlow = 'registration' | 'login';

const FLAGS = {
  registration: 'AUTH_EMAIL_CONFIRMATION_REGISTRATION_ENABLED',
  login: 'AUTH_EMAIL_CONFIRMATION_LOGIN_ENABLED',
} as const;

@Injectable()
export class AuthService {
  private readonly logger = new Logger(AuthService.name);

  constructor(
    private readonly userService: UserService,
    private readonly tokenService: TokenService,
    private readonly challengeService: ChallengeService,
    private readonly config: ConfigService,
  ) {}

  /**
   * With registration confirmation on, the user is created as pending and
   * gets a code; registering again while pending replaces password and code.
   */
  async register({
    email,
    password,
  }: CreateUserDto): Promise<RegisterResult | ConfirmationRequired> {
    const confirm = this.isConfirmationEnabled('registration');
    const existing = await this.userService.findByEmail(email);
    if (existing && !(confirm && existing.status === UserStatus.PENDING)) {
      throw new ConflictException('User already exist');
    }

    const passwordHash = await bcrypt.hash(password, BCRYPT_COST);
    let user: User;
    try {
      if (existing) {
        existing.password = passwordHash;
        user = await this.userService.save(existing);
      } else {
        user = await this.userService.create(
          email,
          passwordHash,
          confirm ? UserStatus.PENDING : UserStatus.ACTIVE,
        );
      }
    } catch (error) {
      // Two concurrent registrations can both pass the check above.
      if (isUniqueViolation(error)) {
        throw new ConflictException('User already exist');
      }
      throw error;
    }

    if (confirm) {
      this.logger.log(`Registration pending confirmation: user ${user.id}`);
      return this.startConfirmation(user, 'registration');
    }
    this.logger.log(`User registered: ${user.id}`);
    return {
      message: 'User successfully registered',
      user: toUserResponse(user),
    };
  }

  async confirmRegistration(
    challengeId: string,
    code: string,
  ): Promise<RegisterResult> {
    this.assertConfirmationEnabled('registration');
    const { userId } = await this.challengeService.verify(
      challengeId,
      'registration',
      code,
    );

    const user = await this.userService.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.status === UserStatus.PENDING) {
      user.status = UserStatus.ACTIVE;
      user.emailVerifiedAt = new Date();
      await this.userService.save(user);
    }

    this.logger.log(`Registration confirmed: user ${user.id}`);
    return {
      message: 'User successfully registered',
      user: toUserResponse(user),
    };
  }

  async signIn(
    email: string,
    password: string,
  ): Promise<LoginResult | ConfirmationRequired> {
    const user = await this.userService.findByEmail(email);

    const isMatch = await bcrypt.compare(
      password,
      user?.password ?? DUMMY_PASSWORD_HASH,
    );
    if (!user || !isMatch || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException(INVALID_CREDENTIALS);
    }

    if (this.isConfirmationEnabled('login')) {
      return this.startConfirmation(user, 'login');
    }
    return this.issueLogin(user);
  }

  async confirmLogin(challengeId: string, code: string): Promise<LoginResult> {
    this.assertConfirmationEnabled('login');
    const { userId } = await this.challengeService.verify(
      challengeId,
      'login',
      code,
    );

    const user = await this.userService.findById(userId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException();
    }
    return this.issueLogin(user);
  }

  async resendCode(
    flow: ConfirmedFlow,
    challengeId: string,
  ): Promise<ConfirmationRequired> {
    this.assertConfirmationEnabled(flow);
    return confirmationRequired(
      await this.challengeService.resend(challengeId, flow),
    );
  }

  async refresh(refreshToken: string | undefined): Promise<TokenPair> {
    const payload = await this.tokenService.verifyRefreshToken(refreshToken);

    const user = await this.userService.findById(payload.sub);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new UnauthorizedException();
    }

    return this.tokenService.createTokenPair(user);
  }

  async me(userId: number): Promise<UserResponse> {
    const user = await this.userService.findById(userId);
    if (!user) {
      throw new NotFoundException();
    }
    return toUserResponse(user);
  }

  private async startConfirmation(
    user: User,
    flow: ConfirmedFlow,
  ): Promise<ConfirmationRequired> {
    return confirmationRequired(
      await this.challengeService.create(user.id, flow, user.email),
    );
  }

  private async issueLogin(user: User): Promise<LoginResult> {
    await this.userService.markLogin(user.id);
    const tokens = await this.tokenService.createTokenPair(user);
    return { user: toUserResponse(user), tokens };
  }

  private isConfirmationEnabled(flow: ConfirmedFlow): boolean {
    return Boolean(this.config.get(FLAGS[flow]));
  }

  /** Confirm and resend endpoints exist only while their flag is on. */
  private assertConfirmationEnabled(flow: ConfirmedFlow): void {
    if (!this.isConfirmationEnabled(flow)) {
      throw new NotFoundException();
    }
  }
}

import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UseGuards,
  UsePipes,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import type { FastifyReply, FastifyRequest } from 'fastify';
import { ApiJoiBody } from '@/common/swagger/api-joi-body.decorator';
import { AuthService } from '@/modules/auth/auth.service';
import {
  REFRESH_TOKEN_COOKIE,
  TokenService,
} from '@/modules/auth/token.service';
import { JoiValidationPipe } from '@/common/pipes/joi-validation.pipe';
import {
  type CreateUserDto,
  createUserSchema,
} from '@/modules/auth/dto/create-user.dto';
import { type LoginDto, loginSchema } from '@/modules/auth/dto/login.dto';
import {
  type ConfirmCodeDto,
  confirmCodeSchema,
  type ResendCodeDto,
  resendCodeSchema,
} from '@/modules/auth/dto/confirm-code.dto';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

const PER_MINUTE = (limit: number) => ({
  default: { limit, ttl: 60_000 },
});

@ApiTags('auth')
@Controller('auth')
@UseGuards(ThrottlerGuard)
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  /** 201 with the user, or 201 with a challengeId when confirmation is on. */
  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @Throttle(PER_MINUTE(5))
  @UsePipes(new JoiValidationPipe(createUserSchema))
  @ApiJoiBody(createUserSchema)
  async register(@Body() createUserDto: CreateUserDto) {
    return this.authService.register(createUserDto);
  }

  @Post('register/confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle(PER_MINUTE(10))
  @UsePipes(new JoiValidationPipe(confirmCodeSchema))
  @ApiJoiBody(confirmCodeSchema)
  async confirmRegistration(@Body() dto: ConfirmCodeDto) {
    return this.authService.confirmRegistration(dto.challengeId, dto.code);
  }

  @Post('register/resend')
  @HttpCode(HttpStatus.OK)
  @Throttle(PER_MINUTE(3))
  @UsePipes(new JoiValidationPipe(resendCodeSchema))
  @ApiJoiBody(resendCodeSchema)
  async resendRegistrationCode(@Body() dto: ResendCodeDto) {
    return this.authService.resendCode('registration', dto.challengeId);
  }

  /** Sets cookies, or returns a challengeId when login confirmation is on. */
  @Post('login')
  @HttpCode(HttpStatus.OK)
  @Throttle(PER_MINUTE(10))
  @UsePipes(new JoiValidationPipe(loginSchema))
  @ApiJoiBody(loginSchema)
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const result = await this.authService.signIn(
      loginDto.email,
      loginDto.password,
    );
    if (!('tokens' in result)) {
      return result;
    }
    this.tokenService.setTokenCookies(reply, result.tokens);
    return { user: result.user };
  }

  @Post('login/confirm')
  @HttpCode(HttpStatus.OK)
  @Throttle(PER_MINUTE(10))
  @UsePipes(new JoiValidationPipe(confirmCodeSchema))
  @ApiJoiBody(confirmCodeSchema)
  async confirmLogin(
    @Body() dto: ConfirmCodeDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { user, tokens } = await this.authService.confirmLogin(
      dto.challengeId,
      dto.code,
    );
    this.tokenService.setTokenCookies(reply, tokens);
    return { user };
  }

  @Post('login/resend')
  @HttpCode(HttpStatus.OK)
  @Throttle(PER_MINUTE(3))
  @UsePipes(new JoiValidationPipe(resendCodeSchema))
  @ApiJoiBody(resendCodeSchema)
  async resendLoginCode(@Body() dto: ResendCodeDto) {
    return this.authService.resendCode('login', dto.challengeId);
  }

  @Post('refresh')
  @HttpCode(HttpStatus.NO_CONTENT)
  async refresh(
    @Req() request: FastifyRequest,
    @Res({ passthrough: true }) reply: FastifyReply,
  ): Promise<void> {
    const tokens = await this.authService.refresh(
      request.cookies[REFRESH_TOKEN_COOKIE],
    );
    this.tokenService.setTokenCookies(reply, tokens);
  }

  @Post('logout')
  @HttpCode(HttpStatus.NO_CONTENT)
  logout(@Res({ passthrough: true }) reply: FastifyReply): void {
    this.tokenService.clearTokenCookies(reply);
  }

  @Get('me')
  @UseGuards(JwtAuthGuard)
  @ApiCookieAuth()
  me(@CurrentUser() actor: AuthenticatedUser) {
    return this.authService.me(actor.userId);
  }
}

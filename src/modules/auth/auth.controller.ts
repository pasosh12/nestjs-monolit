import {
  Body,
  Controller,
  HttpCode,
  HttpStatus,
  Post,
  Req,
  Res,
  UsePipes,
} from '@nestjs/common';
import { ApiTags } from '@nestjs/swagger';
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

@ApiTags('auth')
@Controller('auth')
export class AuthController {
  constructor(
    private readonly authService: AuthService,
    private readonly tokenService: TokenService,
  ) {}

  @Post('register')
  @HttpCode(HttpStatus.CREATED)
  @UsePipes(new JoiValidationPipe(createUserSchema))
  @ApiJoiBody(createUserSchema)
  async register(@Body() createUserDto: CreateUserDto) {
    return this.authService.register(createUserDto);
  }

  @Post('login')
  @HttpCode(HttpStatus.OK)
  @UsePipes(new JoiValidationPipe(loginSchema))
  @ApiJoiBody(loginSchema)
  async login(
    @Body() loginDto: LoginDto,
    @Res({ passthrough: true }) reply: FastifyReply,
  ) {
    const { user, tokens } = await this.authService.signIn(
      loginDto.email,
      loginDto.password,
    );
    this.tokenService.setTokenCookies(reply, tokens);
    return { user };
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
}

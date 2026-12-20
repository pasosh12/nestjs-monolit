import { Module } from '@nestjs/common';
import { JwtModule } from '@nestjs/jwt';
import { PassportModule } from '@nestjs/passport';
import { TypeOrmModule } from '@nestjs/typeorm';
import { UsersModule } from '@/modules/users/users.module';
import { AuthController } from '@/modules/auth/auth.controller';
import { AuthService } from '@/modules/auth/auth.service';
import { TokenService } from '@/modules/auth/token.service';
import { JwtStrategy } from '@/modules/auth/strategies/jwt.strategy';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { AuthChallenge } from '@/modules/auth/challenge/auth-challenge.entity';
import { ChallengeService } from '@/modules/auth/challenge/challenge.service';
import { EmailModule } from '@/modules/email/email.module';

@Module({
  imports: [
    UsersModule,
    EmailModule,
    TypeOrmModule.forFeature([AuthChallenge]),
    PassportModule,
    // Secrets and TTLs differ per token type, so they are passed on each
    // sign/verify call in TokenService instead of being set globally here.
    JwtModule.register({}),
  ],
  controllers: [AuthController],
  providers: [
    AuthService,
    TokenService,
    ChallengeService,
    JwtStrategy,
    JwtAuthGuard,
  ],
  exports: [AuthService, TokenService, ChallengeService, JwtAuthGuard],
})
export class AuthModule {}

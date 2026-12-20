import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AuthChallenge } from '@/modules/auth/challenge/auth-challenge.entity';
import { ChallengeService } from '@/modules/auth/challenge/challenge.service';
import { EmailModule } from '@/modules/email/email.module';

/**
 * Separate from AuthModule so UsersModule can use it: AuthModule already
 * imports UsersModule.
 */
@Module({
  imports: [EmailModule, TypeOrmModule.forFeature([AuthChallenge])],
  providers: [ChallengeService],
  exports: [ChallengeService],
})
export class ChallengeModule {}

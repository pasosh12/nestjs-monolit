import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@/modules/users/user.entity';
import { UserService } from '@/modules/users/user.service';
import { UserProfileService } from '@/modules/users/user-profile.service';
import { UserProfileController } from '@/modules/users/user-profile.controller';
import { RbacModule } from '@/modules/rbac/rbac.module';
import { ChallengeModule } from '@/modules/auth/challenge/challenge.module';

@Module({
  imports: [TypeOrmModule.forFeature([User]), RbacModule, ChallengeModule],
  controllers: [UserProfileController],
  providers: [UserService, UserProfileService],
  exports: [UserService],
})
export class UsersModule {}

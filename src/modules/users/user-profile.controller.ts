import {
  Controller,
  Get,
  Param,
  ParseIntPipe,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';
import { UserProfileService } from '@/modules/users/user-profile.service';

@Controller('users')
@UseGuards(ThrottlerGuard, JwtAuthGuard)
export class UserProfileController {
  constructor(private readonly profileService: UserProfileService) {}

  @Get(':userId')
  @Throttle({ default: { limit: 60, ttl: 60_000 } })
  getProfile(
    @Param('userId', ParseIntPipe) userId: number,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.profileService.getProfile(userId, actor);
  }
}

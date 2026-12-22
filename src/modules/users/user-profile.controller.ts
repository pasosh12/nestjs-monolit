import {
  Body,
  Controller,
  Get,
  Param,
  ParseIntPipe,
  Patch,
  UseGuards,
} from '@nestjs/common';
import { Throttle, ThrottlerGuard } from '@nestjs/throttler';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import * as Joi from 'joi';
import { ApiJoiBody } from '@/common/swagger/api-joi-body.decorator';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { CurrentUser } from '@/modules/auth/decorators/current-user.decorator';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';
import { UserProfileService } from '@/modules/users/user-profile.service';
import {
  EDITABLE_FIELD_SCHEMAS,
  type UpdateUserProfileDto,
} from '@/modules/users/dto/update-user-profile.dto';

@ApiTags('users')
@ApiCookieAuth()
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

  /**
   * Body is validated field by field in the service: unknown and
   * forbidden fields have to be reported, not silently stripped.
   */
  @Patch(':userId')
  @ApiJoiBody(Joi.object(EDITABLE_FIELD_SCHEMAS))
  @Throttle({ default: { limit: 20, ttl: 60_000 } })
  updateProfile(
    @Param('userId', ParseIntPipe) userId: number,
    @Body() body: UpdateUserProfileDto,
    @CurrentUser() actor: AuthenticatedUser,
  ) {
    return this.profileService.updateProfile(userId, body, actor);
  }
}

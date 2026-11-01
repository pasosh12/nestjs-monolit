import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { UserService } from '@/modules/users/user.service';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import {
  toUserProfileResponse,
  UserProfileResponse,
} from '@/modules/users/dto/user-profile-response.dto';
import { RbacService } from '@/modules/rbac/rbac.service';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

@Injectable()
export class UserProfileService {
  private readonly logger = new Logger(UserProfileService.name);

  constructor(
    private readonly userService: UserService,
    private readonly rbacService: RbacService,
  ) {}

  /**
   * Self is decided by the authenticated id only, never by request data.
   * The permission check runs before the lookup, so a user without
   * `users.read` can't probe which ids exist (403 instead of 404).
   */
  async getProfile(
    userId: number,
    actor: AuthenticatedUser,
  ): Promise<UserProfileResponse> {
    const isSelf = actor.userId === userId;

    try {
      if (!isSelf) {
        await this.rbacService.assertPermission(actor, 'users', 'read');
      }

      const user = await this.userService.findById(userId);
      if (!user || user.status === UserStatus.DELETED) {
        throw new NotFoundException('User not found');
      }

      this.logView(actor, userId, 'success');
      return toUserProfileResponse(user, isSelf ? 'self' : 'reader');
    } catch (error) {
      this.logView(actor, userId, (error as Error).name);
      throw error;
    }
  }

  private logView(
    actor: AuthenticatedUser,
    targetId: number,
    result: string,
  ): void {
    this.logger.log(
      `Profile view: actor=${actor.userId} target=${targetId} result=${result}`,
    );
  }
}

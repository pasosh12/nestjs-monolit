import {
  ChallengeService,
  confirmationRequired,
  ConfirmationRequired,
} from '@/modules/auth/challenge/challenge.service';
import { UserService } from '@/modules/users/user.service';
import { RbacService } from '@/modules/rbac/rbac.service';
import {
  BadRequestException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import { User } from '@/modules/users/user.entity';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import { InjectRepository } from '@nestjs/typeorm';
import { UserRoleAssignment } from '@/modules/rbac/user-role.entity';
import { Repository } from 'typeorm';
import { AuthChallenge } from '@/modules/auth/challenge/auth-challenge.entity';
import { Transactional } from 'typeorm-transactional';
import bcrypt from 'bcrypt';
import { randomUUID } from 'node:crypto';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

@Injectable()
export class UserDeletionService {
  private readonly logger = new Logger(UserDeletionService.name);

  constructor(
    private readonly challengeService: ChallengeService,
    private readonly userService: UserService,
    private readonly rbacService: RbacService,
    @InjectRepository(UserRoleAssignment)
    private readonly userRoleRepository: Repository<UserRoleAssignment>,
    @InjectRepository(AuthChallenge)
    private readonly challengeRepository: Repository<AuthChallenge>,
  ) {}

  async deleteUser(
    userId: number,
    actor: AuthenticatedUser,
  ): Promise<ConfirmationRequired | void> {
    if (actor.userId === userId) {
      const user = await this.findActive(userId);
      return confirmationRequired(
        await this.challengeService.create(userId, 'deletion', user.email),
      );
    }
    await this.rbacService.assertPermission(actor, 'users', 'delete');
    await this.anonymize(userId, actor);
  }

  private async findActive(userId: number): Promise<User> {
    const user = await this.userService.findById(userId);
    if (!user || user.status !== UserStatus.ACTIVE) {
      throw new NotFoundException('User not found');
    }
    return user;
  }

  @Transactional()
  private async anonymize(
    userId: number,
    actor: AuthenticatedUser,
  ): Promise<void> {
    const user = await this.userService.findById(userId);
    if (!user) {
      throw new NotFoundException('User not found');
    }
    if (user.status === UserStatus.DELETED) {
      return; // repeated DELETE is a no-op
    }

    user.email = `deleted-${user.id}@deleted.invalid`; // frees the email, stays unique
    user.password = await bcrypt.hash(randomUUID(), 4); // nobody knows this password
    user.photoUrl = null;
    user.emailVerifiedAt = null;
    user.lastLoginAt = null;
    user.status = UserStatus.DELETED; // JwtStrategy and refresh reject it from now on
    user.deletedAt = new Date();
    await this.userService.save(user);

    await this.userRoleRepository.delete({ userId });
    await this.challengeRepository.delete({ userId });

    this.logger.log(`User deleted: actor=${actor.userId} target=${userId}`); // no PII
  }

  async confirmDeletion(
    userId: number,
    challengeId: string,
    code: string,
    actor: AuthenticatedUser,
  ): Promise<void> {
    if (actor.userId !== userId) throw new ForbiddenException();
    const challenge = await this.challengeService.verify(
      challengeId,
      'deletion',
      code,
    );
    if (challenge.userId !== userId)
      throw new BadRequestException('Invalid code');
    await this.anonymize(userId, actor);
  }

  async resendDeletion(
    userId: number,
    challengeId: string,
    actor: AuthenticatedUser,
  ): Promise<ConfirmationRequired> {
    if (actor.userId !== userId) {
      throw new ForbiddenException();
    }
    return confirmationRequired(
      await this.challengeService.resend(challengeId, 'deletion'),
    );
  }
}

import {
  BadRequestException,
  ConflictException,
  ForbiddenException,
  Injectable,
  Logger,
  NotFoundException,
} from '@nestjs/common';
import * as Joi from 'joi';
import { Transactional } from 'typeorm-transactional';
import { isUniqueViolation } from '@/common/database/is-unique-violation';
import { UserService } from '@/modules/users/user.service';
import { User } from '@/modules/users/user.entity';
import { UserStatus } from '@/modules/users/enums/user-status.enum';
import {
  toUserProfileResponse,
  UserProfileResponse,
} from '@/modules/users/dto/user-profile-response.dto';
import {
  ADMIN_EDITABLE_FIELDS,
  EDITABLE_FIELD_SCHEMAS,
  EditableField,
  SELF_EDITABLE_FIELDS,
  UpdateUserProfileDto,
} from '@/modules/users/dto/update-user-profile.dto';
import { RbacService } from '@/modules/rbac/rbac.service';
import {
  ChallengeService,
  confirmationRequired,
  ConfirmationRequired,
} from '@/modules/auth/challenge/challenge.service';
import type { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

@Injectable()
export class UserProfileService {
  private readonly logger = new Logger(UserProfileService.name);

  constructor(
    private readonly userService: UserService,
    private readonly rbacService: RbacService,
    private readonly challengeService: ChallengeService,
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

      const user = await this.findExisting(userId);

      this.logView(actor, userId, 'success');
      return toUserProfileResponse(user, isSelf ? 'self' : 'reader');
    } catch (error) {
      this.logView(actor, userId, (error as Error).name);
      throw error;
    }
  }

  /**
   * Self may edit only SELF_EDITABLE_FIELDS of their own profile, even
   * when they have `users.update`. Editing anyone else requires
   * `users.update` and allows ADMIN_EDITABLE_FIELDS.
   */
  @Transactional()
  async updateProfile(
    userId: number,
    body: unknown,
    actor: AuthenticatedUser,
  ): Promise<UserProfileResponse> {
    const isSelf = actor.userId === userId;
    let fieldNames: string[] = [];

    try {
      fieldNames = this.getFieldNames(body);
      if (!isSelf) {
        await this.rbacService.assertPermission(actor, 'users', 'update');
      }

      const dto = this.validateFields(
        body as Record<string, unknown>,
        fieldNames,
        isSelf ? SELF_EDITABLE_FIELDS : ADMIN_EDITABLE_FIELDS,
      );
      const user = await this.findExisting(userId);
      const saved = await this.applyChanges(user, dto);

      this.logUpdate(actor, userId, fieldNames, 'success');
      return toUserProfileResponse(saved, isSelf ? 'self' : 'reader');
    } catch (error) {
      this.logUpdate(actor, userId, fieldNames, (error as Error).name);
      throw error;
    }
  }

  /**
   * Only the user may change their own email, and only after confirming a
   * code sent to the new address. Admins use PATCH instead.
   */
  async requestEmailChange(
    userId: number,
    newEmail: string,
    actor: AuthenticatedUser,
  ): Promise<ConfirmationRequired> {
    this.assertSelf(userId, actor);
    const user = await this.findExisting(userId);
    if (newEmail === user.email) {
      throw new BadRequestException('New email is the same as the current one');
    }
    if (await this.userService.findByEmail(newEmail)) {
      throw new ConflictException('Email is already in use');
    }

    const ticket = await this.challengeService.create(
      userId,
      'email-change',
      newEmail,
    );
    this.logger.log(`Email change requested: user=${userId}`);
    return confirmationRequired(ticket);
  }

  async confirmEmailChange(
    userId: number,
    challengeId: string,
    code: string,
    actor: AuthenticatedUser,
  ): Promise<UserProfileResponse> {
    this.assertSelf(userId, actor);
    const challenge = await this.challengeService.verify(
      challengeId,
      'email-change',
      code,
    );
    if (challenge.userId !== userId) {
      throw new BadRequestException('Invalid code');
    }

    const user = await this.findExisting(userId);
    user.email = challenge.email;
    user.emailVerifiedAt = new Date();
    const saved = await this.saveUniqueEmail(user);

    this.logger.log(`Email changed: user=${userId}`);
    return toUserProfileResponse(saved, 'self');
  }

  async resendEmailChange(
    userId: number,
    challengeId: string,
    actor: AuthenticatedUser,
  ): Promise<ConfirmationRequired> {
    this.assertSelf(userId, actor);
    const ticket = await this.challengeService.resend(
      challengeId,
      'email-change',
    );
    return confirmationRequired(ticket);
  }

  private assertSelf(userId: number, actor: AuthenticatedUser): void {
    if (actor.userId !== userId) {
      throw new ForbiddenException();
    }
  }

  private getFieldNames(body: unknown): string[] {
    if (typeof body !== 'object' || body === null || Array.isArray(body)) {
      throw new BadRequestException('Body must be an object');
    }
    const fieldNames = Object.keys(body);
    if (!fieldNames.length) {
      throw new BadRequestException('No fields to update');
    }
    return fieldNames;
  }

  /**
   * Unknown fields -> 400, known but not allowed for this actor -> 403,
   * then each allowed field is validated by its own schema.
   */
  private validateFields(
    body: Record<string, unknown>,
    fieldNames: string[],
    allowed: readonly EditableField[],
  ): UpdateUserProfileDto {
    const unknown = fieldNames.filter((f) => !(f in EDITABLE_FIELD_SCHEMAS));
    if (unknown.length) {
      throw new BadRequestException(`Unknown fields: ${unknown.join(', ')}`);
    }

    const forbidden = fieldNames.filter(
      (f) => !allowed.includes(f as EditableField),
    );
    if (forbidden.length) {
      throw new ForbiddenException(
        `Fields cannot be changed: ${forbidden.join(', ')}`,
      );
    }

    const dto: Record<string, unknown> = {};
    const errors: string[] = [];
    for (const field of fieldNames as EditableField[]) {
      try {
        dto[field] = Joi.attempt(
          body[field],
          EDITABLE_FIELD_SCHEMAS[field].label(field),
        );
      } catch (error) {
        errors.push((error as Error).message);
      }
    }
    if (errors.length) {
      throw new BadRequestException(errors);
    }
    return dto as UpdateUserProfileDto;
  }

  private async applyChanges(
    user: User,
    dto: UpdateUserProfileDto,
  ): Promise<User> {
    if (dto.photoUrl !== undefined) {
      user.photoUrl = dto.photoUrl;
    }

    if (dto.email !== undefined && dto.email !== user.email) {
      const owner = await this.userService.findByEmail(dto.email);
      if (owner && owner.id !== user.id) {
        throw new ConflictException('Email is already in use');
      }
      user.email = dto.email;
      // Nobody has confirmed the new address yet.
      user.emailVerifiedAt = null;
    }

    return this.saveUniqueEmail(user);
  }

  /** The unique index wins a race between two users taking one email. */
  private async saveUniqueEmail(user: User): Promise<User> {
    try {
      return await this.userService.save(user);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException('Email is already in use');
      }
      throw error;
    }
  }

  private async findExisting(userId: number): Promise<User> {
    const user = await this.userService.findById(userId);
    if (
      !user ||
      user.status === UserStatus.DELETED ||
      user.status === UserStatus.PENDING
    ) {
      throw new NotFoundException('User not found');
    }
    return user;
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

  /**
   * Field names only: values may be PII.
   */
  private logUpdate(
    actor: AuthenticatedUser,
    targetId: number,
    fieldNames: string[],
    result: string,
  ): void {
    this.logger.log(
      `Profile update: actor=${actor.userId} target=${targetId} fields=${fieldNames.join(',')} result=${result}`,
    );
  }
}

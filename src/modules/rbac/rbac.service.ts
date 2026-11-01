import { ForbiddenException, Injectable } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { RbacCacheService } from '@/modules/rbac/rbac-cache.service';
import { UserRoleAssignment } from '@/modules/rbac/user-role.entity';
import { AuthenticatedUser } from '@/modules/auth/types/jwt-payload.type';

/**
 * Answers "does this user have <permission>.<action>".
 */
@Injectable()
export class RbacService {
  constructor(
    private readonly cache: RbacCacheService,
    @InjectRepository(UserRoleAssignment)
    private readonly userRoleRepository: Repository<UserRoleAssignment>,
  ) {}

  async hasPermission(
    actor: AuthenticatedUser,
    permission: string,
    action: string,
  ): Promise<boolean> {
    const { grantsByRole } = this.cache.getSnapshot();
    const roleIds = await this.getRoleIds(actor);

    return roleIds.some(
      (roleId) =>
        grantsByRole.get(roleId)?.get(permission)?.has(action) ?? false,
    );
  }

  async assertPermission(
    actor: AuthenticatedUser,
    permission: string,
    action: string,
  ): Promise<void> {
    if (!(await this.hasPermission(actor, permission, action))) {
      throw new ForbiddenException();
    }
  }

  /**
   * The role from `User.role` counts as an RBAC role with the same name,
   * plus any roles assigned explicitly. Assignments are read on every
   * check, so changing them takes effect immediately.
   */
  private async getRoleIds(actor: AuthenticatedUser): Promise<string[]> {
    const { roleIdByName } = this.cache.getSnapshot();
    const assignments = await this.userRoleRepository.find({
      where: { userId: actor.userId },
    });

    const roleIds = new Set(assignments.map((a) => a.roleId));
    const implicitRoleId = roleIdByName.get(actor.role);
    if (implicitRoleId) {
      roleIds.add(implicitRoleId);
    }
    return [...roleIds];
  }
}

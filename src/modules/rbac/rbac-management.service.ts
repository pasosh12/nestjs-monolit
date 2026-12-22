import {
  BadRequestException,
  ConflictException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { In, Repository } from 'typeorm';
import { Transactional } from 'typeorm-transactional';
import { isUniqueViolation } from '@/common/database/is-unique-violation';
import { User } from '@/modules/users/user.entity';
import { UserRole } from '@/modules/users/enums/user-role.enum';
import { Role } from '@/modules/rbac/role.entity';
import { Permission } from '@/modules/rbac/permission.entity';
import { RoleGrant } from '@/modules/rbac/role-grant.entity';
import { UserRoleAssignment } from '@/modules/rbac/user-role.entity';
import { RbacCacheService } from '@/modules/rbac/rbac-cache.service';
import {
  CreateGrantDto,
  PermissionDto,
  RoleDto,
  UpdateGrantDto,
} from '@/modules/rbac/dto/rbac.dto';

/**
 * Roles backing `User.role` are looked up by name, so they can't be
 * renamed or deleted.
 */
const SYSTEM_ROLE_NAMES: ReadonlySet<string> = new Set(Object.values(UserRole));

/**
 * CRUD for roles, permissions, grants and user role assignments.
 * Every change reloads the RBAC snapshot, so it applies without restart.
 */
@Injectable()
export class RbacManagementService {
  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepository: Repository<Permission>,
    @InjectRepository(RoleGrant)
    private readonly grantRepository: Repository<RoleGrant>,
    @InjectRepository(UserRoleAssignment)
    private readonly userRoleRepository: Repository<UserRoleAssignment>,
    @InjectRepository(User)
    private readonly userRepository: Repository<User>,
    private readonly cache: RbacCacheService,
  ) {}

  /*
   * Roles
   */

  async listRoles(): Promise<Role[]> {
    return this.roleRepository.find({ order: { name: 'ASC' } });
  }

  async createRole(dto: RoleDto): Promise<Role> {
    const role = await this.saveUnique(
      this.roleRepository,
      this.roleRepository.create({
        name: dto.name,
        description: dto.description || null,
      }),
      'Role name already exists',
    );
    await this.cache.invalidate();
    return role;
  }

  async updateRole(id: string, dto: RoleDto): Promise<Role> {
    const role = await this.getRole(id);
    if (SYSTEM_ROLE_NAMES.has(role.name) && dto.name !== role.name) {
      throw new BadRequestException('System role cannot be renamed');
    }

    role.name = dto.name;
    role.description = dto.description || null;
    const saved = await this.saveUnique(
      this.roleRepository,
      role,
      'Role name already exists',
    );
    await this.cache.invalidate();
    return saved;
  }

  async deleteRole(id: string): Promise<void> {
    const role = await this.getRole(id);
    if (SYSTEM_ROLE_NAMES.has(role.name)) {
      throw new BadRequestException('System role cannot be deleted');
    }
    if (await this.grantRepository.exists({ where: { roleId: id } })) {
      throw new ConflictException('Role has grants');
    }
    if (await this.userRoleRepository.exists({ where: { roleId: id } })) {
      throw new ConflictException('Role is assigned to users');
    }

    await this.roleRepository.delete(id);
    await this.cache.invalidate();
  }

  /*
   * Permissions
   */

  async listPermissions(): Promise<Permission[]> {
    return this.permissionRepository.find({ order: { name: 'ASC' } });
  }

  async createPermission(dto: PermissionDto): Promise<Permission> {
    const permission = await this.saveUnique(
      this.permissionRepository,
      this.permissionRepository.create(dto),
      'Permission name already exists',
    );
    await this.cache.invalidate();
    return permission;
  }

  async updatePermission(id: string, dto: PermissionDto): Promise<Permission> {
    const permission = await this.getPermission(id);

    const removed = permission.actions.filter(
      (action) => !dto.actions.includes(action),
    );
    if (removed.length) {
      const grants = await this.grantRepository.find({
        where: { permissionId: id },
      });
      const used = removed.filter((action) =>
        grants.some((grant) => grant.actions.includes(action)),
      );
      if (used.length) {
        throw new ConflictException(
          `Actions are used by grants: ${used.join(', ')}`,
        );
      }
    }

    permission.name = dto.name;
    permission.actions = dto.actions;
    const saved = await this.saveUnique(
      this.permissionRepository,
      permission,
      'Permission name already exists',
    );
    await this.cache.invalidate();
    return saved;
  }

  async deletePermission(id: string): Promise<void> {
    await this.getPermission(id);
    if (await this.grantRepository.exists({ where: { permissionId: id } })) {
      throw new ConflictException('Permission has grants');
    }

    await this.permissionRepository.delete(id);
    await this.cache.invalidate();
  }

  /*
   * Grants
   */

  async listGrants(): Promise<RoleGrant[]> {
    return this.grantRepository.find({ order: { createdAt: 'ASC' } });
  }

  async createGrant(dto: CreateGrantDto): Promise<RoleGrant> {
    await this.getRole(dto.roleId);
    const permission = await this.getPermission(dto.permissionId);
    this.assertActionsExist(permission, dto.actions);

    const grant = await this.saveUnique(
      this.grantRepository,
      this.grantRepository.create(dto),
      'Grant for this role and permission already exists',
    );
    await this.cache.invalidate();
    return grant;
  }

  async updateGrant(id: string, dto: UpdateGrantDto): Promise<RoleGrant> {
    const grant = await this.getGrant(id);
    const permission = await this.getPermission(grant.permissionId);
    this.assertActionsExist(permission, dto.actions);

    grant.actions = dto.actions;
    const saved = await this.grantRepository.save(grant);
    await this.cache.invalidate();
    return saved;
  }

  async deleteGrant(id: string): Promise<void> {
    await this.getGrant(id);
    await this.grantRepository.delete(id);
    await this.cache.invalidate();
  }

  /*
   * User role assignments
   * Not cached: RbacService reads them on every check.
   */

  async getUserRoles(userId: number): Promise<Role[]> {
    await this.assertUserExists(userId);
    const assignments = await this.userRoleRepository.find({
      where: { userId },
      relations: { role: true },
    });
    return assignments.map((a) => a.role!);
  }

  @Transactional()
  async setUserRoles(userId: number, roleIds: string[]): Promise<Role[]> {
    await this.assertUserExists(userId);
    const roles = roleIds.length
      ? await this.roleRepository.findBy({ id: In(roleIds) })
      : [];
    if (roles.length !== roleIds.length) {
      throw new NotFoundException('Role not found');
    }

    await this.userRoleRepository.delete({ userId });
    if (roleIds.length) {
      await this.userRoleRepository.insert(
        roleIds.map((roleId) => ({ userId, roleId })),
      );
    }
    return roles;
  }

  private async getRole(id: string): Promise<Role> {
    const role = await this.roleRepository.findOneBy({ id });
    if (!role) {
      throw new NotFoundException('Role not found');
    }
    return role;
  }

  private async getPermission(id: string): Promise<Permission> {
    const permission = await this.permissionRepository.findOneBy({ id });
    if (!permission) {
      throw new NotFoundException('Permission not found');
    }
    return permission;
  }

  private async getGrant(id: string): Promise<RoleGrant> {
    const grant = await this.grantRepository.findOneBy({ id });
    if (!grant) {
      throw new NotFoundException('Grant not found');
    }
    return grant;
  }

  private async assertUserExists(userId: number): Promise<void> {
    if (!(await this.userRepository.exists({ where: { id: userId } }))) {
      throw new NotFoundException('User not found');
    }
  }

  private assertActionsExist(permission: Permission, actions: string[]): void {
    const unknown = actions.filter((a) => !permission.actions.includes(a));
    if (unknown.length) {
      throw new BadRequestException(
        `Unknown actions for permission "${permission.name}": ${unknown.join(', ')}`,
      );
    }
  }

  private async saveUnique<T extends object>(
    repository: Repository<T>,
    entity: T,
    conflictMessage: string,
  ): Promise<T> {
    try {
      return await repository.save(entity);
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(conflictMessage);
      }
      throw error;
    }
  }
}

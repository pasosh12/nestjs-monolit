import { Injectable, Logger, OnModuleInit } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Role } from '@/modules/rbac/role.entity';
import { Permission } from '@/modules/rbac/permission.entity';
import { RoleGrant } from '@/modules/rbac/role-grant.entity';

export interface RbacSnapshot {
  roleIdByName: ReadonlyMap<string, string>;
  /**
   * roleId -> permission name -> granted actions.
   * Empty grant actions are already expanded to all permission actions.
   */
  grantsByRole: ReadonlyMap<string, ReadonlyMap<string, ReadonlySet<string>>>;
}

/**
 * In-memory copy of roles, permissions and grants, so permission checks
 * don't hit the database. Reloaded after every RBAC change.
 *
 * The snapshot is per process: with several app instances, changes made
 * through one instance reach the others only after their next reload.
 */
@Injectable()
export class RbacCacheService implements OnModuleInit {
  private readonly logger = new Logger(RbacCacheService.name);

  private snapshot: RbacSnapshot = {
    roleIdByName: new Map(),
    grantsByRole: new Map(),
  };

  constructor(
    @InjectRepository(Role)
    private readonly roleRepository: Repository<Role>,
    @InjectRepository(Permission)
    private readonly permissionRepository: Repository<Permission>,
    @InjectRepository(RoleGrant)
    private readonly grantRepository: Repository<RoleGrant>,
  ) {}

  async onModuleInit(): Promise<void> {
    await this.load();
  }

  async load(): Promise<void> {
    const [roles, permissions, grants] = await Promise.all([
      this.roleRepository.find(),
      this.permissionRepository.find(),
      this.grantRepository.find(),
    ]);

    const permissionById = new Map(permissions.map((p) => [p.id, p]));
    const grantsByRole = new Map<string, Map<string, Set<string>>>();

    for (const grant of grants) {
      const permission = permissionById.get(grant.permissionId);
      if (!permission) {
        continue;
      }
      const actions = grant.actions.length ? grant.actions : permission.actions;

      const byPermission =
        grantsByRole.get(grant.roleId) ?? new Map<string, Set<string>>();
      byPermission.set(permission.name, new Set(actions));
      grantsByRole.set(grant.roleId, byPermission);
    }

    // Swap in one assignment so readers never see a half-built snapshot.
    this.snapshot = {
      roleIdByName: new Map(roles.map((r) => [r.name, r.id])),
      grantsByRole,
    };
    this.logger.log(
      `RBAC loaded: ${roles.length} roles, ${permissions.length} permissions, ${grants.length} grants`,
    );
  }

  async invalidate(): Promise<void> {
    await this.load();
  }

  getSnapshot(): RbacSnapshot {
    return this.snapshot;
  }
}

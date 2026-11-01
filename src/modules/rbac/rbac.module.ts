import { Module } from '@nestjs/common';
import { TypeOrmModule } from '@nestjs/typeorm';
import { User } from '@/modules/users/user.entity';
import { Role } from '@/modules/rbac/role.entity';
import { Permission } from '@/modules/rbac/permission.entity';
import { RoleGrant } from '@/modules/rbac/role-grant.entity';
import { UserRoleAssignment } from '@/modules/rbac/user-role.entity';
import { RbacCacheService } from '@/modules/rbac/rbac-cache.service';
import { RbacService } from '@/modules/rbac/rbac.service';
import { RbacManagementService } from '@/modules/rbac/rbac-management.service';
import { RbacController } from '@/modules/rbac/rbac.controller';
import { PermissionGuard } from '@/modules/rbac/permission.guard';
import { AdminGuard } from '@/modules/rbac/admin.guard';

@Module({
  imports: [
    // User repository is used directly (not UsersModule) so UsersModule
    // can import RbacModule without a circular dependency.
    TypeOrmModule.forFeature([
      User,
      Role,
      Permission,
      RoleGrant,
      UserRoleAssignment,
    ]),
  ],
  controllers: [RbacController],
  providers: [
    RbacCacheService,
    RbacService,
    RbacManagementService,
    PermissionGuard,
    AdminGuard,
  ],
  exports: [RbacService, PermissionGuard, AdminGuard],
})
export class RbacModule {}

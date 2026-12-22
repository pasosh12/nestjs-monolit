import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  ParseIntPipe,
  ParseUUIDPipe,
  Post,
  Put,
  UseGuards,
} from '@nestjs/common';
import { ApiCookieAuth, ApiTags } from '@nestjs/swagger';
import { JoiValidationPipe } from '@/common/pipes/joi-validation.pipe';
import { ApiJoiBody } from '@/common/swagger/api-joi-body.decorator';
import { JwtAuthGuard } from '@/modules/auth/guards/jwt-auth.guard';
import { AdminGuard } from '@/modules/rbac/admin.guard';
import { RbacManagementService } from '@/modules/rbac/rbac-management.service';
import {
  type CreateGrantDto,
  createGrantSchema,
  type PermissionDto,
  permissionSchema,
  type RoleDto,
  roleSchema,
  type SetUserRolesDto,
  setUserRolesSchema,
  type UpdateGrantDto,
  updateGrantSchema,
} from '@/modules/rbac/dto/rbac.dto';

@ApiTags('admin/rbac')
@ApiCookieAuth()
@Controller('admin/rbac')
@UseGuards(JwtAuthGuard, AdminGuard)
export class RbacController {
  constructor(private readonly rbac: RbacManagementService) {}

  @Get('roles')
  listRoles() {
    return this.rbac.listRoles();
  }

  @Post('roles')
  @ApiJoiBody(roleSchema)
  createRole(@Body(new JoiValidationPipe(roleSchema)) dto: RoleDto) {
    return this.rbac.createRole(dto);
  }

  @Put('roles/:roleId')
  @ApiJoiBody(roleSchema)
  updateRole(
    @Param('roleId', ParseUUIDPipe) roleId: string,
    @Body(new JoiValidationPipe(roleSchema)) dto: RoleDto,
  ) {
    return this.rbac.updateRole(roleId, dto);
  }

  @Delete('roles/:roleId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteRole(@Param('roleId', ParseUUIDPipe) roleId: string) {
    return this.rbac.deleteRole(roleId);
  }

  @Get('permissions')
  listPermissions() {
    return this.rbac.listPermissions();
  }

  @Post('permissions')
  @ApiJoiBody(permissionSchema)
  createPermission(
    @Body(new JoiValidationPipe(permissionSchema)) dto: PermissionDto,
  ) {
    return this.rbac.createPermission(dto);
  }

  @Put('permissions/:permissionId')
  @ApiJoiBody(permissionSchema)
  updatePermission(
    @Param('permissionId', ParseUUIDPipe) permissionId: string,
    @Body(new JoiValidationPipe(permissionSchema)) dto: PermissionDto,
  ) {
    return this.rbac.updatePermission(permissionId, dto);
  }

  @Delete('permissions/:permissionId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deletePermission(@Param('permissionId', ParseUUIDPipe) permissionId: string) {
    return this.rbac.deletePermission(permissionId);
  }

  @Get('grants')
  listGrants() {
    return this.rbac.listGrants();
  }

  @Post('grants')
  @ApiJoiBody(createGrantSchema)
  createGrant(
    @Body(new JoiValidationPipe(createGrantSchema)) dto: CreateGrantDto,
  ) {
    return this.rbac.createGrant(dto);
  }

  @Put('grants/:grantId')
  @ApiJoiBody(updateGrantSchema)
  updateGrant(
    @Param('grantId', ParseUUIDPipe) grantId: string,
    @Body(new JoiValidationPipe(updateGrantSchema)) dto: UpdateGrantDto,
  ) {
    return this.rbac.updateGrant(grantId, dto);
  }

  @Delete('grants/:grantId')
  @HttpCode(HttpStatus.NO_CONTENT)
  deleteGrant(@Param('grantId', ParseUUIDPipe) grantId: string) {
    return this.rbac.deleteGrant(grantId);
  }

  @Get('users/:userId/roles')
  getUserRoles(@Param('userId', ParseIntPipe) userId: number) {
    return this.rbac.getUserRoles(userId);
  }

  @Put('users/:userId/roles')
  @ApiJoiBody(setUserRolesSchema)
  setUserRoles(
    @Param('userId', ParseIntPipe) userId: number,
    @Body(new JoiValidationPipe(setUserRolesSchema)) dto: SetUserRolesDto,
  ) {
    return this.rbac.setUserRoles(userId, dto.roleIds);
  }
}

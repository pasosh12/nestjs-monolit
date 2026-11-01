import * as Joi from 'joi';

/**
 * Plain interfaces on purpose: the global class-validator ValidationPipe
 * (whitelist: true) would strip every field of an undecorated class.
 * Validation is done by the Joi schemas below.
 */
export interface RoleDto {
  name: string;
  description?: string | null;
}

export interface PermissionDto {
  name: string;
  actions: string[];
}

export interface CreateGrantDto {
  roleId: string;
  permissionId: string;
  actions: string[];
}

export interface UpdateGrantDto {
  actions: string[];
}

export interface SetUserRolesDto {
  roleIds: string[];
}

const identifier = Joi.string()
  .trim()
  .max(64)
  .pattern(/^[a-z][a-z0-9_.-]*$/)
  .messages({
    'string.pattern.base':
      '{#label} must start with a letter and contain only a-z, 0-9, _ . -',
  });

const actions = Joi.array().items(identifier).unique();

export const roleSchema = Joi.object<RoleDto>({
  name: identifier.required(),
  description: Joi.string().trim().max(255).allow(null, '').optional(),
});

export const permissionSchema = Joi.object<PermissionDto>({
  name: identifier.required(),
  actions: actions.min(1).required(),
});

export const createGrantSchema = Joi.object<CreateGrantDto>({
  roleId: Joi.string().uuid().required(),
  permissionId: Joi.string().uuid().required(),
  // Empty means every action of the permission.
  actions: actions.default([]),
});

export const updateGrantSchema = Joi.object<UpdateGrantDto>({
  actions: actions.required(),
});

export const setUserRolesSchema = Joi.object<SetUserRolesDto>({
  roleIds: Joi.array().items(Joi.string().uuid()).unique().required(),
});

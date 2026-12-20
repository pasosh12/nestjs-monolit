import * as Joi from 'joi';

/**
 * Plain interface on purpose: see create-user.dto.ts.
 */
export interface EmailChangeDto {
  newEmail: string;
}

export const emailChangeSchema = Joi.object<EmailChangeDto>({
  newEmail: Joi.string().trim().lowercase().email().max(254).required(),
});

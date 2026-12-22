import * as Joi from 'joi';

/**
 * Plain interface on purpose: the global class-validator ValidationPipe
 * (whitelist: true) would strip every field of an undecorated class.
 * Validation is done per field in UserProfileService.
 */
export interface UpdateUserProfileDto {
  photoUrl?: string | null;
  email?: string;
}

export type EditableField = keyof UpdateUserProfileDto;

/**
 * Every field that can be edited by anyone, with its own validation.
 * A field missing here is unknown and rejected with 400.
 */
export const EDITABLE_FIELD_SCHEMAS: Record<
  EditableField,
  Joi.Schema<unknown>
> = {
  photoUrl: Joi.string()
    .uri({ scheme: ['http', 'https'] })
    .max(2048)
    .allow(null),
  email: Joi.string().trim().lowercase().email().max(254),
};

/**
 * Who may edit which field. A known field outside the actor's list is
 * forbidden (403). Self can't change email here: that needs confirmation.
 */
export const SELF_EDITABLE_FIELDS: readonly EditableField[] = ['photoUrl'];
export const ADMIN_EDITABLE_FIELDS: readonly EditableField[] = [
  'photoUrl',
  'email',
];

import * as Joi from 'joi';

/**
 * Plain interfaces on purpose: see create-user.dto.ts.
 */
export interface ConfirmCodeDto {
  challengeId: string;
  code: string;
}

export interface ResendCodeDto {
  challengeId: string;
}

const challengeId = Joi.string().uuid().required();

export const confirmCodeSchema = Joi.object<ConfirmCodeDto>({
  challengeId,
  code: Joi.string()
    .pattern(/^\d{6}$/)
    .required()
    .messages({ 'string.pattern.base': 'Code must be 6 digits' }),
});

export const resendCodeSchema = Joi.object<ResendCodeDto>({ challengeId });

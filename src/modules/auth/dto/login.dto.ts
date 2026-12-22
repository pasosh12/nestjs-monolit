import * as Joi from 'joi';

/**
 * Plain interface on purpose: the global class-validator ValidationPipe
 * (whitelist: true) would strip every field of an undecorated class.
 * Validation is done by the Joi schema below.
 */
export interface LoginDto {
  email: string;
  password: string;
}

export const loginSchema = Joi.object<LoginDto>({
  email: Joi.string().trim().lowercase().email().required().messages({
    'string.email': 'Incorrect email address',
    'any.required': 'Email is required',
  }),
  password: Joi.string().required().messages({
    'any.required': 'Password is required',
  }),
});

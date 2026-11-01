import * as Joi from 'joi';

/**
 * Plain interface on purpose: the global class-validator ValidationPipe
 * (whitelist: true) would strip every field of an undecorated class.
 * Validation is done by the Joi schema below.
 */
export interface CreateUserDto {
  email: string;
  password: string;
  confirmPassword: string;
}

export const createUserSchema = Joi.object<CreateUserDto>({
  email: Joi.string().trim().lowercase().email().required().messages({
    'string.email': 'Incorrect email address',
    'any.required': 'Email is required',
  }),
  password: Joi.string()
    .min(8)
    .required()
    .pattern(new RegExp('^(?=.*[a-zA-Z])(?=.*\\d)(?=.*[!@#$%^&*])'))
    .messages({
      'string.base': 'Password must be a text string',
      'string.empty': `Password can't be empty`,
      'string.min': 'Password must be at least 8 characters',
      'string.pattern.base':
        'Password must contain at least one letter, one number, and one special character',
      'any.required': 'Password is required',
    }),
  confirmPassword: Joi.any().valid(Joi.ref('password')).required().messages({
    'any.only': 'Confirm password must match the password field',
    'any.required': 'Confirm password is a required field',
  }),
});

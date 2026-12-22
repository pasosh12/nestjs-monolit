import { applyDecorators } from '@nestjs/common';
import { ApiBody } from '@nestjs/swagger';
import type { Schema } from 'joi';
import j2s from 'joi-to-swagger';

/**
 * Documents a request body from the same Joi schema that validates it,
 * so Swagger never drifts from the real validation rules.
 */
export const ApiJoiBody = (schema: Schema) =>
  applyDecorators(ApiBody({ schema: j2s(schema).swagger }));

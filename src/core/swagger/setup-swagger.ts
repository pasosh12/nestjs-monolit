import type { INestApplication } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { ACCESS_TOKEN_COOKIE } from '@/modules/auth/token.service';

export const SWAGGER_PATH = 'docs';

/**
 * Serves Swagger UI at /docs. Auth is cookie-based: call POST /auth/login
 * from the UI and the browser sends the HttpOnly cookies on later requests.
 */
export function setupSwagger(app: INestApplication): void {
  const config = new DocumentBuilder()
    .setTitle('NestJS Monolith API')
    .setVersion('0.0.1')
    .addCookieAuth(ACCESS_TOKEN_COOKIE)
    .build();

  const document = SwaggerModule.createDocument(app, config);

  SwaggerModule.setup(SWAGGER_PATH, app, document, {
    swaggerOptions: { withCredentials: true, persistAuthorization: true },
  });
}

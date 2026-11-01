import { MigrationInterface, QueryRunner } from 'typeorm';

export class CreateRbac1793491300000 implements MigrationInterface {
  name = 'CreateRbac1793491300000';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      CREATE TABLE "roles" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" character varying NOT NULL,
        "description" character varying,
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_roles_name" UNIQUE ("name"),
        CONSTRAINT "PK_roles_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "permissions" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "name" character varying NOT NULL,
        "actions" text array NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_permissions_name" UNIQUE ("name"),
        CONSTRAINT "PK_permissions_id" PRIMARY KEY ("id")
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "role_grants" (
        "id" uuid NOT NULL DEFAULT gen_random_uuid(),
        "role_id" uuid NOT NULL,
        "permission_id" uuid NOT NULL,
        "actions" text array NOT NULL DEFAULT '{}',
        "created_at" TIMESTAMP WITH TIME ZONE NOT NULL DEFAULT now(),
        CONSTRAINT "UQ_role_grants_role_permission" UNIQUE ("role_id", "permission_id"),
        CONSTRAINT "PK_role_grants_id" PRIMARY KEY ("id"),
        CONSTRAINT "FK_role_grants_role" FOREIGN KEY ("role_id")
          REFERENCES "roles"("id") ON DELETE RESTRICT,
        CONSTRAINT "FK_role_grants_permission" FOREIGN KEY ("permission_id")
          REFERENCES "permissions"("id") ON DELETE RESTRICT
      )
    `);
    await queryRunner.query(`
      CREATE TABLE "user_roles" (
        "user_id" integer NOT NULL,
        "role_id" uuid NOT NULL,
        CONSTRAINT "PK_user_roles" PRIMARY KEY ("user_id", "role_id"),
        CONSTRAINT "FK_user_roles_user" FOREIGN KEY ("user_id")
          REFERENCES "users"("id") ON DELETE CASCADE,
        CONSTRAINT "FK_user_roles_role" FOREIGN KEY ("role_id")
          REFERENCES "roles"("id") ON DELETE RESTRICT
      )
    `);

    /**
     * Seed: roles backing User.role, permissions referenced in code,
     * and default grants. Empty grant actions = all actions.
     */
    await queryRunner.query(`
      INSERT INTO "roles" ("name", "description") VALUES
        ('admin', 'Full access'),
        ('support', 'Read access to users'),
        ('user', 'Regular user')
    `);
    await queryRunner.query(`
      INSERT INTO "permissions" ("name", "actions") VALUES
        ('users', '{read,update,delete,list}'),
        ('transformations', '{history}')
    `);
    await queryRunner.query(`
      INSERT INTO "role_grants" ("role_id", "permission_id", "actions")
      SELECT r.id, p.id, g.actions::text[]
      FROM (VALUES
        ('admin', 'users', '{}'),
        ('admin', 'transformations', '{}'),
        ('support', 'users', '{read,list}')
      ) AS g(role, permission, actions)
      JOIN "roles" r ON r.name = g.role
      JOIN "permissions" p ON p.name = g.permission
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`DROP TABLE "user_roles"`);
    await queryRunner.query(`DROP TABLE "role_grants"`);
    await queryRunner.query(`DROP TABLE "permissions"`);
    await queryRunner.query(`DROP TABLE "roles"`);
  }
}

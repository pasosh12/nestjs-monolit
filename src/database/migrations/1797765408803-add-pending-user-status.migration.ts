import { MigrationInterface, QueryRunner } from 'typeorm';

export class AddPendingUserStatus1797765408803 implements MigrationInterface {
  name = 'AddPendingUserStatus1797765408803';

  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `ALTER TYPE "public"."users_status_enum" ADD VALUE IF NOT EXISTS 'pending' BEFORE 'active'`,
    );
  }

  /**
   * Postgres can't drop an enum value, so the type is rebuilt.
   * Unconfirmed users become blocked instead of being deleted.
   */
  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(
      `UPDATE "users" SET "status" = 'blocked' WHERE "status" = 'pending'`,
    );
    await queryRunner.query(
      `ALTER TYPE "public"."users_status_enum" RENAME TO "users_status_enum_old"`,
    );
    await queryRunner.query(
      `CREATE TYPE "public"."users_status_enum" AS ENUM('active', 'blocked', 'deleting', 'deleted')`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "status" DROP DEFAULT`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "status" TYPE "public"."users_status_enum" USING "status"::text::"public"."users_status_enum"`,
    );
    await queryRunner.query(
      `ALTER TABLE "users" ALTER COLUMN "status" SET DEFAULT 'active'`,
    );
    await queryRunner.query(`DROP TYPE "public"."users_status_enum_old"`);
  }
}

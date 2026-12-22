import { MigrationInterface, QueryRunner } from 'typeorm';

export class UsersCreatedAtTimestamptz1796740426413 implements MigrationInterface {
  public async up(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ALTER COLUMN "created_at" TYPE TIMESTAMP WITH TIME ZONE
        USING "created_at" AT TIME ZONE 'UTC'
    `);
  }

  public async down(queryRunner: QueryRunner): Promise<void> {
    await queryRunner.query(`
      ALTER TABLE "users"
        ALTER COLUMN "created_at" TYPE TIMESTAMP
        USING "created_at" AT TIME ZONE 'UTC'
    `);
  }
}

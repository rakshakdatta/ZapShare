import type { MigrationInterface, QueryRunner } from 'typeorm';
import { InitialMetadata1760000000000 } from './1760000000000-initial-metadata';

// `users` and `transfers` belonged to the first design. Accounts and
// file_transfer_history replaced them.
export class DropLegacyTables1795990000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    const options = runner.connection.options;
    const prefix =
      options.type === 'postgres' && options.schema ? `${options.schema}.` : '';
    await runner.dropTable(`${prefix}transfers`);
    await runner.dropTable(`${prefix}users`);
  }

  // Recreates the empty tables. The rows cannot be brought back.
  async down(runner: QueryRunner): Promise<void> {
    await new InitialMetadata1760000000000().up(runner);
  }
}

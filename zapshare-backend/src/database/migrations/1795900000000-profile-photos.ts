import { Table } from 'typeorm';
import type { MigrationInterface, QueryRunner } from 'typeorm';

export class ProfilePhotos1795900000000 implements MigrationInterface {
  async up(runner: QueryRunner): Promise<void> {
    const options = runner.connection.options;
    const schema = options.type === 'postgres' ? options.schema : undefined;
    await runner.createTable(
      new Table({
        name: 'profile_photos',
        schema,
        columns: [
          { name: 'profileId', type: 'text', isPrimary: true },
          { name: 'mime', type: 'text' },
          { name: 'data', type: 'bytea' },
        ],
        foreignKeys: [
          {
            columnNames: ['profileId'],
            referencedTableName: 'accounts',
            referencedSchema: schema,
            referencedColumnNames: ['profileId'],
            onDelete: 'CASCADE',
          },
        ],
      }),
    );
  }

  async down(runner: QueryRunner): Promise<void> {
    const options = runner.connection.options;
    const prefix =
      options.type === 'postgres' && options.schema ? `${options.schema}.` : '';
    await runner.dropTable(`${prefix}profile_photos`);
  }
}

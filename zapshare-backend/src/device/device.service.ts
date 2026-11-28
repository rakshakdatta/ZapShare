import type { DataSource, Repository } from 'typeorm';
import { HttpError, requiredText } from '../http';
import { DeviceProfile } from './device.entity';
import { FileTransferHistory } from './history.entity';

const pageSize = 50;
export type Direction = 'all' | 'sent' | 'received';

function displayName(input: unknown): string {
  const name = requiredText(input, 'Display name').trim();
  if (name.length > 80)
    throw new HttpError(400, 'Display name must be 80 characters or fewer.');
  return name;
}

export class DeviceService {
  private readonly profiles: Repository<DeviceProfile>;
  private readonly transfers: Repository<FileTransferHistory>;

  constructor(source: DataSource) {
    this.profiles = source.getRepository(DeviceProfile);
    this.transfers = source.getRepository(FileTransferHistory);
  }

  async rename(id: string, value: unknown): Promise<DeviceProfile> {
    const name = displayName(value);
    const result = await this.profiles.update(id, { name });
    if (!result.affected) throw new HttpError(404, 'Profile not found.');
    return { id, name };
  }

  async record(record: FileTransferHistory): Promise<void> {
    await this.transfers
      .createQueryBuilder()
      .insert()
      .values(record)
      .orIgnore()
      .execute();
  }

  async history(id: string, direction: Direction, offset: number, search = '') {
    const mine = {
      all: '(entry.senderId = :id OR entry.receiverId = :id)',
      sent: 'entry.senderId = :id',
      received: 'entry.receiverId = :id',
    }[direction];
    const query = this.transfers
      .createQueryBuilder('entry')
      .where(mine, { id })
      .orderBy('entry.completedAt', 'DESC')
      .addOrderBy('entry.id', 'DESC')
      .skip(offset)
      .take(pageSize + 1);
    if (search) {
      // `files` is a JSON array. % and _ in the search are ordinary characters.
      query.andWhere(
        `EXISTS (SELECT 1 FROM jsonb_array_elements(entry.files) AS file WHERE file->>'name' ILIKE :search)`,
        { search: `%${search.replace(/[\\%_]/g, '\\$&')}%` },
      );
    }
    const rows = await query.getMany();
    return {
      items: rows.slice(0, pageSize).map((row) => {
        const sent = row.senderId === id;
        return {
          id: row.id,
          direction: sent ? 'sent' : 'received',
          otherName: sent ? row.receiverName : row.senderName,
          files: row.files,
          completedAt: row.completedAt,
        };
      }),
      nextOffset: rows.length > pageSize ? offset + pageSize : null,
    };
  }
}

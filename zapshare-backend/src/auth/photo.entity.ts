import { Column, Entity, PrimaryColumn } from 'typeorm';

// Kept apart from accounts so ordinary account queries never load image bytes.
@Entity('profile_photos')
export class ProfilePhoto {
  @PrimaryColumn('text')
  profileId: string;

  @Column('text')
  mime: string;

  @Column('bytea')
  data: Buffer;
}

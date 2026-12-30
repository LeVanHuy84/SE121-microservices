import {
  MediaPurpose,
  MediaResourceType,
  MediaStatus,
  MediaVisibility,
} from "@repo/dtos";
import {
  Column,
  CreateDateColumn,
  Entity,
  Index,
  PrimaryGeneratedColumn,
  UpdateDateColumn,
} from "typeorm";

export type MediaType = "image" | "video" | "audio" | "file";
export { MediaStatus };

@Entity("media")
@Index("IDX_media_status_expires_at", ["status", "expiresAt"])
@Index("IDX_media_owner_status", ["ownerId", "status"])
export class Media {
  @PrimaryGeneratedColumn("uuid")
  id: string;

  @Index({ unique: true })
  @Column()
  publicId: string;

  @Index("IDX_media_owner_id")
  @Column({ type: "varchar", nullable: true })
  ownerId?: string;

  @Column({ type: "enum", enum: MediaPurpose, nullable: true })
  purpose?: MediaPurpose;

  @Column({
    type: "enum",
    enum: MediaVisibility,
    default: MediaVisibility.PUBLIC,
  })
  visibility: MediaVisibility;

  @Column({
    type: "enum",
    enum: MediaResourceType,
    enumName: "media_resource_type_enum",
    default: MediaResourceType.IMAGE,
  })
  resourceType: MediaResourceType;

  @Column({ nullable: true })
  url?: string;

  @Column({ type: "enum", enum: ["image", "video", "audio", "file"] })
  type: MediaType;

  @Column({ nullable: true })
  fileName?: string;

  @Column({ nullable: true })
  mimeType?: string;

  @Column({ nullable: true })
  contentId?: string;

  @Column({
    type: "enum",
    enum: MediaStatus,
    default: MediaStatus.PENDING,
  })
  status: MediaStatus;

  @Column({ nullable: true })
  format?: string;

  @Column({ nullable: true, type: "int" })
  size?: number;

  @Column({ nullable: true, type: "int" })
  width?: number;

  @Column({ nullable: true, type: "int" })
  height?: number;

  @Column({ nullable: true, type: "int" })
  duration?: number;

  @Column({ nullable: true })
  thumbnailUrl?: string;

  @Column({ nullable: true, type: "timestamptz" })
  expiresAt?: Date;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

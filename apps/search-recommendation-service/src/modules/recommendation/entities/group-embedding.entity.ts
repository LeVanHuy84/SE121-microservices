import { Entity, Column, PrimaryColumn } from 'typeorm';

@Entity('group_embeddings')
export class GroupEmbedding {
  @PrimaryColumn({ type: 'varchar', length: 255, name: 'group_id' })
  groupId: string;

  @Column({ type: 'varchar', length: 255, name: 'name' })
  name: string;

  @Column({
    type: 'varchar',
    length: 64,
    name: 'category',
    default: 'OTHER',
  })
  category: string;

  @Column({ type: 'jsonb', name: 'tags_json', default: () => "'[]'::jsonb" })
  tags: string[];

  @Column({
    type: 'varchar',
    length: 32,
    name: 'privacy',
    default: 'PUBLIC',
  })
  privacy: string;

  @Column({ type: 'integer', name: 'members', default: 1 })
  members: number;

  @Column({ type: 'text', name: 'semantic_group_text', nullable: true })
  semanticGroupText: string | null;

  @Column({ type: 'jsonb', name: 'embedding_json' })
  embeddingJson: number[];

  @Column({ type: 'text', name: 'embedding_vector', nullable: true })
  embeddingVector: string | null;

  @Column({ type: 'integer' })
  dimensions: number;

  @Column({ type: 'varchar', length: 255, name: 'model_name' })
  modelName: string;

  @Column({ type: 'timestamp with time zone', name: 'updated_at' })
  updatedAt: Date;
}

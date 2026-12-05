import { Injectable, Optional } from '@nestjs/common';
import { GroupEventType, InferGroupPayload } from '@repo/dtos';
import { GroupIndexService } from 'src/modules/search/group/group-index.service';
import { GroupRecommendationService } from 'src/modules/recommendation/services/group-recommendation.service';

@Injectable()
export class GroupConsumerService {
  constructor(
    private readonly groupIndexService: GroupIndexService,
    @Optional()
    private readonly groupRecommendationService?: GroupRecommendationService,
  ) {}

  createGroupIndex(payload: InferGroupPayload<GroupEventType.CREATED>) {
    const {
      groupId,
      name,
      description,
      privacy,
      category,
      tags,
      avatarUrl,
      members,
      createdAt,
    } = payload;
    this.groupIndexService.indexDocument(groupId, {
      id: groupId,
      name,
      description,
      privacy,
      category,
      tags,
      avatarUrl,
      members,
      createdAt,
    });
    void this.groupRecommendationService
      ?.upsertGroupEmbedding({
        groupId,
        name,
        description,
        category,
        tags,
        privacy,
        members,
      })
      .catch(() => void 0);
  }

  updateGroupIndex(payload: InferGroupPayload<GroupEventType.UPDATED>) {
    const updateDoc: Record<string, any> = {};

    if (payload.name !== undefined) {
      updateDoc.name = payload.name;
    }
    if (payload.description !== undefined) {
      updateDoc.description = payload.description;
    }
    if (payload.privacy !== undefined) {
      updateDoc.privacy = payload.privacy;
    }
    if (payload.category !== undefined) {
      updateDoc.category = payload.category;
    }
    if (payload.tags !== undefined) {
      updateDoc.tags = payload.tags;
    }
    if (payload.avatarUrl !== undefined) {
      updateDoc.avatarUrl = payload.avatarUrl;
    }
    if (payload.members !== undefined) {
      updateDoc.members = payload.members;
    }

    if (Object.keys(updateDoc).length > 0) {
      this.groupIndexService.updatePartialDocument(payload.groupId, updateDoc);
    }
    void this.groupRecommendationService
      ?.updateGroupMetadata({
        groupId: payload.groupId,
        name: payload.name,
        description: payload.description,
        category: payload.category,
        tags: payload.tags,
        privacy: payload.privacy,
        members: payload.members,
      })
      .catch(() => void 0);
  }

  removeGroupIndex(payload: InferGroupPayload<GroupEventType.REMOVED>) {
    const { groupId } = payload;
    this.groupIndexService.deleteDocument(groupId);
    void this.groupRecommendationService
      ?.deleteGroupEmbedding(groupId)
      .catch(() => void 0);
  }
}

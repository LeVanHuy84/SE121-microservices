import 'reflect-metadata';
import { GroupController } from './group.controller';

describe('GroupController', () => {
  it('delegates all TCP patterns to group services', async () => {
    const groupService = {
      createGroup: jest.fn().mockResolvedValue({ id: 'g1' }),
      updateGroup: jest.fn().mockResolvedValue({ id: 'g1' }),
      deleteGroup: jest.fn().mockResolvedValue(true),
    };
    const groupQueryService = {
      findById: jest.fn().mockResolvedValue({ id: 'g1' }),
      getMyGroups: jest.fn().mockResolvedValue({ data: [] }),
      recommendGroups: jest.fn().mockResolvedValue({ data: [] }),
      getInvitedGroups: jest.fn().mockResolvedValue({ data: [] }),
    };
    const groupHelperService = {
      getGroupUserPermissions: jest.fn().mockResolvedValue({ isMember: true }),
      getGroupsBatchInfo: jest.fn().mockResolvedValue([]),
    };

    const controller = new GroupController(
      groupService as any,
      groupQueryService as any,
      groupHelperService as any,
    );

    expect(await controller.healthCheck()).toEqual({ status: 'ok' });
    await controller.getGroup({ userId: 'u1', groupId: 'g1' });
    await controller.searchGroups({ userId: 'u1', query: {} as any });
    await controller.recommendGroups({ userId: 'u1', query: {} as any });
    await controller.getInvitedGroups({ userId: 'u1', query: {} as any });
    await controller.createGroup({ userId: 'u1', dto: {} as any });
    await controller.updateGroup({ userId: 'u1', groupId: 'g1', dto: {} });
    await controller.deleteGroup({ userId: 'u1', groupId: 'g1' });
    await controller.getGroupUserPermissions({ userId: 'u1', groupId: 'g1' });
    await controller.getGroupInfoBatch(['g1']);

    expect(groupQueryService.findById).toHaveBeenCalledWith('g1', 'u1');
    expect(groupService.createGroup).toHaveBeenCalled();
    expect(groupService.updateGroup).toHaveBeenCalled();
    expect(groupService.deleteGroup).toHaveBeenCalled();
    expect(groupHelperService.getGroupsBatchInfo).toHaveBeenCalledWith(['g1']);
  });
});

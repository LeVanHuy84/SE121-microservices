import 'reflect-metadata';
import { MediaController } from './media.controller';

describe('MediaController', () => {
  it('delegates all media TCP patterns', async () => {
    const svc = {
      createUploadSignature: jest.fn().mockResolvedValue({}),
      confirmUpload: jest.fn().mockResolvedValue({}),
      abandonUploads: jest.fn().mockResolvedValue({}),
      createDownloadUrl: jest.fn().mockResolvedValue('https://cdn/1'),
    };
    const controller = new MediaController(svc as any);

    await controller.createUploadSignature({ ownerId: 'u1', dto: {} as any });
    await controller.confirmUpload({ ownerId: 'u1', dto: {} as any });
    await controller.abandonUpload({ ownerId: 'u1', publicIds: ['p1'] });
    await controller.createDownloadUrl({ publicId: 'p1', ttlSeconds: 60 });

    expect(svc.abandonUploads).toHaveBeenCalledWith('u1', ['p1']);
    expect(svc.createDownloadUrl).toHaveBeenCalledWith('p1', 60);
  });
});

import { Test, TestingModule } from "@nestjs/testing";
import { MediaResourceType, MediaVisibility } from "@repo/dtos";
import { v2 as cloudinary } from "cloudinary";
import * as crypto from "crypto";
import { CloudinaryService } from "./cloudinary.service";

describe("CloudinaryService", () => {
  let service: CloudinaryService;

  beforeEach(async () => {
    cloudinary.config({
      cloud_name: "test-cloud",
      api_key: "test-api-key",
      api_secret: "test-api-secret",
    });

    const module: TestingModule = await Test.createTestingModule({
      providers: [CloudinaryService],
    }).compile();

    service = module.get<CloudinaryService>(CloudinaryService);
  });

  afterEach(() => {
    jest.restoreAllMocks();
  });

  it("should be defined", () => {
    expect(service).toBeDefined();
  });

  it("signUploadParams returns signature, apiKey, and cloudName", () => {
    const result = service.signUploadParams({
      overwrite: "false",
      public_id: "dev/POST_MEDIA/u1/abc",
      timestamp: 1732780000,
      type: "upload",
    });

    expect(result.apiKey).toBe("test-api-key");
    expect(result.cloudName).toBe("test-cloud");
    expect(result.signature).toBeTruthy();
  });

  it("verifyUploadSignature validates matching SHA-1 signature and rejects tampered ones", () => {
    const publicId = "dev/POST_MEDIA/u1/abc";
    const version = 1732780005;
    const validSig = crypto
      .createHash("sha1")
      .update(`public_id=${publicId}&version=${version}test-api-secret`)
      .digest("hex");

    expect(service.verifyUploadSignature(publicId, version, validSig)).toBe(
      true,
    );
    expect(service.verifyUploadSignature(publicId, version, "bad-sig")).toBe(
      false,
    );
    expect(service.verifyUploadSignature("other/id", version, validSig)).toBe(
      false,
    );
  });

  it("verifyWebhookSignature delegates to cloudinary.utils.verifyNotificationSignature", () => {
    const spy = jest
      .spyOn(cloudinary.utils, "verifyNotificationSignature")
      .mockReturnValue(true);

    const valid = service.verifyWebhookSignature(
      '{"public_id":"x"}',
      "1732780000",
      "sig-123",
    );

    expect(valid).toBe(true);
    expect(spy).toHaveBeenCalledWith(
      '{"public_id":"x"}',
      1732780000,
      "sig-123",
      7200,
    );
    expect(service.verifyWebhookSignature("", "1732780000", "sig-123")).toBe(
      false,
    );
  });

  it("generateSignedDeliveryUrl signs authenticated URLs and leaves public unsigned", () => {
    const authUrl = service.generateSignedDeliveryUrl(
      "dev/CHAT_MEDIA/u1/img",
      MediaResourceType.IMAGE,
      MediaVisibility.AUTHENTICATED,
    );
    const pubUrl = service.generateSignedDeliveryUrl(
      "dev/POST_MEDIA/u1/img",
      MediaResourceType.IMAGE,
      MediaVisibility.PUBLIC,
    );

    expect(authUrl).toContain("/image/authenticated/");
    expect(authUrl).toContain("s--");
    expect(pubUrl).toContain("/image/upload/");
    expect(pubUrl).not.toContain("s--");
  });

  it("generatePrivateDownloadUrl calls cloudinary.utils.private_download_url", () => {
    const spy = jest
      .spyOn(cloudinary.utils, "private_download_url")
      .mockReturnValue(
        "https://api.cloudinary.com/v1_1/test-cloud/raw/download?sig=1",
      );

    const url = service.generatePrivateDownloadUrl(
      "dev/CHAT_MEDIA/u1/doc",
      "pdf",
      MediaResourceType.RAW,
      1800,
    );

    expect(url).toContain("raw/download");
    expect(spy).toHaveBeenCalledWith(
      "dev/CHAT_MEDIA/u1/doc",
      "pdf",
      expect.objectContaining({
        resource_type: MediaResourceType.RAW,
        type: "authenticated",
        attachment: true,
      }),
    );
  });

  it("deleteResourcesBatch chunks publicIds into batches of 100", async () => {
    const spy = jest
      .spyOn(cloudinary.api, "delete_resources")
      .mockResolvedValue({ deleted: {} } as any);

    const ids = Array.from({ length: 105 }, (_, i) => `id-${i}`);
    await service.deleteResourcesBatch(
      ids,
      "image",
      MediaVisibility.AUTHENTICATED,
    );

    expect(spy).toHaveBeenCalledTimes(2);
    expect(spy.mock.calls[0][0]).toHaveLength(100);
    expect(spy.mock.calls[1][0]).toHaveLength(5);
    expect(spy.mock.calls[0][1]).toEqual({
      resource_type: "image",
      type: "authenticated",
      invalidate: true,
    });
  });
});

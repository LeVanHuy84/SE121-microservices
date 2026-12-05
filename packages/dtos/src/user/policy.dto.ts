import { Type } from "class-transformer";
import {
  ArrayMaxSize,
  ArrayMinSize,
  ArrayUnique,
  IsArray,
  IsEnum,
  IsString,
  Length,
  ValidateNested,
} from "class-validator";

export enum PolicyType {
  TERMS = "terms_of_service",
  PRIVACY = "privacy_policy",
  AI_CHAT = "ai_chat_disclaimer",
}

export const APP_POLICY_TYPES = [PolicyType.TERMS, PolicyType.PRIVACY];

export class PolicyVersionDto {
  @IsEnum(PolicyType)
  type: PolicyType;

  @IsString()
  @Length(1, 32)
  version: string;
}

export class AcceptPoliciesDto {
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(3)
  @ValidateNested({ each: true })
  @Type(() => PolicyVersionDto)
  @ArrayUnique((policy: PolicyVersionDto | null) => policy?.type)
  policies: PolicyVersionDto[];
}

export interface PolicyStatusDto {
  policies: (PolicyVersionDto & { acceptedAt: string | null })[];
}

export interface AcceptPoliciesRpcRequest extends AcceptPoliciesDto {
  userId: string;
}

export type AcceptPoliciesRpcResult =
  | { outcome: "accepted" | "version_changed"; status: PolicyStatusDto }
  | { outcome: "profile_pending" };

export const POLICY_RPC = {
  STATUS: "policy.status",
  ACCEPT: "policy.accept",
} as const;

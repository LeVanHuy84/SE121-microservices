import { PartialType } from "@nestjs/mapped-types";
import { Type } from "class-transformer";
import {
  IsOptional,
  IsString,
  ValidateNested,
  IsEnum,
  IsBoolean,
} from "class-validator";
import { CreateUserDTO } from "./create-user.dto";
import { PrivacyLevel, MessagePrivacy, AiAssistantPolicy } from "./enums";

export class CoverImageDTO {
  @IsOptional()
  @IsString()
  url?: string;

  @IsOptional()
  @IsString()
  publicId?: string;
}

export class UserPrivacySettingsDTO {
  @IsOptional()
  @IsEnum(PrivacyLevel)
  profileVisibility?: PrivacyLevel;

  @IsOptional()
  @IsEnum(MessagePrivacy)
  messagePrivacy?: MessagePrivacy;

  @IsOptional()
  @IsEnum(PrivacyLevel)
  friendListVisibility?: PrivacyLevel;

  @IsOptional()
  @IsEnum(AiAssistantPolicy)
  aiPolicy?: AiAssistantPolicy;

  @IsOptional()
  @IsBoolean()
  allowProactiveIntervention?: boolean;
}

export class UpdateUserDTO extends PartialType(CreateUserDTO) {
  @IsOptional()
  @ValidateNested()
  @Type(() => CoverImageDTO)
  coverImage?: CoverImageDTO;

  @IsOptional()
  @ValidateNested()
  @Type(() => UserPrivacySettingsDTO)
  privacySettings?: UserPrivacySettingsDTO;
}

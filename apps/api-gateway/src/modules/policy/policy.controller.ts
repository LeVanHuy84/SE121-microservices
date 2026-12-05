import { Body, Controller, Get, Header, HttpCode, Post } from "@nestjs/common";
import { AcceptPoliciesDto } from "@repo/dtos";
import { CurrentUserId } from "src/common/decorators/current-user-id.decorator";
import { PolicyService } from "./policy.service";

@Controller("me")
export class PolicyController {
  constructor(private readonly policies: PolicyService) {}

  @Get("policy-status")
  @Header("Cache-Control", "no-store")
  status(@CurrentUserId() userId: string) {
    return this.policies.status(userId);
  }

  @Post("policy-acceptances")
  @HttpCode(200)
  @Header("Cache-Control", "no-store")
  accept(@CurrentUserId() userId: string, @Body() body: AcceptPoliciesDto) {
    return this.policies.accept(userId, body);
  }
}

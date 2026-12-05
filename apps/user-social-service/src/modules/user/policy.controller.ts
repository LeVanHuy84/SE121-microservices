import { Controller } from "@nestjs/common";
import { Payload } from "@nestjs/microservices";
import { TcpMessagePattern } from "@repo/common";
import { POLICY_RPC, type AcceptPoliciesRpcRequest } from "@repo/dtos";
import { PolicyService } from "./policy.service";

@Controller()
export class PolicyController {
  constructor(private readonly policies: PolicyService) {}

  @TcpMessagePattern(POLICY_RPC.STATUS)
  status(@Payload() userId: string) {
    return this.policies.status(userId);
  }

  @TcpMessagePattern(POLICY_RPC.ACCEPT)
  accept(@Payload() { userId, policies }: AcceptPoliciesRpcRequest) {
    return this.policies.accept(userId, policies);
  }
}

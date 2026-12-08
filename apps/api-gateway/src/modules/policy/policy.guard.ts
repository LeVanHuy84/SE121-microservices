import {
  CanActivate,
  ExecutionContext,
  ForbiddenException,
  Injectable,
  ServiceUnavailableException,
  UnauthorizedException,
  UseGuards,
} from "@nestjs/common";
import { PolicyType } from "@repo/dtos";
import { PolicyService } from "./policy.service";

@Injectable()
export class PolicyGuard implements CanActivate {
  constructor(private readonly policies: PolicyService) {}

  async canActivate(context: ExecutionContext): Promise<boolean> {
    const { user } = context
      .switchToHttp()
      .getRequest<{ user?: { userId: string } }>();
    if (!user?.userId) throw new UnauthorizedException();

    const { policies } = await this.policies.status(user.userId);
    const disclaimer = policies.find(({ type }) => type === PolicyType.AI_CHAT);
    if (!disclaimer) {
      throw new ServiceUnavailableException({
        statusCode: 503,
        code: "POLICY_SERVICE_UNAVAILABLE",
        message: "Policy status is temporarily unavailable.",
      });
    }
    if (!disclaimer.acceptedAt) {
      throw new ForbiddenException({
        statusCode: 403,
        code: "POLICY_ACCEPTANCE_REQUIRED",
        message: "Accept the required policies to continue.",
        requiredPolicies: [disclaimer],
      });
    }
    return true;
  }
}

export const RequireAiPolicy = () => UseGuards(PolicyGuard);

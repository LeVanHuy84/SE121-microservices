import {
  ConflictException,
  Inject,
  Injectable,
  ServiceUnavailableException,
} from "@nestjs/common";
import { ClientProxy } from "@nestjs/microservices";
import {
  AcceptPoliciesDto,
  AcceptPoliciesRpcRequest,
  AcceptPoliciesRpcResult,
  POLICY_RPC,
  PolicyStatusDto,
} from "@repo/dtos";
import { firstValueFrom, Observable, timeout } from "rxjs";
import { MICROSERVICES_CLIENTS } from "src/common/constants";

@Injectable()
export class PolicyService {
  constructor(
    @Inject(MICROSERVICES_CLIENTS.USER_SOCIAL_SERVICE)
    private readonly users: ClientProxy,
  ) {}

  status(userId: string): Promise<PolicyStatusDto> {
    return this.request(
      this.users.send<PolicyStatusDto>(POLICY_RPC.STATUS, userId),
    );
  }

  async accept(
    userId: string,
    body: AcceptPoliciesDto,
  ): Promise<PolicyStatusDto> {
    const result = await this.request(
      this.users.send<AcceptPoliciesRpcResult, AcceptPoliciesRpcRequest>(
        POLICY_RPC.ACCEPT,
        { userId, policies: body.policies },
      ),
    );
    if (result.outcome === "profile_pending") {
      throw new ConflictException({
        statusCode: 409,
        code: "POLICY_PROFILE_PENDING",
        message: "The account profile is still being initialized.",
      });
    }
    if (result.outcome === "version_changed") {
      throw new ConflictException({
        statusCode: 409,
        code: "POLICY_VERSION_CHANGED",
        message: "Reload the current policies before accepting.",
        ...result.status,
      });
    }
    return result.status;
  }

  private async request<T>(response: Observable<T>): Promise<T> {
    try {
      return await firstValueFrom(response.pipe(timeout(5000)));
    } catch (error) {
      throw new ServiceUnavailableException(
        {
          statusCode: 503,
          code: "POLICY_SERVICE_UNAVAILABLE",
          message: "Policy status is temporarily unavailable.",
        },
        { cause: error },
      );
    }
  }
}

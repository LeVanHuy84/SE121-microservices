// src/auth/clerk.strategy.ts
import { verifyToken } from "@clerk/backend";
import { Inject, Injectable, UnauthorizedException } from "@nestjs/common";
import { ConfigService } from "@nestjs/config";
import { PassportStrategy } from "@nestjs/passport";
import { Strategy } from "passport-custom";
import { Request } from "express";
import type { ClerkClient } from "@clerk/backend";

const MAX_PENDING_VERIFICATIONS = 128;

@Injectable()
export class ClerkStrategy extends PassportStrategy(Strategy, "clerk") {
  private readonly pendingVerifications = new Map<
    string,
    ReturnType<typeof verifyToken>
  >();

  constructor(
    @Inject("ClerkClient")
    private readonly clerkClient: ClerkClient,
    private readonly configService: ConfigService,
  ) {
    super();
  }

  async validate(req: Request) {
    const token = req.headers.authorization?.split(" ").pop();
    if (!token) throw new UnauthorizedException("No token provided");

    try {
      const tokenPayload = await this.verifySession(token);

      // gắn externalId để dùng ngay
      return {
        userId: tokenPayload.sub,
        role: tokenPayload.role,
        raw: tokenPayload,
      };
    } catch (error) {
      console.error(error);
      throw new UnauthorizedException("Invalid token");
    }
  }

  private verifySession(token: string): ReturnType<typeof verifyToken> {
    const pending = this.pendingVerifications.get(token);
    if (pending) return pending;

    const verification = verifyToken(token, {
      secretKey: this.configService.get("CLERK_SECRET_KEY"),
      clockSkewInMs: 60000,
    });

    if (this.pendingVerifications.size >= MAX_PENDING_VERIFICATIONS) {
      return verification;
    }

    // A browser can send several requests with the same token while Clerk's keys load.
    const tracked = verification.finally(() => {
      this.pendingVerifications.delete(token);
    });
    this.pendingVerifications.set(token, tracked);
    return tracked;
  }
}

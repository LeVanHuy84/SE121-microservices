import {
  BadRequestException,
  Body,
  Controller,
  Delete,
  Get,
  Headers,
  Param,
  Post,
  Query,
  Sse,
  MessageEvent,
  Res,
} from "@nestjs/common";
import { IsNotEmpty, IsObject, IsOptional, IsString } from "class-validator";
import { AssistantMessageDto } from "@repo/dtos";
import { CurrentUserId } from "src/common/decorators/current-user-id.decorator";
import {
  recordSseDuration,
  recordSseTtft,
} from "src/common/interceptors/metrics.interceptor";
import { ChatbotService } from "./chatbot.service";
import { Observable } from "rxjs";
import { RequireAiPolicy } from "../policy/policy.guard";

export class ExecuteActionDto {
  @IsNotEmpty()
  @IsString()
  actionId: string;

  @IsNotEmpty()
  @IsString()
  actionName: string;

  @IsOptional()
  @IsObject()
  params?: Record<string, unknown>;

  @IsNotEmpty()
  @IsString()
  idempotencyKey: string;

  @IsNotEmpty()
  @IsString()
  proposalToken: string;

  @IsNotEmpty()
  @IsString()
  conversationId: string;

  /** @deprecated Server resolves aiPolicy fail-closed; client value is ignored. */
  @IsOptional()
  @IsString()
  aiPolicy?: string;
}

@Controller("assistant")
export class ChatbotController {
  constructor(private readonly chatbotService: ChatbotService) {}

  @Post("respond")
  @RequireAiPolicy()
  respond(
    @CurrentUserId() userId: string,
    @Body() dto: AssistantMessageDto,
    @Headers("authorization") authHeader?: string,
  ) {
    return this.chatbotService.respond(userId, dto, authHeader);
  }

  @Post("respond-stream")
  @RequireAiPolicy()
  async respondStream(
    @CurrentUserId() userId: string,
    @Body() dto: AssistantMessageDto,
    @Res() res: any, // use any or express Response
    @Headers("authorization") authHeader?: string,
  ) {
    this.pipeAssistantStream(
      res,
      "/api/v1/assistant/respond-stream",
      userId,
      dto,
      authHeader,
    );
  }

  @Get("messages-stream")
  @RequireAiPolicy()
  async messagesStream(
    @CurrentUserId() userId: string,
    @Query("message") message: string,
    @Query("clientMessageId") clientMessageId: string | undefined,
    @Query("surface") surfaceJson: string | undefined,
    @Query("conversationId") conversationId: string | undefined,
    @Res() res: any,
    @Headers("authorization") authHeader?: string,
  ) {
    if (!message) {
      throw new BadRequestException("message is required");
    }

    let surface: any = undefined;
    if (surfaceJson) {
      try {
        surface = JSON.parse(surfaceJson);
      } catch {
        // Ignore JSON parse errors for surface
      }
    }

    const dto = {
      message,
      clientMessageId,
      surface,
      conversationId,
    };

    this.pipeAssistantStream(
      res,
      "/api/v1/assistant/messages-stream",
      userId,
      dto,
      authHeader,
    );
  }

  private pipeAssistantStream(
    res: any,
    routeLabel: string,
    userId: string,
    dto: AssistantMessageDto,
    authHeader?: string,
  ) {
    res.setHeader("Content-Type", "text/event-stream");
    res.setHeader("Cache-Control", "no-cache");
    res.setHeader("Connection", "keep-alive");
    res.setHeader("X-Accel-Buffering", "no");
    if (typeof res.flushHeaders === "function") {
      res.flushHeaders();
    }

    // Emit an immediate status event so clients do not sit on an idle socket
    // while policy/context checks and LLM prefill run.
    res.write(`event: status\n`);
    res.write(`data: ${JSON.stringify({ phase: "thinking" })}\n\n`);

    const startedAt = process.hrtime();
    let firstChunkRecorded = false;
    let finished = false;

    const elapsedSeconds = () => {
      const diff = process.hrtime(startedAt);
      return diff[0] + diff[1] / 1e9;
    };

    const finalize = (outcome: "complete" | "error" | "client_close") => {
      if (finished) return;
      finished = true;
      recordSseDuration(routeLabel, elapsedSeconds(), outcome);
    };

    const subscription = this.chatbotService
      .respondStream(userId, dto, authHeader)
      .subscribe({
        next: (event) => {
          if (!firstChunkRecorded) {
            firstChunkRecorded = true;
            recordSseTtft(routeLabel, elapsedSeconds());
          }
          if (event.type) res.write(`event: ${event.type}\n`);
          res.write(`data: ${JSON.stringify(event.data)}\n\n`);
        },
        error: (err) => {
          finalize("error");
          res.write(`event: error\n`);
          res.write(
            `data: ${JSON.stringify({ code: "ASSISTANT_STREAM_FAILED", message: err.message })}\n\n`,
          );
          res.end();
        },
        complete: () => {
          finalize("complete");
          res.end();
        },
      });

    res.on("close", () => {
      finalize("client_close");
      subscription.unsubscribe();
    });
  }

  @Get("chat-history/me")
  getHistory(
    @CurrentUserId() userId: string,
    @Query("page_size") pageSize?: string,
    @Query("before_created_at") beforeCreatedAt?: string,
    @Query("before_id") beforeId?: string,
    @Query("conversation_id") conversationId?: string,
  ) {
    const resolvedPageSize = this.parsePageSize(pageSize);
    return this.chatbotService.getHistory(
      userId,
      resolvedPageSize,
      beforeCreatedAt,
      beforeId,
      conversationId,
    );
  }

  @Get("conversations/me")
  getConversations(
    @CurrentUserId() userId: string,
    @Query("limit") limit?: string,
  ) {
    const resolvedLimit = limit ? Number(limit) : undefined;
    return this.chatbotService.getConversations(userId, resolvedLimit);
  }

  @Post("conversations/me")
  @RequireAiPolicy()
  createConversation(
    @CurrentUserId() userId: string,
    @Body() body: { title?: string },
  ) {
    return this.chatbotService.createConversation(userId, body?.title);
  }

  @Delete("conversations/me/:conversationId")
  deleteConversation(
    @CurrentUserId() userId: string,
    @Param("conversationId") conversationId: string,
  ) {
    return this.chatbotService.deleteConversation(userId, conversationId);
  }

  @Delete("chat-history/me")
  clearHistory(@CurrentUserId() userId: string) {
    return this.chatbotService.clearHistory(userId);
  }

  @Post("actions/click")
  recordActionClick(
    @CurrentUserId() userId: string,
    @Body() body: { actionId: string; destinationId: string },
  ) {
    return this.chatbotService.recordActionClick(userId, body);
  }

  @Post("actions/execute")
  @RequireAiPolicy()
  executeAction(
    @CurrentUserId() userId: string,
    @Headers("authorization") authHeader: string | undefined,
    @Body() body: ExecuteActionDto,
  ) {
    return this.chatbotService.executeAction(userId, authHeader, body);
  }

  private parsePageSize(pageSize?: string): number | undefined {
    if (!pageSize) {
      return undefined;
    }

    const parsed = Number(pageSize);
    if (!Number.isInteger(parsed) || parsed <= 0) {
      throw new BadRequestException("page_size must be a positive integer");
    }

    return parsed;
  }
}

// src/notification/schemas/notification.schema.ts
import { Prop, Schema, SchemaFactory } from "@nestjs/mongoose";
import { ChannelNotification, NotificationPayload } from "@repo/dtos";
import { Document } from "mongoose";

export type NotificationDocument = Notification & Document;

@Schema({ timestamps: true })
export class Notification {
  @Prop({ index: true, unique: false }) requestId?: string; // optional dedupe key
  @Prop({ required: true, index: true }) userId: string;
  @Prop({ required: true }) type: string;
  @Prop({ index: true }) category?: string;
  @Prop() severity?: string;
  @Prop() title?: string;
  @Prop() actionUrl?: string;
  @Prop({ type: Object, default: {} }) payload: NotificationPayload;
  @Prop() message?: string;
  @Prop({ type: [String], default: ["web"] }) channels: string[];
  @Prop({ default: "unread" }) status: "unread" | "read" | "suppressed";
  @Prop({ default: 0 }) retries: number;
  @Prop() sendAt?: Date; // optional scheduled time
  @Prop({ type: Object, default: {} }) meta?: Record<string, any>;
  @Prop({ type: Object, default: {} }) metadata?: Record<string, any>;
}

export const NotificationSchema = SchemaFactory.createForClass(Notification);

// Optimized indexes for common query patterns
NotificationSchema.index({ userId: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, status: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, type: 1, createdAt: -1 });
NotificationSchema.index({ userId: 1, category: 1, createdAt: -1 });

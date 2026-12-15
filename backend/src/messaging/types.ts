// `fcm` is the native push channel (FCM HTTP v1, one device token per send);
// `push` stays the browser Web Push channel.
export type ChannelName = 'sms' | 'email' | 'push' | 'fcm';
export type MessageKind = 'otp' | 'promotion' | 'transactional';

export interface Address {
  // For sms: E.164 string like +98912...
  // For email: valid RFC address
  to: string;
}

export interface OutboundMessage {
  channel: ChannelName;
  kind: MessageKind;
  address: Address;
  // Arbitrary payload; strategies will shape it
  payload: Record<string, any>;
  // Optional idempotency key for deduplication
  idempotencyKey?: string;
  // Optional metadata for observability
  meta?: Record<string, any>;
}

export interface SendResult {
  success: boolean;
  providerMessageId?: string;
  error?: { code: string; message: string };
}

// Unified content that a channel can render
export interface CompiledContent {
  subject?: string; // email/push
  text?: string; // sms/email/push
  html?: string; // email/push
  data?: Record<string, any>; // for template engines or push payloads
}

// Channel adapter contract
export interface ChannelAdapter {
  readonly name: ChannelName;
  send(
    compiled: CompiledContent,
    address: Address,
    options?: Record<string, any>,
  ): Promise<SendResult>;
}

// Strategy contract — transforms a generic message into channel-specific content
export interface MessageStrategy {
  readonly kind: MessageKind;
  compile(input: OutboundMessage): CompiledContent;
}

// Configuration options passed to the dynamic module
export interface MessagingOptions {
  defaultChannel?: ChannelName;
  channels?: ChannelAdapter[]; // prebuilt adapters
  strategies?: MessageStrategy[]; // custom strategies
}

export const MESSAGING_OPTIONS = Symbol('MESSAGING_OPTIONS');
export const CHANNEL_ADAPTERS = Symbol('CHANNEL_ADAPTERS');
export const MESSAGE_STRATEGIES = Symbol('MESSAGE_STRATEGIES');

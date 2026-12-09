import { Inject, Injectable, Logger } from '@nestjs/common';
import { maskEmail, maskPhone } from './providers/mask';
import {
  CHANNEL_ADAPTERS,
  MESSAGE_STRATEGIES,
  MESSAGING_OPTIONS,
  ChannelAdapter,
  ChannelName,
  MessageKind,
  MessageStrategy,
  MessagingOptions,
  OutboundMessage,
  SendResult,
} from './types';

@Injectable()
export class MessagingService {
  private readonly logger = new Logger(MessagingService.name);

  constructor(
    @Inject(MESSAGING_OPTIONS) private readonly opts: MessagingOptions,
    @Inject(CHANNEL_ADAPTERS) private readonly adapters: ChannelAdapter[],
    @Inject(MESSAGE_STRATEGIES) private readonly strategies: MessageStrategy[],
  ) {}

  async send(
    input: Omit<OutboundMessage, 'channel'> &
      Partial<Pick<OutboundMessage, 'channel'>>,
  ): Promise<SendResult> {
    const channel = input.channel ?? this.opts.defaultChannel ?? 'sms';
    const strategy = this.pickStrategy(input.kind);
    const adapter = this.pickAdapter(channel);

    const compiled = strategy.compile({ ...input, channel } as OutboundMessage);

    // Masked for the same reason the adapters mask it (issue #31): this is a
    // `debug` line and Nest's default logger level includes `debug`, so the
    // full recipient — a phone number or an email address — would land in the
    // production log on every message. One frame above the adapters' own
    // `maskPhone`/`maskEmail`, an unmasked copy here would defeat all of it.
    const recipient =
      input.address?.to === undefined
        ? 'none'
        : channel === 'email'
          ? maskEmail(input.address.to)
          : maskPhone(input.address.to);
    this.logger.debug(
      `Sending kind=${input.kind} via channel=${channel} to=${recipient} using ${adapter.constructor.name}`,
    );

    const result = await adapter.send(compiled, input.address, {
      idempotencyKey: input.idempotencyKey,
    });

    if (!result.success) {
      this.logger.error(
        `Messaging send failed: ${result.error?.code} ${result.error?.message}`,
      );
    }

    return result;
  }

  private pickAdapter(name: ChannelName): ChannelAdapter {
    const adapter = this.adapters.find((a) => a.name === name);
    if (!adapter) {
      throw new Error(`No channel adapter registered for '${name}'`);
    }
    return adapter;
  }

  private pickStrategy(kind: MessageKind): MessageStrategy {
    const strategy = this.strategies.find((s) => s.kind === kind);
    if (!strategy) {
      throw new Error(`No message strategy registered for kind '${kind}'`);
    }
    return strategy;
  }
}

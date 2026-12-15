import { Logger } from '@nestjs/common';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
  Address,
} from '../types';
import { maskPhone } from './mask';

// No @Injectable(): the constructor takes a ChannelName, and if Nest ever
// resolved this class it would try to inject String. It is only ever built
// by hand in MessagingModule's adapter factory.
export class ConsolePushAdapter implements ChannelAdapter {
  // Parameterised so the `fcm` channel can reuse this adapter as its
  // unconfigured fallback instead of growing a second console class.
  constructor(readonly name: ChannelName = 'push') {}

  private readonly logger = new Logger(ConsolePushAdapter.name);

  send(compiled: CompiledContent, address: Address): Promise<SendResult> {
    const textLength = (compiled.text ?? '').length;
    this.logger.debug(
      `[Push:console] to=${maskPhone(address.to)} textLength=${textLength} (no actual send)`,
    );
    return Promise.resolve({ success: true });
  }
}

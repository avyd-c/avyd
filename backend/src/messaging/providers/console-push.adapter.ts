import { Injectable, Logger } from '@nestjs/common';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
  Address,
} from '../types';
import { maskPhone } from './mask';

@Injectable()
export class ConsolePushAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'push';

  private readonly logger = new Logger(ConsolePushAdapter.name);

  send(compiled: CompiledContent, address: Address): Promise<SendResult> {
    const textLength = (compiled.text ?? '').length;
    this.logger.debug(
      `[Push:console] to=${maskPhone(address.to)} textLength=${textLength} (no actual send)`,
    );
    return Promise.resolve({ success: true });
  }
}

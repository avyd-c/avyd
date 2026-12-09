import { Logger } from '@nestjs/common';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
} from '../types';
import { maskPhone } from './mask';

export class ConsoleSmsAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'sms';

  private readonly logger = new Logger(ConsoleSmsAdapter.name);

  constructor() {
    // This adapter is the fallback used whenever no SMS vendor is configured,
    // which in a production deployment means OTP codes are never delivered at
    // all — and, because the log line below records only the body length, the
    // code is not recoverable from the log either. Make that misconfiguration
    // loud at construction rather than letting it be discovered from a user
    // report.
    //
    // Reading `NODE_ENV` here is safe: `MessagingModule` builds its adapters in
    // a `useFactory`, so construction happens during `NestFactory.create`,
    // after the `dotenv.config()` at the top of `main.ts`.
    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(
        'ConsoleSmsAdapter is active with NODE_ENV=production: no SMS vendor is configured, so OTP messages are not delivered and message bodies are not logged. Configure a real adapter before going live.',
      );
    }
  }

  // Not `async`: the vendor SDK call is commented out below, so there is nothing
  // real to await and the declared Promise<SendResult> is returned directly.
  send(
    compiled: CompiledContent,
    address: { to: string },
  ): Promise<SendResult> {
    // In real life, call vendor SDK here
    // Example: await twilio.messages.create({ to: address.to, body: compiled.text })
    //
    // The compiled body can carry an OTP (`OtpStrategy` inlines the code), so
    // only its length is logged. Never log `compiled.text`, `subject` or
    // `html` here — logs are shipped and readable by anyone with host access.
    this.logger.log(
      `[SMS] to=${maskPhone(address.to)} textLength=${compiled.text?.length ?? 0}`,
    );

    return Promise.resolve({
      success: true,
      providerMessageId: `sms_${Date.now()}`,
    });
  }
}

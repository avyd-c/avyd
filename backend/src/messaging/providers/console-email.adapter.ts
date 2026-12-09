import { Logger } from '@nestjs/common';
import {
  ChannelAdapter,
  ChannelName,
  CompiledContent,
  SendResult,
} from '../types';
import { maskEmail } from './mask';

export class ConsoleEmailAdapter implements ChannelAdapter {
  readonly name: ChannelName = 'email';

  private readonly logger = new Logger(ConsoleEmailAdapter.name);

  constructor() {
    // This adapter is the fallback used whenever no email vendor is configured,
    // which in a production deployment means verification emails are never
    // delivered at all — and, because the log line below records only the body
    // length, the code is not recoverable from the log either. Make that
    // misconfiguration loud at construction rather than letting it be
    // discovered from a user report.
    //
    // Reading `NODE_ENV` here is safe: `MessagingModule` builds its adapters in
    // a `useFactory`, so construction happens during `NestFactory.create`,
    // after the `dotenv.config()` at the top of `main.ts`.
    if (process.env.NODE_ENV === 'production') {
      this.logger.warn(
        'ConsoleEmailAdapter is active with NODE_ENV=production: no email vendor is configured, so verification emails are not delivered and message bodies are not logged. Configure a real adapter before going live.',
      );
    }
  }

  // Not `async`: there is no vendor SDK call to await yet, so the declared
  // Promise<SendResult> is returned directly instead of via a pointless `await`.
  send(
    compiled: CompiledContent,
    address: { to: string },
  ): Promise<SendResult> {
    // The compiled body can carry an OTP (`OtpStrategy` inlines the code), so
    // only its length is logged. Never log the compiled subject, text or html
    // here — logs are shipped and readable by anyone with host access. The
    // recipient is masked for the same reason as on SMS (issue #31).
    this.logger.log(
      `[EMAIL] to=${maskEmail(address.to)} textLength=${compiled.text?.length ?? 0}`,
    );

    return Promise.resolve({
      success: true,
      providerMessageId: `email_${Date.now()}`,
    });
  }
}

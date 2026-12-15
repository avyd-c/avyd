import { ConfigModule, ConfigService } from '@nestjs/config';
import { DynamicModule, Module, Provider } from '@nestjs/common';
import { MessagingService } from './messaging.service';
import { MessageService } from './services/message.service';
import { MessageRepository } from './services/message.repository';
import { MessageController } from './controllers/message.controller';
import { CommonModule } from '../common/Common.module';
import {
  CHANNEL_ADAPTERS,
  MESSAGING_OPTIONS,
  MESSAGE_STRATEGIES,
  ChannelAdapter,
  MessagingOptions,
} from './types';
import { ConsoleSmsAdapter } from './providers/console-sms.adapter';
import { ConsoleEmailAdapter } from './providers/console-email.adapter';
import { ConsolePushAdapter } from './providers/console-push.adapter';
import { MelipayamakSmsAdapter } from './providers/melipayamak-sms.adapter';
import { SmtpEmailAdapter } from './providers/smtp-email.adapter';
import { WebPushAdapter } from './providers/web-push.adapter';
import { FcmPushAdapter, isFcmConfigured } from './providers/fcm-push.adapter';
import { OtpStrategy } from './strategies/otp.strategy';
import { OrderStrategy } from './strategies/order.strategy';
import { PromotionStrategy } from './strategies/promotion.strategy';

/**
 * Picks the real vendor adapter for every channel that is configured, and
 * falls back to the console adapter for every channel that is not.
 *
 * The fallback is the important half, and it is a worse fallback than it looks.
 * A console adapter returns `success: true` while delivering nothing, and it
 * deliberately logs only the *length* of the body, never the code — so an
 * unconfigured channel does not merely fail to deliver, it also leaves no
 * trace of the OTP. That is precisely how an OTP flow comes to look like it
 * works: `POST /auth/send-otp` answers "sent successfully" and the code exists
 * nowhere at all. Configuring a vendor is the only thing that makes this flow
 * real; the fallback exists to keep the app booting, not to make it usable.
 */
function defaultAdapters(config: ConfigService): ChannelAdapter[] {
  const smtpConfigured = !!config.get<string>('SMTP_HOST')?.trim();
  const smsConfigured =
    !!config.get<string>('MELIPAYAMAK_USERNAME')?.trim() &&
    !!config.get<string>('MELIPAYAMAK_PASSWORD') &&
    !!config.get<string>('MELIPAYAMAK_SENDER')?.trim();
  const pushConfigured =
    !!config.get<string>('VAPID_PUBLIC_KEY')?.trim() &&
    !!config.get<string>('VAPID_PRIVATE_KEY')?.trim() &&
    !!config.get<string>('VAPID_SUBJECT')?.trim();
  const fcmConfigured = isFcmConfigured(config);

  return [
    smtpConfigured ? new SmtpEmailAdapter() : new ConsoleEmailAdapter(),
    smsConfigured ? new MelipayamakSmsAdapter() : new ConsoleSmsAdapter(),
    pushConfigured ? new WebPushAdapter(config) : new ConsolePushAdapter(),
    // The native channel is independent of Web Push: a deployment can have a
    // browser client, an Android client, both, or neither.
    fcmConfigured ? new FcmPushAdapter(config) : new ConsolePushAdapter('fcm'),
  ];
}

@Module({ imports: [ConfigModule] })
export class MessagingModule {
  static register(options: MessagingOptions = {}): DynamicModule {
    const optionsProvider: Provider = {
      provide: MESSAGING_OPTIONS,
      useValue: { defaultChannel: 'sms', ...options },
    };

    // A factory, not `useValue`. `register()` is evaluated while `app.module.ts`
    // is being required, and that import is hoisted above the `dotenv.config()`
    // at the top of `main.ts` — so reading `process.env` in this method sees
    // the image ENV or the shell, never a `backend/.env` value, and every
    // channel would silently resolve to its console fallback. Nest calls this
    // factory during `NestFactory.create`, by which point dotenv has run.
    const channelAdapters: Provider = {
      provide: CHANNEL_ADAPTERS,
      useFactory: (config: ConfigService): ChannelAdapter[] =>
        options.channels?.length ? options.channels : defaultAdapters(config),
      inject: [ConfigService],
    };

    const strategiesProvider: Provider = {
      provide: MESSAGE_STRATEGIES,
      useValue: options.strategies?.length
        ? options.strategies
        : [new OtpStrategy(), new PromotionStrategy(), new OrderStrategy()],
    };

    return {
      module: MessagingModule,
      global: true,
      // Single shared instance imported once in AppModule. Feature modules
      // (auth, order, inventory, push, subscription) must NOT call
      // `register()` again: every call adds another `MessageController`
      // registration and Fastify aborts the boot with
      // `FST_ERR_DUPLICATED_ROUTE` for `GET /messages`. Because this module
      // is global, its exported `MessagingService`/`MessageService` are
      // injectable everywhere without re-importing.
      imports: [CommonModule],
      providers: [
        optionsProvider,
        channelAdapters,
        strategiesProvider,
        MessagingService,
        MessageRepository,
        MessageService,
      ],
      controllers: [MessageController],
      exports: [MessagingService, MessageService],
    };
  }
}

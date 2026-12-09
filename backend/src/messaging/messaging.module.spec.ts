import { ConfigService } from '@nestjs/config';
import { ConsoleEmailAdapter } from './providers/console-email.adapter';
import { ConsoleSmsAdapter } from './providers/console-sms.adapter';
import { ConsolePushAdapter } from './providers/console-push.adapter';
import { MelipayamakSmsAdapter } from './providers/melipayamak-sms.adapter';
import { SmtpEmailAdapter } from './providers/smtp-email.adapter';
import { MessagingModule } from './messaging.module';
import { CHANNEL_ADAPTERS, MESSAGE_STRATEGIES, MessageStrategy } from './types';

/**
 * Pulls the `CHANNEL_ADAPTERS` factory out of the dynamic module and runs it
 * with a fake `ConfigService`. Going through the factory is the point: the
 * selection has to happen during Nest's bootstrap, because `register()` itself
 * runs before `dotenv.config()`.
 */
function adaptersFor(env: Record<string, string | undefined>) {
  const providers = MessagingModule.register().providers ?? [];
  const provider = providers.find(
    (p) => 'provide' in p && p.provide === CHANNEL_ADAPTERS,
  );
  if (!provider || !('useFactory' in provider) || !provider.useFactory) {
    throw new Error('CHANNEL_ADAPTERS is not provided by a factory');
  }
  const config = { get: (key: string) => env[key] } as unknown as ConfigService;
  return provider.useFactory(config, config) as { name: string }[];
}

describe('MessagingModule.register', () => {
  describe('channel adapter selection', () => {
    it('falls back to the console adapters when no vendor is configured', () => {
      const adapters = adaptersFor({});

      expect(adapters.map((a) => a.name).sort()).toEqual([
        'email',
        'push',
        'sms',
      ]);
      expect(adapters[0]).toBeInstanceOf(ConsoleEmailAdapter);
      expect(adapters[1]).toBeInstanceOf(ConsoleSmsAdapter);
      expect(adapters[2]).toBeInstanceOf(ConsolePushAdapter);
    });

    it('uses the SMTP adapter once a host is configured', () => {
      const adapters = adaptersFor({ SMTP_HOST: 'mail.avyd.ir' });

      expect(adapters[0]).toBeInstanceOf(SmtpEmailAdapter);
      // SMS is a separate decision: configuring email must not imply SMS.
      expect(adapters.find((a) => a.name === 'sms')).toBeInstanceOf(
        ConsoleSmsAdapter,
      );
    });

    it('uses the melipayamak adapter once all three SMS settings are present', () => {
      const adapters = adaptersFor({
        MELIPAYAMAK_USERNAME: 'user-1',
        MELIPAYAMAK_PASSWORD: 'pa55word',
        MELIPAYAMAK_SENDER: '50006500',
      });

      expect(adapters.find((a) => a.name === 'sms')).toBeInstanceOf(
        MelipayamakSmsAdapter,
      );
    });

    it('keeps the console SMS adapter while the sender line is still unset', () => {
      // The `from` line has no default, and a blank one is rejected by the
      // vendor with "invalid sender number", so a partial configuration must
      // not swap the adapter in.
      const adapters = adaptersFor({
        MELIPAYAMAK_USERNAME: 'user-1',
        MELIPAYAMAK_PASSWORD: 'pa55word',
      });

      expect(adapters.find((a) => a.name === 'sms')).toBeInstanceOf(
        ConsoleSmsAdapter,
      );
    });

    it('ignores a blank host rather than selecting the SMTP adapter', () => {
      const adapters = adaptersFor({ SMTP_HOST: '   ' });

      expect(adapters[0]).toBeInstanceOf(ConsoleEmailAdapter);
    });

    it('keeps console adapters in place of the real ones when SMTP is set but the SMS panel is not', () => {
      const adapters = adaptersFor({
        SMTP_HOST: 'mail.avyd.ir',
        MELIPAYAMAK_USERNAME: 'user-1',
        MELIPAYAMAK_PASSWORD: 'pa55word',
      });

      expect(adapters[0]).toBeInstanceOf(SmtpEmailAdapter);
      expect(adapters.find((a) => a.name === 'sms')).toBeInstanceOf(
        ConsoleSmsAdapter,
      );
    });
  });

  describe('message strategies', () => {
    it('registers the OTP, promotion and order strategies by default', () => {
      const providers = MessagingModule.register().providers ?? [];
      const provider = providers.find(
        (p) => 'provide' in p && p.provide === MESSAGE_STRATEGIES,
      );

      if (!provider || !('useValue' in provider)) {
        throw new Error('MESSAGE_STRATEGIES is not provided');
      }
      const strategies = provider.useValue as MessageStrategy[];
      expect(strategies.map((s) => s.kind)).toEqual([
        'otp',
        'promotion',
        'transactional',
      ]);
    });
  });
});

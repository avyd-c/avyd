import { Logger } from '@nestjs/common';
import { MessagingService } from './messaging.service';
import {
  ChannelAdapter,
  ChannelName,
  MessageKind,
  MessageStrategy,
  MessagingOptions,
} from './types';

type Adapter = ChannelAdapter & { send: jest.Mock };
type Strategy = MessageStrategy & { compile: jest.Mock };

function makeAdapter(name: ChannelName): Adapter {
  return {
    name,
    send: jest.fn().mockResolvedValue({ success: true }),
  } as unknown as Adapter;
}

function makeStrategy(kind: MessageKind): Strategy {
  return {
    kind,
    compile: jest.fn(() => ({ text: 'compiled' })),
  } as unknown as Strategy;
}

let errorSpy: jest.SpyInstance;
let debugSpy: jest.SpyInstance;

beforeEach(() => {
  errorSpy = jest
    .spyOn(Logger.prototype, 'error')
    .mockImplementation(() => undefined);
  debugSpy = jest
    .spyOn(Logger.prototype, 'debug')
    .mockImplementation(() => undefined);
});

afterEach(() => {
  errorSpy.mockRestore();
  debugSpy.mockRestore();
  jest.clearAllMocks();
});

interface SetupOpts {
  adapters?: Adapter[];
  strategies?: Strategy[];
  defaultChannel?: ChannelName;
}

function setup(opts: SetupOpts = {}) {
  const adapters = opts.adapters ?? [makeAdapter('sms')];
  const strategies = opts.strategies ?? [makeStrategy('otp')];
  const messagingOpts: MessagingOptions = {
    defaultChannel: opts.defaultChannel,
  };
  const service = new MessagingService(
    messagingOpts as never,
    adapters as never,
    strategies as never,
  );
  return { service, adapters, strategies };
}

const address = { to: '+989123456789' };

describe('MessagingService', () => {
  describe('send', () => {
    it('throws "No channel adapter registered" for an unregistered channel and never calls any adapter', async () => {
      const sms = makeAdapter('sms');
      const email = makeAdapter('email');
      const { service } = setup({
        adapters: [sms, email],
        strategies: [makeStrategy('otp')],
      });

      const failure = service.send({
        kind: 'otp',
        address,
        payload: {},
        channel: 'push',
      } as never);

      await expect(failure).rejects.toThrow(
        "No channel adapter registered for 'push'",
      );
      expect(sms.send).not.toHaveBeenCalled();
      expect(email.send).not.toHaveBeenCalled();
    });

    it('throws "No message strategy registered" for an unknown kind and sends nothing', async () => {
      const sms = makeAdapter('sms');
      const { service } = setup({
        adapters: [sms],
        strategies: [makeStrategy('otp')],
      });

      const failure = service.send({
        kind: 'promotion' as MessageKind,
        address,
        payload: {},
      } as never);

      await expect(failure).rejects.toThrow(
        "No message strategy registered for kind 'promotion'",
      );
      expect(sms.send).not.toHaveBeenCalled();
    });

    it('uses opts.defaultChannel when no channel is given', async () => {
      const sms = makeAdapter('sms');
      const email = makeAdapter('email');
      const { service } = setup({
        adapters: [sms, email],
        strategies: [makeStrategy('otp')],
        defaultChannel: 'email',
      });

      await service.send({ kind: 'otp', address, payload: {} } as never);

      expect(email.send).toHaveBeenCalled();
      expect(sms.send).not.toHaveBeenCalled();
    });

    it('falls back to "sms" when no defaultChannel is configured', async () => {
      const sms = makeAdapter('sms');
      const { service } = setup({
        adapters: [sms],
        strategies: [makeStrategy('otp')],
      });

      await service.send({ kind: 'otp', address, payload: {} } as never);

      expect(sms.send).toHaveBeenCalled();
    });

    it('lets an explicit channel override the default', async () => {
      const sms = makeAdapter('sms');
      const email = makeAdapter('email');
      const { service } = setup({
        adapters: [sms, email],
        strategies: [makeStrategy('otp')],
        defaultChannel: 'sms',
      });

      await service.send({
        kind: 'otp',
        address,
        payload: {},
        channel: 'email',
      } as never);

      expect(email.send).toHaveBeenCalled();
      expect(sms.send).not.toHaveBeenCalled();
    });

    it('delivers through only the matched adapter when two are registered', async () => {
      const sms = makeAdapter('sms');
      const email = makeAdapter('email');
      const { service } = setup({
        adapters: [sms, email],
        strategies: [makeStrategy('otp')],
      });

      await service.send({
        kind: 'otp',
        address,
        payload: {},
        channel: 'email',
      } as never);

      expect(email.send).toHaveBeenCalledTimes(1);
      expect(sms.send).not.toHaveBeenCalled();
    });

    it('logs the failure and returns the unsuccessful result when the adapter fails', async () => {
      const sms = makeAdapter('sms');
      sms.send.mockResolvedValue({
        success: false,
        error: { code: 'provider_down', message: 'nope' },
      });
      const { service } = setup({
        adapters: [sms],
        strategies: [makeStrategy('otp')],
      });

      const result = await service.send({
        kind: 'otp',
        address,
        payload: {},
      } as never);

      expect(result.success).toBe(false);
      expect(result.error?.code).toBe('provider_down');
      expect(errorSpy).toHaveBeenCalled();
    });

    it('passes idempotencyKey through to the adapter', async () => {
      const sms = makeAdapter('sms');
      const { service } = setup({
        adapters: [sms],
        strategies: [makeStrategy('otp')],
      });

      await service.send({
        kind: 'otp',
        address,
        payload: {},
        idempotencyKey: 'key-1',
      } as never);

      const calls = sms.send.mock.calls as unknown as Array<
        [unknown, unknown, { idempotencyKey?: string }]
      >;
      const options = calls[0][2];
      expect(options.idempotencyKey).toBe('key-1');
    });

    it('omits idempotencyKey when it is absent', async () => {
      const sms = makeAdapter('sms');
      const { service } = setup({
        adapters: [sms],
        strategies: [makeStrategy('otp')],
      });

      await service.send({ kind: 'otp', address, payload: {} } as never);

      const calls = sms.send.mock.calls as unknown as Array<
        [unknown, unknown, { idempotencyKey?: string }]
      >;
      const options = calls[0][2];
      expect(options.idempotencyKey).toBeUndefined();
    });

    it('compiles via the matched strategy before sending', async () => {
      const sms = makeAdapter('sms');
      const strategy = makeStrategy('otp');
      const { service } = setup({ adapters: [sms], strategies: [strategy] });

      await service.send({
        kind: 'otp',
        address,
        payload: { code: '123' },
      } as never);

      expect(strategy.compile).toHaveBeenCalled();
      expect(sms.send).toHaveBeenCalledWith(
        { text: 'compiled' },
        address,
        expect.any(Object),
      );
    });

    it('returns the successful result from the adapter', async () => {
      const sms = makeAdapter('sms');
      sms.send.mockResolvedValue({ success: true, providerMessageId: 'msg-1' });
      const { service } = setup({
        adapters: [sms],
        strategies: [makeStrategy('otp')],
      });

      const result = await service.send({
        kind: 'otp',
        address,
        payload: {},
      } as never);

      expect(result.success).toBe(true);
      expect(result.providerMessageId).toBe('msg-1');
      expect(errorSpy).not.toHaveBeenCalled();
    });
  });
});

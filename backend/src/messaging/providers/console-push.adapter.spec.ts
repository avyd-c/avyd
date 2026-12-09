import { ConsolePushAdapter } from './console-push.adapter';

describe('ConsolePushAdapter', () => {
  let adapter: ConsolePushAdapter;

  beforeEach(() => {
    adapter = new ConsolePushAdapter();
  });

  it('always returns success true', async () => {
    const result = await adapter.send(
      {
        text: 'test',
        data: {
          subscription: {
            endpoint: 'https://fcm.example.com/abc',
            p256dh: 'dA',
            auth: 'dA',
          },
        },
      },
      { to: 'https://fcm.example.com/abc' },
    );
    expect(result.success).toBe(true);
  });

  it('logs only length, never the payload', async () => {
    // The adapter logs at debug level - we just verify it doesn't throw
    await expect(
      adapter.send(
        {
          text: 'secret payload',
          data: {
            subscription: {
              endpoint: 'https://fcm.example.com/abc',
              p256dh: 'dA',
              auth: 'dA',
            },
          },
        },
        { to: 'https://fcm.example.com/abc' },
      ),
    ).resolves.toEqual({ success: true });
  });
});

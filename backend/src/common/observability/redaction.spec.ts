import {
  REDACTED,
  redactContext,
  redactText,
  serializeError,
  serializeRequest,
  serializeResponse,
} from './redaction';

describe('redactText', () => {
  it.each([
    ['local', '09121234567'],
    ['country code', '+989121234567'],
    ['international prefix', '00989121234567'],
    ['bare subscriber number', '9121234567'],
    ['grouped with dashes', '0912-345-6789'],
    ['grouped with country code', '+98 912 345 6789'],
    ['persian digits', '۰۹۱۲۳۴۵۶۷۸۹'],
    ['arabic-indic digits', '٠٩١٢٣٤٥٦٧٨٩'],
  ])('masks a %s mobile number', (_label, phone) => {
    const text = redactText(`contact ${phone} failed`);

    expect(text).not.toContain(phone);
    expect(text).toContain(REDACTED);
  });

  it('masks payment refs and tokens embedded in a url', () => {
    const text = redactText(
      '/pay?trackId=15966442233311&refId=REF-1&token=tok-1&amount=1000',
    );

    expect(text).not.toContain('15966442233311');
    expect(text).not.toContain('REF-1');
    expect(text).not.toContain('tok-1');
    // Non-sensitive parameters survive for debugging.
    expect(text).toContain('amount=1000');
  });

  it('leaves text without a secret untouched', () => {
    expect(redactText('order 42 not found')).toBe('order 42 not found');
  });
});

describe('redactContext', () => {
  it('masks every credential-bearing key at any depth', () => {
    const secrets = [
      'Bearer eyJhbGciOi',
      'access-cookie-value',
      'refresh-cookie-value',
      'set-cookie-value',
      'hunter2',
      '123456',
      'A000000000000000000000000000000000',
      '987654321',
    ];
    const redacted = redactContext({
      headers: {
        authorization: 'Bearer eyJhbGciOi',
        cookie:
          'accessToken=access-cookie-value; refreshToken=refresh-cookie-value',
        'set-cookie': ['accessToken=set-cookie-value; HttpOnly'],
      },
      body: {
        password: 'hunter2',
        otp: '123456',
        trackId: '15966442233311',
        refId: '987654321',
      },
    });

    const text = JSON.stringify(redacted);
    for (const secret of secrets) {
      expect(text).not.toContain(secret);
    }
    expect(text).toContain(REDACTED);
  });

  it('masks a phone number embedded in free text without a phone key', () => {
    const redacted = redactContext({
      message: 'OTP sent to 09121234567',
      note: 'kept',
    });

    expect(redacted).toEqual({
      message: `OTP sent to ${REDACTED}`,
      note: 'kept',
    });
  });

  it('keeps harmless context so an error can still be correlated', () => {
    const context = {
      requestId: 'req-1',
      method: 'GET',
      path: '/orders',
      status: 500,
      durationMs: 12,
    };

    expect(redactContext(context)).toEqual(context);
  });

  it('redacts inside arrays and Error values', () => {
    const redacted = redactContext([
      { password: 'hunter2' },
      new Error('failed for 09121234567'),
    ]);

    const text = JSON.stringify(redacted);
    expect(text).not.toContain('hunter2');
    expect(text).not.toContain('09121234567');
  });

  it('masks header-style x- keys too', () => {
    const redacted = redactContext({
      'x-api-key': 'key-1',
      'x-access-token': 'token-1',
      'x-refresh-token': 'token-2',
    });

    expect(redacted).toEqual({
      'x-api-key': REDACTED,
      'x-access-token': REDACTED,
      'x-refresh-token': REDACTED,
    });
  });

  it('truncates instead of recursing forever on a cyclic object', () => {
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;

    expect(JSON.stringify(redactContext(cyclic))).toContain('[TRUNCATED]');
  });
});

describe('serializeRequest', () => {
  it('never logs the query string', () => {
    const request = {
      method: 'GET',
      url: '/orders?phone=09121234567&trackId=15966442233311&refId=R1&token=secret',
      id: 'req-1',
    };

    expect(serializeRequest(request as never)).toEqual({
      method: 'GET',
      url: '/orders',
      id: 'req-1',
    });
  });

  it('keeps the path when there is no query string', () => {
    const request = { method: 'POST', url: '/auth/login', id: 'req-2' };

    expect(serializeRequest(request as never)).toEqual({
      method: 'POST',
      url: '/auth/login',
      id: 'req-2',
    });
  });
});

describe('serializeResponse', () => {
  it('keeps only the status code', () => {
    expect(serializeResponse({ statusCode: 503 })).toEqual({
      statusCode: 503,
    });
  });
});

describe('serializeError', () => {
  it('masks a phone number in the message and keeps the machine code', () => {
    const error = Object.assign(
      new Error('payment for 09121234567 was rejected'),
      { code: 'P2002' },
    );

    const serialized = serializeError(error);

    expect(serialized).toMatchObject({ type: 'Error', code: 'P2002' });
    expect(serialized.message).not.toContain('09121234567');
    expect(serialized.message).toContain(REDACTED);
  });

  it('omits the code when the error carries none', () => {
    expect(serializeError(new Error('boom'))).not.toHaveProperty('code');
  });

  it.each([42, null, undefined, 'boom'])(
    'serializes the non-Error value %p without throwing',
    (value) => {
      expect(serializeError(value)).toEqual({
        type: 'NonError',
        message: String(value),
        stack: '',
      });
    },
  );
});

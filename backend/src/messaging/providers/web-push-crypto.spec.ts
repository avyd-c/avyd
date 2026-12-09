import { createECDH } from 'crypto';
import {
  deriveIkm,
  deriveCek,
  deriveNonce,
  buildAad,
  encryptPayload,
  generateVapidJwt,
  base64urlToBuffer,
  bufferToBase64url,
} from './web-push-crypto';

describe('web-push-crypto', () => {
  // Generate valid P-256 key pairs for testing
  const uaEcdh = createECDH('prime256v1');
  uaEcdh.generateKeys();
  const uaPublic = uaEcdh.getPublicKey();

  const asEcdh = createECDH('prime256v1');
  asEcdh.generateKeys();
  const asPublic = asEcdh.getPublicKey();
  const asPrivate = asEcdh.getPrivateKey();

  const authSecret = Buffer.alloc(16);

  describe('base64urlToBuffer / bufferToBase64url', () => {
    it('round-trips correctly', () => {
      const original = Buffer.from('test data for base64url');
      const encoded = bufferToBase64url(original);
      const decoded = base64urlToBuffer(encoded);
      expect(decoded).toEqual(original);
    });

    it('handles strings without padding', () => {
      const encoded = 'dGVzdA'; // 'test' without padding
      const decoded = base64urlToBuffer(encoded);
      expect(decoded.toString()).toBe('test');
    });
  });

  describe('deriveIkm', () => {
    it('returns 32-byte buffer', () => {
      const sharedSecret = Buffer.alloc(32);
      const ikm = deriveIkm(sharedSecret, authSecret, uaPublic, asPublic);
      expect(ikm).toBeInstanceOf(Buffer);
      expect(ikm.length).toBe(32);
    });

    it('different inputs produce different outputs', () => {
      const sharedSecret1 = Buffer.alloc(32);
      sharedSecret1[0] = 1;
      const sharedSecret2 = Buffer.alloc(32);
      sharedSecret2[0] = 2;

      const ikm1 = deriveIkm(sharedSecret1, authSecret, uaPublic, asPublic);
      const ikm2 = deriveIkm(sharedSecret2, authSecret, uaPublic, asPublic);
      expect(ikm1).not.toEqual(ikm2);
    });
  });

  describe('deriveCek', () => {
    it('returns 16-byte buffer', () => {
      const ikm = Buffer.alloc(32);
      const cek = deriveCek(ikm, authSecret);
      expect(cek).toBeInstanceOf(Buffer);
      expect(cek.length).toBe(16);
    });
  });

  describe('deriveNonce', () => {
    it('returns 12-byte buffer', () => {
      const ikm = Buffer.alloc(32);
      const nonce = deriveNonce(ikm, authSecret);
      expect(nonce).toBeInstanceOf(Buffer);
      expect(nonce.length).toBe(12);
    });
  });

  describe('buildAad', () => {
    it('returns 16+4+1+65 = 86 bytes', () => {
      const aad = buildAad(asPublic);
      expect(aad.length).toBe(86);
    });

    it('prefix is 16 zeros + 4 zeros + 1 zero', () => {
      const aad = buildAad(asPublic);
      expect(aad.subarray(0, 21)).toEqual(Buffer.alloc(21));
    });

    it('suffix is asPublic', () => {
      const aad = buildAad(asPublic);
      expect(aad.subarray(21)).toEqual(asPublic);
    });
  });

  describe('encryptPayload', () => {
    it('returns ciphertext and salt', () => {
      const result = encryptPayload(
        'hello world',
        uaPublic,
        authSecret,
        asPrivate,
        asPublic,
      );
      expect(result).toHaveProperty('ciphertext');
      expect(result).toHaveProperty('salt');
      expect(result.ciphertext).toBeInstanceOf(Buffer);
      expect(result.salt).toBeInstanceOf(Buffer);
      expect(result.salt.length).toBe(16);
    });

    it('ciphertext contains salt + encrypted + authTag', () => {
      const result = encryptPayload(
        'hello world',
        uaPublic,
        authSecret,
        asPrivate,
        asPublic,
      );
      // Minimum: salt(16) + 1 byte ciphertext + 16 byte authTag = 33 bytes
      expect(result.ciphertext.length).toBeGreaterThanOrEqual(33);
    });
  });

  describe('generateVapidJwt', () => {
    /* eslint-disable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
    it('produces a JWT with three parts', () => {
      const jwt = generateVapidJwt(
        asPrivate,
        asPublic,
        'https://fcm.googleapis.com/fcm/send/abc123',
        'mailto:test@example.com',
        43200,
      );
      const parts = jwt.split('.');
      expect(parts.length).toBe(3);
      expect(parts[0].length).toBeGreaterThan(0);
      expect(parts[1].length).toBeGreaterThan(0);
      expect(parts[2].length).toBeGreaterThan(0);
    });

    it('header decodes to correct values', () => {
      const jwt = generateVapidJwt(
        asPrivate,
        asPublic,
        'https://fcm.googleapis.com/fcm/send/abc123',
        'mailto:test@example.com',
        43200,
      );
      const header = JSON.parse(
        Buffer.from(jwt.split('.')[0], 'base64url').toString(),
      );
      expect(header.typ).toBe('JWT');
      expect(header.alg).toBe('ES256');
    });

    it('payload contains aud, exp, sub', () => {
      const jwt = generateVapidJwt(
        asPrivate,
        asPublic,
        'https://fcm.googleapis.com/fcm/send/abc123',
        'mailto:test@example.com',
        43200,
      );
      const payload = JSON.parse(
        Buffer.from(jwt.split('.')[1], 'base64url').toString(),
      );
      expect(payload.aud).toBe('https://fcm.googleapis.com');
      expect(payload.sub).toBe('mailto:test@example.com');
      expect(payload.exp).toBeGreaterThan(Math.floor(Date.now() / 1000));
    });

    it('different endpoints produce different aud', () => {
      const jwt1 = generateVapidJwt(
        asPrivate,
        asPublic,
        'https://fcm.googleapis.com/fcm/send/abc123',
        'mailto:test@example.com',
        43200,
      );
      const jwt2 = generateVapidJwt(
        asPrivate,
        asPublic,
        'https://updates.push.services.mozilla.com/wpush/abc123',
        'mailto:test@example.com',
        43200,
      );
      const payload1 = JSON.parse(
        Buffer.from(jwt1.split('.')[1], 'base64url').toString(),
      );
      const payload2 = JSON.parse(
        Buffer.from(jwt2.split('.')[1], 'base64url').toString(),
      );
      expect(payload1.aud).not.toBe(payload2.aud);
    });
  });
  /* eslint-enable @typescript-eslint/no-unsafe-assignment, @typescript-eslint/no-unsafe-member-access */
});

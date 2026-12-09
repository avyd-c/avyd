import { maskEmail, maskPhone } from './mask';

describe('mask', () => {
  describe('maskPhone', () => {
    it('keeps the last four characters and nothing else', () => {
      // 13 characters, 4 kept, so 9 stars stand in for the rest.
      expect(maskPhone('+989123456789')).toBe('*********6789');
    });

    it('masks a value shorter than the kept tail whole', () => {
      // Masking needs 4 characters of slack; a 3-digit value has none, so
      // `tail` is empty and every character becomes a star.
      expect(maskPhone('123')).toBe('***');
    });

    it('masks a value of exactly four characters whole', () => {
      // The tail is only kept when there is *more* than 4 characters, so a
      // 4-character value has no slack and is masked entirely.
      expect(maskPhone('6789')).toBe('****');
    });

    it('returns an empty string for a missing recipient', () => {
      expect(maskPhone('')).toBe('');
      // `Address.to` is typed `to: string`, so the guard is belt-and-braces:
      // a runtime `undefined` must still not reach the log.
      expect(maskPhone(undefined as never)).toBe('');
    });
  });

  describe('maskEmail', () => {
    it('keeps the first character of the local part and the whole domain', () => {
      // Local part is 4 characters, 1 kept, so 3 stars stand in for the rest.
      // The domain keeps its leading `@` so the value still reads as an address.
      expect(maskEmail('user@example.com')).toBe('u***@example.com');
    });

    it('keeps a multi-level domain whole so an operator still sees the tenant', () => {
      expect(maskEmail('first.last@mail.example.co.uk')).toBe(
        'f*********@mail.example.co.uk',
      );
    });

    it('masks a local part of one character without dropping the domain', () => {
      // A single-character local part has nothing left to mask: 1 kept minus
      // 1 kept is 0 stars. The domain is still an operator-useful signal.
      expect(maskEmail('u@example.com')).toBe('u@example.com');
    });

    it('falls back to phone masking when there is no @ to split on', () => {
      // 10 characters, tail 'mail', so 6 stars.
      expect(maskEmail('notanemail')).toBe('******mail');
    });

    it('falls back to phone masking for a leading @ with no local part', () => {
      // `lastIndexOf('@') === 0`, so there is no local part to keep — mask it as
      // a phone instead, rather than passing a half-address through.
      expect(maskEmail('@example.com')).toBe('********.com');
    });

    it('splits an unquoted local part at the last @ so the address cannot survive whole', () => {
      // An unquoted local part is legal in RFC 5322. Splitting at the *first*
      // `@` would read this as local `a` + domain `@b@example.com` and hand the
      // entire address back unmasked — the exact leak this helper exists to
      // prevent. Splitting at the last `@` gives local `a@b` (3 characters, 1
      // kept, so 2 stars).
      expect(maskEmail('a@b@example.com')).toBe('a**@example.com');
    });

    it('returns an empty string for a missing recipient', () => {
      expect(maskEmail('')).toBe('');
      expect(maskEmail(undefined as never)).toBe('');
    });
  });
});

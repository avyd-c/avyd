// Keeps the last four characters so an operator can correlate a delivery with
// a support ticket, and nothing else. A full phone number is personal data and
// an OTP in a log is a credential (issue #31).
export function maskPhone(to: string): string {
  // `Address.to` is typed `to: string`, so the guard is belt-and-braces: a
  // short or missing value must not fall through unmasked.
  if (!to) return '';
  const tail = to.length > 4 ? to.slice(-4) : '';
  return `${'*'.repeat(Math.max(to.length - tail.length, 0))}${tail}`;
}

// Keeps the first character of the local part and the whole domain, so an
// operator can still tell which tenant/domain a delivery went to. Never keeps
// more than one character of the local part.
export function maskEmail(to: string): string {
  if (!to) return '';
  // `at <= 0` covers both "no @" and a leading "@" with no local part: a value
  // that is not shaped like an address must not survive unmasked, so it falls
  // back to the phone rule rather than being logged verbatim.
  //
  // `lastIndexOf`, not `indexOf`: an unquoted local part is legal in RFC 5322
  // ("a@b@example.com"), and splitting at the *first* `@` would read it as
  // local `a` + domain `@b@example.com`, handing the whole address back
  // unmasked. The domain is the last `@`-delimited atom, so split there.
  const at = to.lastIndexOf('@');
  if (at <= 0) return maskPhone(to);

  const local = to.slice(0, at);
  // From the split `@` onwards, so the domain keeps its leading `@` and the
  // result still reads as an address.
  const domain = to.slice(at);
  const head = local.slice(0, 1);
  // 1 kept out of `local.length`, clamped at 0 so a one-character local part
  // adds no stars rather than a negative repeat.
  return `${head}${'*'.repeat(Math.max(local.length - head.length, 0))}${domain}`;
}

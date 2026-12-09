import {
  HttpException,
  Injectable,
  Logger,
  ServiceUnavailableException,
} from '@nestjs/common';

// The free MyMemory endpoint: no key, no account, no env var. An endpoint that
// only works once someone remembers to configure a vendor key is an endpoint
// nobody gets.
const MYMEMORY_ENDPOINT = 'https://api.mymemory.translated.net/get';

// A hung upstream must not pin the translate request open until the client
// gives up. The call sits on a user-visible button, so five seconds is long
// enough for the vendor's slowest answer and short enough that a stuck socket
// reads as "try again" rather than a hung form.
const REQUEST_TIMEOUT_MS = 5000;

// `err.name` or its own machine code (`ECONNRESET`, `ETIMEDOUT`), never
// `err.message`: that is free text which can quote the request, and the
// request carries the menu content being translated.
function fetchReason(err: unknown): string {
  if (!(err instanceof Error)) return 'unknown_error';
  const code = (err as { code?: unknown }).code;
  const own = typeof code === 'string' && code.length > 0 ? code : err.name;
  return own.slice(0, 32);
}

// `responseStatus` is a number in most answers and a string in some, so one
// spelling must not be able to turn a 429 into a 200.
function statusOf(raw: unknown): number | null {
  if (typeof raw !== 'number' && typeof raw !== 'string') return null;
  const parsed = Number(raw);
  return Number.isInteger(parsed) ? parsed : null;
}

/** The parts of a MyMemory answer this provider reads. */
interface MyMemoryReply {
  responseStatus?: unknown;
  responseDetails?: unknown;
  quotaFinished?: unknown;
  responseData?: { translatedText?: unknown };
}

/**
 * The answer narrowed to what it is read for. A body that is not an object at
 * all is not an error worth reporting on its own: the payload check below
 * rejects it like any other answer with no translation in it.
 */
function readReply(body: unknown): MyMemoryReply {
  if (typeof body !== 'object' || body === null) return {};
  return body as MyMemoryReply;
}

@Injectable()
export class MyMemoryTranslationProvider {
  private readonly logger = new Logger(MyMemoryTranslationProvider.name);

  /**
   * One translation, or a `ServiceUnavailableException` carrying the bare i18n
   * key the exception filter turns into a sentence.
   *
   * The two failures are deliberately different keys: a spent daily quota is
   * "come back later", while an unreachable or unhelpful vendor is "the
   * service is down". Collapsing both into one would tell a user to wait for a
   * translation that is never coming.
   */
  async translate(text: string, from: string, to: string): Promise<string> {
    try {
      const response = await fetch(this.endpoint(text, from, to), {
        signal: AbortSignal.timeout(REQUEST_TIMEOUT_MS),
      });

      // Read before `ok`: a 429 is an answer about the quota, not a broken
      // upstream, and the `ok` test would flatten it into "unavailable".
      if (response.status === 429) {
        this.logger.warn(`[translate] from=${from} to=${to} code=rate_limited`);
        throw new ServiceUnavailableException('menu.translate_rate_limited');
      }
      if (!response.ok) {
        throw this.unavailable(from, to, `http_${response.status}`);
      }

      return this.readTranslation(await response.json(), text, from, to);
    } catch (err) {
      // The 503s thrown above carry their own key and leave as they are.
      // Everything else — DNS, TLS, a refused socket, a reset, the abort
      // timeout, an HTML page where JSON was promised — is indistinguishable
      // from the outside and reads the same to the caller.
      if (err instanceof HttpException) throw err;
      throw this.unavailable(from, to, fetchReason(err));
    }
  }

  /**
   * `URLSearchParams` owns the percent-encoding: the text is Persian and must
   * leave as UTF-8 query parameters, which a hand-rolled string join gets
   * subtly wrong.
   */
  private endpoint(text: string, from: string, to: string): string {
    const params = new URLSearchParams({ q: text, langpair: `${from}|${to}` });
    return `${MYMEMORY_ENDPOINT}?${params.toString()}`;
  }

  private readTranslation(
    body: unknown,
    source: string,
    from: string,
    to: string,
  ): string {
    const reply = readReply(body);

    // A spent daily quota arrives three ways — the upstream status, a
    // `responseStatus` inside a 200 body, and an explicit `quotaFinished`
    // flag — and all three are "wait", so all three are read before the
    // payload is trusted.
    if (statusOf(reply.responseStatus) === 429 || this.quotaSpent(reply)) {
      this.logger.warn(`[translate] from=${from} to=${to} code=rate_limited`);
      throw new ServiceUnavailableException('menu.translate_rate_limited');
    }

    const translated = reply.responseData?.translatedText;
    if (typeof translated !== 'string' || translated.trim() === '') {
      throw this.unavailable(from, to, 'no_translation');
    }
    // The vendor echoes the source back when it has nothing to offer: a proper
    // noun, a number, a word outside its memory. Writing that into the target
    // field would be a silent lie dressed as a success, so it is refused like
    // any other unusable answer.
    if (translated.trim() === source.trim()) {
      throw this.unavailable(from, to, 'identical_to_source');
    }

    return translated.trim();
  }

  private quotaSpent(reply: MyMemoryReply): boolean {
    // The vendor flags it as a field...
    if (reply.quotaFinished === true) return true;
    // ...and some answers only say so in prose, which is free text and
    // therefore only ever matched against the one marker the vendor prints.
    return (
      typeof reply.responseDetails === 'string' &&
      reply.responseDetails.includes('quotaFinished')
    );
  }

  // Only machine codes are logged: never the text, which is menu content, and
  // never the vendor's own wording, which can quote the request back.
  private unavailable(
    from: string,
    to: string,
    reason: string,
  ): ServiceUnavailableException {
    this.logger.warn(`[translate] from=${from} to=${to} reason=${reason}`);
    return new ServiceUnavailableException('menu.translate_unavailable');
  }
}

import { Hono } from 'hono';
import { rateLimit } from '../middleware/rate-limit';

const WEB3FORMS_ENDPOINT = process.env.WEB3FORMS_ENDPOINT ?? 'https://api.web3forms.com/submit';
const TIMEOUT_MS = 10_000;
const MAX_RESPONSE_BODY = 4096;

const webhookRoutes = new Hono();

webhookRoutes.use('/*', rateLimit({ windowMs: 60_000, max: 10 }));

const ALLOWED_FIELDS = new Set([
  'Name',
  'Email',
  'Phone number',
  'Soap Shape',
  'Order Details',
  'Total items',
  'Subtotal',
  'Discount',
  'Final Total',
  'order_id',
  'subject',
  'from_name',
  'replyto',
  'message',
  'submission_timestamp',
]);

function sanitizeString(value: unknown, max: number): string {
  if (typeof value !== 'string') return '';
  return value.replace(/[\r\n\t\0\v\f]/g, ' ').slice(0, max);
}

// ISO-8601 datetime with required date+time. Lenient `Date.parse` accepts
// partial strings ("2024", "+1 day") that we don't want to forward.
const ISO_8601_REGEX = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}(?::\d{2}(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/;

function sanitizeUpstreamMessage(raw: string): string {
  return (
    raw
      // Defang Web3Forms' "Access Key" and friends in any case/format the
      // upstream might echo them. The `=` / `:` / `:` / space separators
      // cover `access_key=...`, `"access_key": ...`, `access-key: ...`,
      // and `access_key : ...`. The `\b` boundaries stop a key shape
      // inside a longer token (e.g. a URL slug) from being redacted.
      .replace(/\baccess[-_]?key\b["'\s:=]+[^"'\s,}&<]+/gi, 'access_key=[redacted]')
      // Same treatment for the Web3Forms "secret" field, which has
      // historically appeared in some error payloads.
      .replace(/\bsecret\b["'\s:=]+[^"'\s,}&<]+/gi, 'secret=[redacted]')
      .replace(/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g, '[email]')
      .slice(0, 200)
  );
}

function sanitizeField(key: string, value: unknown): string | number | undefined {
  const max = key === 'message' || key === 'Order Details' ? 4000 : 200;
  if (key === 'Total items') {
    const n = Number(value);
    return Number.isInteger(n) && n >= 0 ? n : undefined;
  }
  if (key === 'submission_timestamp') {
    // Reject anything that isn't a strict ISO-8601 datetime so an
    // attacker can't smuggle a hand-crafted header into the email body.
    // `Date.parse` is too permissive (it accepts "2024", "+1 day", etc.),
    // so we require the ISO-8601 regex shape AND a finite parse result.
    if (typeof value !== 'string') return undefined;
    if (!ISO_8601_REGEX.test(value)) return undefined;
    const t = Date.parse(value);
    if (!Number.isFinite(t)) return undefined;
    return new Date(t).toISOString();
  }
  if (typeof value === 'number' && Number.isFinite(value)) {
    return value;
  }
  if (typeof value === 'string') return sanitizeString(value, max);
  return undefined;
}

webhookRoutes.post('/submit', async (c) => {
  const accessKey = process.env.WEB3FORMS_ACCESS_KEY;
  if (!accessKey) {
    console.error('[webhook-submit] WEB3FORMS_ACCESS_KEY is not configured');
    return c.json({ error: 'Order notifications are temporarily unavailable' }, 503);
  }

  let body: Record<string, unknown>;
  try {
    const raw: unknown = await c.req.json();
    if (typeof raw !== 'object' || raw === null) {
      return c.json({ error: 'Invalid JSON body' }, 400);
    }
    body = raw as Record<string, unknown>;
  } catch {
    return c.json({ error: 'Invalid JSON body' }, 400);
  }

  // Whitelist and sanitize every field so the client cannot inject
  // arbitrary keys (some of which Web3Forms treats as config) and so
  // CRLF / oversize values can't reach the downstream email provider.
  const payload: Record<string, string | number> = { access_key: accessKey };
  for (const [key, value] of Object.entries(body)) {
    if (!ALLOWED_FIELDS.has(key)) continue;
    const clean = sanitizeField(key, value);
    if (clean !== undefined) payload[key] = clean;
  }

  const controller = new AbortController();
  const timeoutId = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const response = await fetch(WEB3FORMS_ENDPOINT, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

    let parsed: { success?: boolean; message?: string } = {};
    try {
      const text = await response.text();
      if (text.length > 0 && text.length < MAX_RESPONSE_BODY) {
        parsed = JSON.parse(text) as typeof parsed;
      }
    } catch {
      // Non-JSON; fall through to status-based result.
    }

    if (!response.ok || !parsed.success) {
      // 502 Bad Gateway is the right code regardless of which side
      // rejected the call: the client request was valid, but the
      // upstream email provider either returned a non-2xx or a
      // success=false payload.
      return c.json(
        {
          success: false,
          error: sanitizeUpstreamMessage(
            parsed.message || `Webhook returned status ${response.status}`,
          ),
        },
        502,
      );
    }

    return c.json({ success: true });
  } catch (err) {
    // Sanitize the error before echoing it to the client — fetch's
    // TypeError can include the full URL (with internal hostnames /
    // ports) of the upstream, and a future refactor that swaps the
    // endpoint for an internal service would silently leak infra
    // topology. Map the known shapes to safe messages and fall through
    // to a generic line for anything else.
    const errName = err instanceof Error ? err.name : '';
    const errMessage = err instanceof Error ? err.message : 'Unknown error';
    let safeMessage: string;
    if (errName === 'AbortError') {
      safeMessage = 'Webhook request timed out';
    } else if (/failed to fetch|networkerror|fetch failed/i.test(errMessage)) {
      safeMessage = 'Webhook endpoint is unreachable';
    } else {
      safeMessage = 'Webhook proxy failed';
    }
    // Full detail stays in the server log for ops, but the client only
    // sees the sanitized message.
    console.error('[webhook-submit] fetch error:', err);
    return c.json({ success: false, error: safeMessage }, 502);
  } finally {
    clearTimeout(timeoutId);
  }
});

export default webhookRoutes;

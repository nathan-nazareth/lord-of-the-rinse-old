import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { signAdminToken, verifyAdminToken } from './auth-token';

const SECRET = 'test-secret-do-not-use-in-prod-must-be-32-chars';

beforeEach(() => {
  process.env.ADMIN_TOKEN_SECRET = SECRET;
});

afterEach(() => {
  delete process.env.ADMIN_TOKEN_SECRET;
});

describe('signAdminToken / verifyAdminToken', () => {
  it('round-trips a signed token', () => {
    const payload = verifyAdminToken(signAdminToken());
    expect(payload).toEqual({
      sub: 'admin',
      iat: expect.any(Number),
      exp: expect.any(Number),
    });
    expect(payload?.sub).toBe('admin');
    expect(payload ? payload.exp - payload.iat : 0).toBe(1000 * 60 * 60 * 8);
  });

  it('signs a custom subject', () => {
    expect(verifyAdminToken(signAdminToken('operator'))?.sub).toBe('operator');
  });

  it('rejects a token signed with a different secret', () => {
    const token = signAdminToken();
    process.env.ADMIN_TOKEN_SECRET = 'another-secret-do-not-use-in-prod-must-be-32';
    expect(verifyAdminToken(token)).toBeNull();
  });

  it('rejects a tampered payload', () => {
    const token = signAdminToken();
    const [header, , sig] = token.split('.');
    const forgedBody = Buffer.from(
      JSON.stringify({ sub: 'admin', iat: Date.now(), exp: Date.now() + 99_000_000 }),
    ).toString('base64url');
    expect(verifyAdminToken(`${header}.${forgedBody}.${sig}`)).toBeNull();
  });

  it('rejects a tampered signature', () => {
    const token = signAdminToken();
    const [header, body] = token.split('.');
    const badSig = Buffer.from('not-a-real-signature-at-all-16').toString('base64url');
    expect(verifyAdminToken(`${header}.${body}.${badSig}`)).toBeNull();
  });

  it('rejects tokens with the wrong number of segments', () => {
    expect(verifyAdminToken('')).toBeNull();
    expect(verifyAdminToken('not-a-token')).toBeNull();
    expect(verifyAdminToken('a.b.c.d')).toBeNull();
    expect(verifyAdminToken('..')).toBeNull();
  });

  it('rejects an expired token beyond the clock skew', () => {
    const [, , sig] = signAdminToken().split('.');
    const expired = Buffer.from(
      JSON.stringify({ sub: 'admin', iat: Date.now() - 9_000_000, exp: Date.now() - 8_000_000 }),
    ).toString('base64url');
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'ADMIN' })).toString(
      'base64url',
    );
    expect(verifyAdminToken(`${header}.${expired}.${sig}`)).toBeNull();
  });

  it('rejects a token issued in the future beyond the clock skew', () => {
    const token = signAdminToken();
    const [, , sig] = token.split('.');
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'ADMIN' })).toString(
      'base64url',
    );
    const future = Buffer.from(
      JSON.stringify({ sub: 'admin', iat: Date.now() + 1_000_000, exp: Date.now() + 2_000_000 }),
    ).toString('base64url');
    expect(verifyAdminToken(`${header}.${future}.${sig}`)).toBeNull();
  });

  it('rejects payloads that violate the contract fields', () => {
    const header = Buffer.from(JSON.stringify({ alg: 'HS256', typ: 'ADMIN' })).toString(
      'base64url',
    );
    const sign = (payload: unknown): string => {
      const body = Buffer.from(JSON.stringify(payload)).toString('base64url');
      const { createHmac } = require('node:crypto') as typeof import('node:crypto');
      const sig = createHmac('sha256', SECRET).update(`${header}.${body}`).digest('base64url');
      return `${header}.${body}.${sig}`;
    };
    const now = Date.now();
    expect(verifyAdminToken(sign({ iat: now, exp: now + 1000 }))).toBeNull();
    expect(verifyAdminToken(sign({ sub: '', iat: now, exp: now + 1000 }))).toBeNull();
    expect(verifyAdminToken(sign({ sub: 'x'.repeat(129), iat: now, exp: now + 1000 }))).toBeNull();
    expect(verifyAdminToken(sign({ sub: 'admin', iat: 'now', exp: now + 1000 }))).toBeNull();
    expect(verifyAdminToken(sign({ sub: 'admin', iat: now, exp: 'later' }))).toBeNull();
    expect(
      verifyAdminToken(`${header}.${Buffer.from('not json').toString('base64url')}.sig`),
    ).toBeNull();
  });
});

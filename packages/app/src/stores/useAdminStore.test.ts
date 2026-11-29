import { beforeEach, describe, expect, it, vi } from 'vitest';
import { createJSONStorage } from 'zustand/middleware';
import { useAdminStore } from '@/stores/useAdminStore';
import { MockLocalStorage } from '@/test-utils/mock-local-storage';

describe('useAdminStore', () => {
  let mockStorage: MockLocalStorage;

  beforeEach(() => {
    mockStorage = new MockLocalStorage();
    vi.stubGlobal('sessionStorage', mockStorage);
    useAdminStore.persist.setOptions({ storage: createJSONStorage(() => mockStorage) });
    useAdminStore.persist.clearStorage();
    useAdminStore.setState({ isAuthenticated: false, authToken: null, tokenExpiresAt: null });
  });

  it('starts unauthenticated', () => {
    const store = useAdminStore.getState();

    expect(store.isAuthenticated).toBe(false);
    expect(store.authToken).toBeNull();
    expect(store.tokenExpiresAt).toBeNull();
    expect(store.isTokenExpired()).toBe(false);
  });

  it('keeps the token and the expiry it was given', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));

    useAdminStore.getState().setAuth('a-token', 3600);

    const store = useAdminStore.getState();
    expect(store.isAuthenticated).toBe(true);
    expect(store.authToken).toBe('a-token');
    expect(store.tokenExpiresAt).toBe(new Date('2026-01-01T01:00:00Z').getTime());
    expect(store.isTokenExpired()).toBe(false);

    vi.useRealTimers();
  });

  it('reports the token as expired once the time is up', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-01-01T00:00:00Z'));
    useAdminStore.getState().setAuth('a-token', 60);

    vi.setSystemTime(new Date('2026-01-01T00:02:00Z'));
    expect(useAdminStore.getState().isTokenExpired()).toBe(true);

    vi.useRealTimers();
  });

  it('never expires a token that was stored without an expiry', () => {
    useAdminStore.getState().setAuth('a-token');

    const store = useAdminStore.getState();
    expect(store.tokenExpiresAt).toBeNull();
    expect(store.isTokenExpired()).toBe(false);
  });

  it('forgets the token on clearAuth', () => {
    useAdminStore.getState().setAuth('a-token', 3600);

    useAdminStore.getState().clearAuth();

    const store = useAdminStore.getState();
    expect(store.isAuthenticated).toBe(false);
    expect(store.authToken).toBeNull();
    expect(store.tokenExpiresAt).toBeNull();
  });
});

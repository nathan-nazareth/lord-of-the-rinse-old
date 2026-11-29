import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  setAuth: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@tanstack/react-router', () => ({
  useNavigate: () => mocks.navigate,
}));

vi.mock('@/stores/useAdminStore', () => ({
  useAdminStore: (selector: (state: { setAuth: typeof mocks.setAuth }) => unknown) =>
    selector({ setAuth: mocks.setAuth }),
}));

import { LoginForm } from './LoginForm';

const jsonResponse = (status: number, body: unknown) => ({
  status,
  ok: status >= 200 && status < 300,
  json: async () => body,
});

describe('Admin login form', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    mocks.setAuth.mockReset();
    mocks.navigate.mockReset();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  it('asks for the password', () => {
    render(<LoginForm />);

    expect(screen.getByLabelText(/password/i)).toBeDefined();
    expect(screen.getByRole('button', { name: /sign in|login/i })).toBeDefined();
  });

  it('stores the token and opens the product list on a good password', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { token: 'a-token', expiresIn: 3600 }));

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), {
      target: { value: 'correct horse battery' },
    });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    await waitFor(() => {
      expect(mocks.setAuth).toHaveBeenCalledWith('a-token', 3600);
    });
    expect(mocks.navigate).toHaveBeenCalledWith({ to: '/admin/products' });
    expect(fetchMock).toHaveBeenCalledWith(
      expect.stringContaining('/api/admin/auth/login'),
      expect.objectContaining({
        method: 'POST',
        body: JSON.stringify({ password: 'correct horse battery' }),
      }),
    );
  });

  it('reports a wrong password', async () => {
    fetchMock.mockResolvedValue(jsonResponse(401, { error: 'Invalid password' }));

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    expect(await screen.findByText('Invalid password')).toBeDefined();
    expect(mocks.setAuth).not.toHaveBeenCalled();
    expect(mocks.navigate).not.toHaveBeenCalled();
  });

  it('reports a rate limited login', async () => {
    fetchMock.mockResolvedValue(jsonResponse(429, { error: 'Too many requests' }));

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    expect(
      await screen.findByText('Too many attempts. Please wait a minute and try again.'),
    ).toBeDefined();
    expect(mocks.setAuth).not.toHaveBeenCalled();
  });

  it('reports a server error', async () => {
    fetchMock.mockResolvedValue(jsonResponse(500, { error: 'Internal server error' }));

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    expect(await screen.findByText('Login failed. Please try again.')).toBeDefined();
    expect(mocks.setAuth).not.toHaveBeenCalled();
  });

  it('reports a broken response', async () => {
    fetchMock.mockResolvedValue({
      status: 200,
      ok: true,
      json: async () => {
        throw new Error('not json');
      },
    });

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    expect(await screen.findByText('Server returned an invalid response')).toBeDefined();
    expect(mocks.setAuth).not.toHaveBeenCalled();
  });

  it('reports a response without a token', async () => {
    fetchMock.mockResolvedValue(jsonResponse(200, { expiresIn: 3600 }));

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    expect(await screen.findByText('Server returned an invalid response')).toBeDefined();
    expect(mocks.setAuth).not.toHaveBeenCalled();
  });

  it('reports a network failure', async () => {
    fetchMock.mockRejectedValue(new Error('offline'));

    render(<LoginForm />);
    fireEvent.change(screen.getByLabelText(/password/i), { target: { value: 'wrong' } });
    fireEvent.click(screen.getByRole('button', { name: /sign in|login/i }));

    expect(await screen.findByText('Network error. Please try again.')).toBeDefined();
    expect(mocks.setAuth).not.toHaveBeenCalled();
  });
});

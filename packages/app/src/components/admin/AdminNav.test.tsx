import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

vi.mock('@tanstack/react-router', () => ({
  Link: (props: { to: string; children?: React.ReactNode }) => (
    <a href={props.to} data-testid={`nav-${props.to}`}>
      {props.children}
    </a>
  ),
}));

import { AdminNav } from './AdminNav';

describe('AdminNav', () => {
  it('links every admin section under a labelled nav', () => {
    render(<AdminNav />);
    expect(screen.getByRole('navigation', { name: 'Admin sections' })).toBeTruthy();
    for (const to of ['/admin/products', '/admin/orders', '/admin/discounts', '/admin/options']) {
      expect(screen.getByTestId(`nav-${to}`)).toBeTruthy();
    }
  });
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';
import { OrderStatusBadge } from './OrderStatusBadge';

describe('OrderStatusBadge', () => {
  it('renders each known status with its text', () => {
    for (const status of ['new', 'processing', 'fulfilled', 'cancelled'] as const) {
      render(<OrderStatusBadge status={status} />);
      expect(screen.getByText(status)).toBeTruthy();
    }
  });
});

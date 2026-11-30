import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import ConfirmationPage from './ConfirmationPage';

describe('ConfirmationPage', () => {
  it('shows the reference, the charged total and the item count', () => {
    render(
      <ConfirmationPage
        itemCount={3}
        orderReference="LOR-20260530-0007"
        total="37.50"
        currency="INR"
        onContinue={() => {}}
      />,
    );
    expect(screen.getByText('Ref: LOR-20260530-0007')).toBeTruthy();
    expect(screen.getByText(/Total paid:\s*₹\s*37\.50/)).toBeTruthy();
    expect(screen.getByText(/3 soaps/)).toBeTruthy();
  });

  it('uses the singular for a single soap and hides missing fields', () => {
    render(<ConfirmationPage itemCount={1} onContinue={() => {}} />);
    expect(screen.queryByText(/^Ref:/)).toBeNull();
    expect(screen.queryByText(/Total paid/)).toBeNull();
    expect(screen.getByText(/1 soap —/)).toBeTruthy();
  });

  it('continues back to the builder', () => {
    const onContinue = vi.fn();
    render(<ConfirmationPage itemCount={2} onContinue={onContinue} />);
    fireEvent.click(screen.getByRole('button', { name: /craft more soaps/i }));
    expect(onContinue).toHaveBeenCalledOnce();
  });
});

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';

const { logError } = vi.hoisted(() => ({ logError: vi.fn() }));

vi.mock('../utils/errorLogging', () => ({ logError }));

const { ErrorBoundary } = await import('./ErrorBoundary');

function Bomb({ boom }: { boom: boolean }) {
  if (boom) throw new Error('render exploded');
  return <p>all good</p>;
}

describe('ErrorBoundary', () => {
  it('renders children while nothing throws', () => {
    render(
      <ErrorBoundary>
        <Bomb boom={false} />
      </ErrorBoundary>,
    );
    expect(screen.getByText('all good')).toBeTruthy();
  });

  it('swaps the tree for the fallback and logs the error', () => {
    // React logs the swallowed error to console.error during the test run.
    vi.spyOn(console, 'error').mockImplementation(() => {});
    render(
      <ErrorBoundary>
        <Bomb boom />
      </ErrorBoundary>,
    );
    expect(screen.getByText('render exploded')).toBeTruthy();
    expect(logError).toHaveBeenCalledTimes(1);
    expect(logError.mock.calls[0][0]).toEqual(new Error('render exploded'));
    vi.restoreAllMocks();
  });
});

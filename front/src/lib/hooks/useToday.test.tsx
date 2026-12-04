import { act, render, screen } from '@testing-library/react';
import { useToday } from './useToday';

function Today() {
  return <span>{useToday()}</span>;
}

afterEach(() => {
  vi.useRealTimers();
});

describe('useToday', () => {
  it('moves to the next day at midnight', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-04T23:59:30'));
    render(<Today />);
    expect(screen.getByText('2026-12-04')).toBeInTheDocument();

    act(() => {
      vi.advanceTimersByTime(31_000);
    });
    expect(screen.getByText('2026-12-05')).toBeInTheDocument();
  });
});

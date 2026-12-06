import { TestProviders } from '@/_TestUtils/TestProvides';
import { schedulingWeek } from '@/_TestUtils/TestUtils';
import type { DaySchedule } from '@/types';
import { getSchedulingWeek } from '@/utils/Utils';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import moment from 'moment';
import { act } from 'react-dom/test-utils';
import { QueryClient, QueryClientProvider } from 'react-query';
import { MemoryRouter, Route } from 'react-router-dom';
import { Weekview } from './WeekView';

vi.mock('@/lib/components/InfoBox', () => ({
  InfoBox: () => <div data-testid="mockInfoBox">Mock InfoBox</div>,
}));

vi.mock(import('@/utils/Utils'), async (importOriginal) => {
  const actual = await importOriginal();
  return {
    ...actual,
    getSchedulingWeek: vi.fn(),
  };
});

type SchedulingWeek = Awaited<ReturnType<typeof getSchedulingWeek>>;

const statuses = [
  'present',
  'confirmed',
  'not confirmed',
  'absent',
  'closed',
  'confirmed',
  'present',
];

function buildWeek(
  monday: string,
  overrides: (day: DaySchedule) => Partial<DaySchedule> = () => ({}),
) {
  return {
    ...schedulingWeek,
    week: schedulingWeek.week.map((day, i) => {
      const next = {
        ...day,
        date: moment(monday).add(i, 'day').format('YYYY-MM-DD'),
        rangeSupervision: statuses[i],
        arriving_at: null,
        tracks: day.tracks.map((track) => ({
          ...track,
          notice: null,
          scheduled: { ...track.scheduled, arriving_at: null },
        })),
      };
      return { ...next, ...overrides(next as unknown as DaySchedule) };
    }),
  } as unknown as SchedulingWeek;
}

// The path the router is at, read by tests that navigate or redirect.
let currentPath = '';

async function renderAt(date: string) {
  await act(async () => {
    const queryClient = new QueryClient({
      defaultOptions: { queries: { retry: false } },
    });
    render(
      <QueryClientProvider client={queryClient}>
        <MemoryRouter initialEntries={[`/weekview/${date}`]}>
          <Route path="/weekview/:date?" component={Weekview} />
          <Route
            path="*"
            render={({ location }) => {
              currentPath = location.pathname;
              return null;
            }}
          />
        </MemoryRouter>
      </QueryClientProvider>,
      { wrapper: TestProviders },
    );
  });
}

describe('Weekview', () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it('renders one card per weekday with its status', async () => {
    vi.mocked(getSchedulingWeek).mockResolvedValue(buildWeek('2026-10-12'));
    await renderAt('2026-10-14');

    // The first test also waits for the catalog to load on a cold start.
    expect(
      await screen.findAllByRole('link', { name: /2026/ }, { timeout: 3000 }),
    ).toHaveLength(7);
    expect(screen.getAllByText('Range officer present')).toHaveLength(2);
    expect(screen.getByText('Range closed')).toBeInTheDocument();
    expect(
      screen.getByText('Range officer predefined, not confirmed'),
    ).toBeInTheDocument();
    expect(screen.getByText('Range officer undefined')).toBeInTheDocument();
    expect(screen.getByText('12.10.2026')).toBeInTheDocument();
    expect(screen.getByText('18.10.2026')).toBeInTheDocument();
    expect(screen.getByTestId('mockInfoBox')).toBeInTheDocument();
  });

  it('links each day to its day view', async () => {
    vi.mocked(getSchedulingWeek).mockResolvedValue(buildWeek('2026-10-12'));
    await renderAt('2026-10-14');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links[0]).toHaveAttribute('href', '/dayview/2026-10-12');
    expect(links[6]).toHaveAttribute('href', '/dayview/2026-10-18');
  });

  it('shows the arrival estimate for confirmed days', async () => {
    vi.mocked(getSchedulingWeek).mockResolvedValue(
      buildWeek('2026-10-12', (day) =>
        day.date === '2026-10-13' ? { arriving_at: '17:30:00' } : {},
      ),
    );
    await renderAt('2026-10-14');

    expect(await screen.findByText('Estimate 17:30')).toBeInTheDocument();
    expect(screen.getByText('Arrival time unknown')).toBeInTheDocument();
  });

  it('greys out the days before today', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:00:00'));
    vi.mocked(getSchedulingWeek).mockResolvedValue(buildWeek('2026-10-12'));
    await renderAt('2026-10-15');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links[2].className).toMatch(/past/);
    expect(links[3].className).not.toMatch(/past/);
    expect(links[4].className).not.toMatch(/past/);
  });

  it('marks today and days with track notices', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:00:00'));
    vi.mocked(getSchedulingWeek).mockResolvedValue(
      buildWeek('2026-10-12', (day) =>
        day.date === '2026-10-17'
          ? {
              tracks: day.tracks.map((t) => ({
                ...t,
                notice: 'Kilpailu',
              })),
            }
          : {},
      ),
    );
    await renderAt('2026-10-15');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links[3]).toHaveAttribute('aria-current', 'date');
    expect(links.filter((l) => l.hasAttribute('aria-current'))).toHaveLength(1);
    expect(screen.getByText('TODAY')).toBeInTheDocument();
    expect(
      screen.getAllByRole('button', { name: /^Notices for the day/ }),
    ).toHaveLength(1);
  });

  it('marks days with bookings', async () => {
    vi.mocked(getSchedulingWeek).mockResolvedValue(
      buildWeek('2026-10-12', (day) =>
        day.date === '2026-10-13' ? { hasReservations: true } : {},
      ),
    );
    await renderAt('2026-10-14');

    expect(
      await screen.findAllByRole('button', {
        name: 'Tracks have bookings on this day',
      }),
    ).toHaveLength(1);
  });

  it('lists every track notice of the day in a dialog', async () => {
    vi.mocked(getSchedulingWeek).mockResolvedValue(
      buildWeek('2026-10-12', (day) =>
        day.date === '2026-10-17'
          ? {
              tracks: day.tracks.map((t, i) => ({
                ...t,
                notice:
                  i === 0 ? 'Kilpailu klo 10-14' : i === 2 ? 'Huolto' : null,
              })),
            }
          : {},
      ),
    );
    await renderAt('2026-10-15');

    fireEvent.click(
      await screen.findByRole('button', {
        name: 'Notices for the day, Saturday 17.10.2026',
      }),
    );
    const dialog = await screen.findByRole('dialog', {
      name: /Notices for the day/,
    });
    expect(dialog).toHaveTextContent('Saturday 17.10.2026');
    expect(dialog).toHaveTextContent('Kilpailu klo 10-14');
    expect(dialog).toHaveTextContent('Huolto');
    expect(dialog.querySelectorAll('li')).toHaveLength(2);

    fireEvent.click(screen.getByRole('button', { name: 'Close' }));
    await waitFor(() =>
      expect(screen.queryByRole('dialog')).not.toBeInTheDocument(),
    );
  });

  it('names New Year week by its ISO year and moves across it', async () => {
    // 2026 has 53 ISO weeks: week 53 runs from 28.12.2026 to 3.1.2027.
    vi.mocked(getSchedulingWeek).mockResolvedValue(buildWeek('2026-12-28'));
    await renderAt('2027-01-02');

    expect(
      await screen.findByRole('heading', { level: 1, name: 'Week 53 · 2026' }),
    ).toBeInTheDocument();
    const links = await screen.findAllByRole('link', { name: /202[67]/ });
    expect(links[0]).toHaveAttribute('href', '/dayview/2026-12-28');
    expect(links[6]).toHaveAttribute('href', '/dayview/2027-01-03');

    fireEvent.click(screen.getByRole('button', { name: 'Next' }));
    expect(currentPath).toBe('/weekview/2027-01-09');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Week 1 · 2027' }),
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    fireEvent.click(screen.getByRole('button', { name: 'Previous' }));
    expect(currentPath).toBe('/weekview/2026-12-26');
    expect(
      await screen.findByRole('heading', { level: 1, name: 'Week 52 · 2026' }),
    ).toBeInTheDocument();
  });

  it('shows the week as placeholder cards while loading', async () => {
    vi.mocked(getSchedulingWeek).mockReturnValue(new Promise(() => {}));
    await renderAt('2026-10-14');

    expect(await screen.findByText('12.10.2026')).toBeInTheDocument();
    expect(await screen.findByText('18.10.2026')).toBeInTheDocument();
    expect(screen.queryAllByRole('link', { name: /2026/ })).toHaveLength(0);
    expect(document.querySelector('[aria-busy="true"]')).not.toBeNull();
    expect(
      screen.getByText('7 days · select a day to see the tracks'),
    ).toHaveAttribute('aria-hidden', 'true');
  });

  it('moves the TODAY marker when the date changes while the page is open', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T23:59:00'));
    vi.mocked(getSchedulingWeek).mockResolvedValue(buildWeek('2026-10-12'));
    await renderAt('2026-10-15');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links[3]).toHaveAttribute('aria-current', 'date');

    vi.setSystemTime(new Date('2026-10-16T08:00:00'));
    act(() => {
      document.dispatchEvent(new Event('visibilitychange'));
    });

    const updated = screen.getAllByRole('link', { name: /2026/ });
    expect(updated[4]).toHaveAttribute('aria-current', 'date');
    expect(updated[3]).not.toHaveAttribute('aria-current');
  });

  it('shows an error with a retry when the schedule cannot be loaded', async () => {
    vi.mocked(getSchedulingWeek).mockRejectedValueOnce(new Error('boom'));
    vi.mocked(getSchedulingWeek).mockResolvedValueOnce(buildWeek('2026-10-12'));
    await renderAt('2026-10-14');

    expect(await screen.findByRole('alert')).toHaveTextContent(
      'Could not load the schedule. Please try again later.',
    );
    fireEvent.click(screen.getByRole('button', { name: 'Try again' }));

    expect(await screen.findAllByRole('link', { name: /2026/ })).toHaveLength(
      7,
    );
  });

  it('keeps every weekday in its column when the API leaves days out', async () => {
    const week = buildWeek('2026-10-12');
    vi.mocked(getSchedulingWeek).mockResolvedValue({
      ...week,
      week: week.week.slice(2),
    });
    await renderAt('2026-10-14');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links).toHaveLength(7);
    expect(links[0]).toHaveAttribute('href', '/dayview/2026-10-12');
    expect(links[0]).toHaveAccessibleName(/Range officer undefined/);
    expect(links[2]).toHaveAttribute('href', '/dayview/2026-10-14');
    expect(links[2]).toHaveAccessibleName(
      /Range officer predefined, not confirmed/,
    );
  });

  it('falls back to the current week for an invalid date', async () => {
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-10-15T12:00:00'));
    vi.mocked(getSchedulingWeek).mockResolvedValue(buildWeek('2026-10-12'));
    await renderAt('foo');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links[0]).toHaveAttribute('href', '/dayview/2026-10-12');
    expect(getSchedulingWeek).toHaveBeenLastCalledWith('2026-10-15');
    expect(currentPath).toBe('/weekview/2026-10-15');
  });

  it('includes the arrival estimate in the card label', async () => {
    vi.mocked(getSchedulingWeek).mockResolvedValue(
      buildWeek('2026-10-12', (day) =>
        day.date === '2026-10-13'
          ? {
              arriving_at: '17:30:00',
              tracks: day.tracks.map((t) => ({ ...t, notice: 'Kilpailu' })),
            }
          : {},
      ),
    );
    await renderAt('2026-10-14');

    const links = await screen.findAllByRole('link', { name: /2026/ });
    expect(links[1]).toHaveAccessibleName(
      'Tuesday 13.10.2026, Range officer confirmed, Estimate 17:30',
    );
    // The notices have their own button, right after the card.
    expect(
      screen.getByRole('button', {
        name: 'Notices for the day, Tuesday 13.10.2026',
      }),
    ).toBeInTheDocument();
  });
});

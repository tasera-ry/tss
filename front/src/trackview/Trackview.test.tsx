import { TestProviders } from '@/_TestUtils/TestProvides';
import { render, screen, within } from '@testing-library/react';
import moment from 'moment';
import { useParams } from 'react-router-dom';
import testUtils from '../_TestUtils/TestUtils';
import api from '../api/api';
import { Trackview } from './Trackview';
import type { ApiReservation, ApiSection } from './trackViewPlaceholder';

vi.mock('../api/api');
vi.mock('react-router-dom', async (originalImport) => {
  const actual = await originalImport();
  return {
    ...(actual as any),
    useParams: vi.fn().mockReturnValue({
      date: '2020-02-20',
      track: 'Shooting Track 0',
    }),
  };
});

// The pistol track's three lohkot; every other track undivided.
const sections: ApiSection[] = [
  ...['Vasemmanpuoleisin', 'Keskimmäinen', 'Oikeanpuoleisin'].map(
    (side, i) => ({
      id: 10 + i,
      track_id: 1,
      position: i + 1,
      lane_count: 20,
      name: `${side} loossi`,
      description: '20 paikan lohko',
    }),
  ),
  ...testUtils.schedule.tracks.slice(1).map((track) => ({
    id: track.id * 10,
    track_id: track.id,
    position: 1,
    lane_count: 40,
    name: track.name,
    description: null,
  })),
];

// A club holds half of Lohko 1 until closing time (the fixture opens 03.11–06.08).
const reservations: ApiReservation[] = [
  {
    id: 1,
    track_section_id: 10,
    association_id: 5,
    association_name: 'Hirviseura',
    type: 'private_event',
    start_time: '05:11:00',
    end_time: '06:08:00',
    lanes_used: 10,
    description: null,
  },
];

// The shared fixture's range is 'closed' for the day. These tests are about a
// range officer who is away, so they use 'absent'; a closed day has its own test.
const away = { ...testUtils.schedule, rangeSupervision: 'absent' };

/**
 * LinguiProvider renders null until its catalog import resolves, and this version
 * of Testing Library does not reliably settle a second `findBy*` afterwards. So
 * each test awaits the track's heading once, then asserts synchronously.
 */
async function renderTrackview(
  schedule: typeof testUtils.schedule = away,
  sectionRows = sections,
  track = 'Shooting Track 0',
) {
  vi.mocked(api.getSchedulingDate).mockResolvedValue(schedule);
  vi.mocked(api.getTrackSections).mockResolvedValue(sectionRows);
  vi.mocked(api.getTrackReservations).mockResolvedValue(reservations);
  const result = render(<Trackview />, { wrapper: TestProviders });
  await screen.findByRole(
    'heading',
    { level: 2, name: track },
    { timeout: 5000 },
  );
  return result;
}

describe('testing Trackview', () => {
  it('should render Trackview', async () => {
    await renderTrackview();
    expect(
      screen.getByRole('heading', { level: 2, name: 'Shooting Track 0' }),
    ).toBeInTheDocument();
  });

  describe('navigation', () => {
    it('links to the previous and next day on the same track', async () => {
      await renderTrackview();

      expect(
        screen.getByRole('link', { name: 'Previous day' }),
      ).toHaveAttribute(
        'href',
        expect.stringMatching(
          /\/trackview\/2020-02-19\/Shooting(%20| )Track(%20| )0$/,
        ),
      );
      expect(screen.getByRole('link', { name: 'Next day' })).toHaveAttribute(
        'href',
        expect.stringMatching(
          /\/trackview\/2020-02-21\/Shooting(%20| )Track(%20| )0$/,
        ),
      );
    });

    it('links to every other track on the same day, and marks the current one', async () => {
      await renderTrackview();

      const tracks = within(screen.getByRole('navigation', { name: 'Tracks' }));
      expect(tracks.getAllByRole('link')).toHaveLength(
        testUtils.schedule.tracks.length - 1,
      );
      expect(
        tracks.getByRole('link', { name: 'Shooting Track 1' }),
      ).toHaveAttribute(
        'href',
        expect.stringMatching(
          /\/trackview\/2020-02-20\/Shooting(%20| )Track(%20| )1$/,
        ),
      );
      expect(tracks.getByText('Shooting Track 0')).toHaveAttribute(
        'aria-current',
        'page',
      );
    });

    it('links to the month, week and day views for the same date', async () => {
      await renderTrackview();

      const views = within(screen.getByRole('navigation', { name: 'Views' }));
      expect(views.getByRole('link', { name: 'Month' })).toHaveAttribute(
        'href',
        expect.stringMatching(/\/monthview\/2020-02-20$/),
      );
      expect(views.getByRole('link', { name: 'Week' })).toHaveAttribute(
        'href',
        expect.stringMatching(/\/weekview\/2020-02-20$/),
      );
      expect(views.getByRole('link', { name: 'Day' })).toHaveAttribute(
        'href',
        expect.stringMatching(/\/dayview\/2020-02-20$/),
      );
      expect(views.getByText('Track')).toHaveAttribute('aria-current', 'page');
    });

    it('defaults to today when the route has no date', async () => {
      // /trackview/:date? — without this the tabs would link to /monthview/undefined.
      vi.mocked(useParams).mockReturnValue({ track: 'Shooting Track 0' });
      try {
        await renderTrackview();
        const today = moment().format('YYYY-MM-DD');
        const views = within(screen.getByRole('navigation', { name: 'Views' }));
        expect(views.getByRole('link', { name: 'Month' })).toHaveAttribute(
          'href',
          expect.stringMatching(new RegExp(`/monthview/${today}$`)),
        );
      } finally {
        vi.mocked(useParams).mockReturnValue({
          date: '2020-02-20',
          track: 'Shooting Track 0',
        });
      }
    });
  });

  it('reports that no track can be used when the range officer is away', async () => {
    // Range officer 'absent' while individual tracks carry trackSupervision
    // 'present' — the combination the customer says cannot occur. The view has
    // to resolve it in the member's favour by reporting the range officer
    // rather than showing the track as usable.
    await renderTrackview();

    // Appears both in the banner and beside every blocked stretch of time.
    expect(
      screen.getAllByText('No range officer present').length,
    ).toBeGreaterThan(0);
    expect(
      screen.getByText('No track can be used until the range officer arrives.'),
    ).toBeInTheDocument();
  });

  it('marks free time as unavailable rather than free while the range is unsupervised', async () => {
    await renderTrackview();

    expect(screen.getAllByText('No shooting').length).toBeGreaterThan(0);
    expect(screen.queryByText('Free')).not.toBeInTheDocument();
  });

  it('names the reason beside each unavailable stretch of time', async () => {
    await renderTrackview();

    // The reason is written out, never left to colour or to a hover.
    expect(
      screen.getAllByText('No range officer present').length,
    ).toBeGreaterThan(1);
  });

  it('lists the three lohkot of the pistol track separately', async () => {
    await renderTrackview();

    // English in the tests; "Lohko 1" in Finnish.
    expect(screen.getAllByText('Section 1').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Section 2').length).toBeGreaterThan(0);
    expect(screen.getAllByText('Section 3').length).toBeGreaterThan(0);
  });

  it('translates the known section positions, and shows others as stored', async () => {
    vi.mocked(api.getTrackSections).mockResolvedValue([
      { ...sections[0], name: 'Vasemmanpuoleisin' },
      { ...sections[1], name: 'Keskimmäinen' },
      { ...sections[2], name: 'Takahuone' },
      ...sections.slice(3),
    ]);
    vi.mocked(api.getSchedulingDate).mockResolvedValue(away);
    vi.mocked(api.getTrackReservations).mockResolvedValue(reservations);
    render(<Trackview />, { wrapper: TestProviders });
    await screen.findByRole(
      'heading',
      { level: 2, name: 'Shooting Track 0' },
      { timeout: 5000 },
    );

    expect(screen.getByText('Leftmost')).toBeInTheDocument();
    expect(screen.getByText('Middle')).toBeInTheDocument();
    expect(screen.getByText('Takahuone')).toBeInTheDocument();
  });

  it('names the numbered tracks in the interface language, and links by the stored name', async () => {
    const tracks = testUtils.schedule.tracks.map((track, i) =>
      i === 1 ? { ...track, name: 'Rata 2' } : track,
    );
    await renderTrackview({ ...away, tracks });

    const nav = within(screen.getByRole('navigation', { name: 'Tracks' }));
    expect(nav.getByRole('link', { name: 'Track 2' })).toHaveAttribute(
      'href',
      expect.stringMatching(/\/trackview\/2020-02-20\/Rata(%20| )2$/),
    );
    expect(screen.queryByText('Rata 2')).not.toBeInTheDocument();
  });

  it('says where each lohko is', async () => {
    await renderTrackview();

    expect(screen.getByText('Vasemmanpuoleisin loossi')).toBeInTheDocument();
    expect(screen.getByText('Keskimmäinen loossi')).toBeInTheDocument();
    expect(screen.getByText('Oikeanpuoleisin loossi')).toBeInTheDocument();
  });

  it('still renders a track whose sections are not in the database yet', async () => {
    // Production has none until someone adds them; #477 seeds development only.
    await renderTrackview(testUtils.schedule, []);

    expect(
      screen.getByRole('heading', { level: 2, name: 'Shooting Track 0' }),
    ).toBeInTheDocument();
  });

  it('shows a range closed for the day as closed, on every track', async () => {
    await renderTrackview(testUtils.schedule);

    const banner = within(screen.getByTestId('range-officer-banner'));
    expect(banner.getByText('Range closed')).toBeInTheDocument();
    expect(
      banner.getByText('No track can be used on this day.'),
    ).toBeInTheDocument();
    expect(screen.queryByText('Free')).not.toBeInTheDocument();
    expect(screen.getAllByText('Closed').length).toBeGreaterThan(0);
  });

  it('jumps to today on the same track', async () => {
    await renderTrackview();
    const today = moment().format('YYYY-MM-DD');
    expect(screen.getByTestId('jumpToCur')).toHaveAttribute(
      'href',
      expect.stringMatching(
        new RegExp(`/trackview/${today}/Shooting(%20| )Track(%20| )0$`),
      ),
    );
  });

  it('links back to the day view, one level up', async () => {
    await renderTrackview();
    expect(
      screen.getByRole('link', { name: 'Back to day view' }),
    ).toHaveAttribute('href', expect.stringMatching(/\/dayview\/2020-02-20$/));
  });

  it('labels the notice as the notice for the day', async () => {
    await renderTrackview();

    expect(screen.getByText('Notice for the day')).toBeInTheDocument();
  });

  describe('with both supervisors present', () => {
    // A club holds half of Lohko 1 on this fixture; see `reservations`.
    const supervised = {
      ...testUtils.schedule,
      rangeSupervision: 'present',
      tracks: testUtils.schedule.tracks.map((track, i) =>
        i === 0 ? { ...track, trackSupervision: 'present' } : track,
      ),
    };

    it('shows a part-booked stretch as partly available, with the booking named', async () => {
      await renderTrackview(supervised);

      expect(screen.getAllByText('Partially available').length).toBeGreaterThan(
        0,
      );
      expect(
        screen.getByText('Private event · Hirviseura · 10 lanes booked'),
      ).toBeInTheDocument();
      expect(screen.getByText('10/20 free')).toBeInTheDocument();
    });

    it('counts free lanes on the bar, the same figure as the list', async () => {
      await renderTrackview(supervised);

      const bar = within(screen.getByTestId('timeline'));
      expect(bar.getByText('Partially available')).toBeInTheDocument();
      expect(bar.getByText('10/20')).toBeInTheDocument();
    });
  });

  describe('on a day whose range officer is booked but not on site yet', () => {
    // How every future day looks: 'present' is only set at the range. Review of #453.
    const booked = (rangeSupervision: string) => ({
      ...testUtils.schedule,
      rangeSupervision,
      tracks: testUtils.schedule.tracks.map((track, i) =>
        i === 0 ? { ...track, trackSupervision: 'present' } : track,
      ),
    });

    it('shows free time as free, and says the range officer is confirmed', async () => {
      await renderTrackview(booked('confirmed'));

      expect(screen.queryByText('No shooting')).not.toBeInTheDocument();
      expect(screen.getAllByText('Free').length).toBeGreaterThan(0);
      const banner = within(screen.getByTestId('range-officer-banner'));
      expect(banner.getByText('Range officer confirmed')).toBeInTheDocument();
      expect(
        banner.getByText('Tracks can be used once the range officer arrives.'),
      ).toBeInTheDocument();
      // Beside each free stretch too, so the reason is never only in the banner.
      expect(
        screen.getAllByText('Range officer confirmed').length,
      ).toBeGreaterThan(1);
    });

    it('says so when the range officer is not confirmed yet', async () => {
      await renderTrackview(booked('not confirmed'));

      expect(screen.queryByText('No shooting')).not.toBeInTheDocument();
      expect(
        screen.getAllByText('Range officer predefined').length,
      ).toBeGreaterThan(1);
    });
  });

  it('offers no free lanes on a part-booked stretch while a supervisor is missing', async () => {
    await renderTrackview();

    expect(screen.queryByText('Partially available')).not.toBeInTheDocument();
    expect(screen.queryByText('10/20 free')).not.toBeInTheDocument();
    // The bar draws the booking whole, so nothing below it reads as open.
    const bar = within(screen.getByTestId('timeline'));
    expect(bar.queryByText('10/20')).not.toBeInTheDocument();
    expect(bar.getAllByText('Private event').length).toBeGreaterThan(0);
  });

  describe('after sunset', () => {
    // Keep only tracks 5 and 6 daylight-only, and reverse the list to verify
    // the rule follows the field rather than the track's position.
    const withSunset = (sunset: string) => ({
      ...testUtils.schedule,
      sunset,
      tracks: testUtils.schedule.tracks
        .map((track) => ({
          ...track,
          daylight_only:
            track.name === 'Shooting Track 4' ||
            track.name === 'Shooting Track 5',
        }))
        .reverse(),
    });
    async function showTrack(track: string, sunset: string) {
      vi.mocked(useParams).mockReturnValue({ date: '2020-02-20', track });
      await renderTrackview(withSunset(sunset), sections, track);
    }
    const shade = () =>
      within(screen.getByTestId('timeline'))
        .queryAllByText('After sunset')
        .map((text) => text.parentElement as HTMLElement);

    afterEach(() => {
      vi.mocked(useParams).mockReturnValue({
        date: '2020-02-20',
        track: 'Shooting Track 0',
      });
    });

    it('shades the hours from sunset to closing on track 5, and ends the list at sunset', async () => {
      await showTrack('Shooting Track 4', '05:00:00');

      const [area] = shade();
      // 05.00 is 109 of the day's 177 minutes in.
      expect(area.style.left).toMatch(/^61\.58/);
      expect(screen.getByText('03.11–05.00 (Sunset)')).toBeInTheDocument();
      expect(screen.queryByText('03.11–06.08')).not.toBeInTheDocument();
    });

    it('shades the whole day on track 6 when the sun sets before opening, and lists nothing', async () => {
      await showTrack('Shooting Track 5', '02:00:00');

      expect(shade()[0].style.left).toBe('0%');
      expect(
        screen.getByText('The sun sets at 02.00, before the track opens.'),
      ).toBeInTheDocument();
      expect(screen.queryByText(/^03\.11–/)).not.toBeInTheDocument();
    });

    it('changes nothing when the sun sets after closing', async () => {
      await showTrack('Shooting Track 4', '07:00:00');

      expect(shade()).toHaveLength(0);
      expect(screen.getByText('03.11–06.08')).toBeInTheDocument();
    });

    it('leaves other tracks alone, but every track gives the sunset time', async () => {
      await showTrack('Shooting Track 0', '05:00:00');

      expect(shade()).toHaveLength(0);
      expect(screen.getAllByText('03.11–06.08').length).toBeGreaterThan(0);
      expect(screen.queryByText(/\(Sunset\)/)).not.toBeInTheDocument();
      expect(screen.getByText(/Sunset 05\.00/)).toBeInTheDocument();
    });
  });

  it('offers no free lanes while the track officer alone is missing', async () => {
    await renderTrackview({
      ...testUtils.schedule,
      rangeSupervision: 'present',
    });

    expect(screen.queryByText('Partially available')).not.toBeInTheDocument();
    expect(
      screen.getAllByText('No track officer present').length,
    ).toBeGreaterThan(1);
  });
});

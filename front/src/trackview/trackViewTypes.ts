/**
 * Domain types for the redesigned track view.
 *
 * This file is the contract between frontend and backend for issues #419, #420
 * and #421. Sections, lane counts and time segments are built from
 * `GET /api/track-section` and `GET /api/track-reservation` (tables
 * `track_section` and `track_reservation`); what the backend does not provide
 * yet is filled in by `trackViewPlaceholder.ts`. The shapes here are what the
 * frontend expects.
 *
 * Deliberately not reusing `src/types.ts` — its `Track` types every field as
 * `null`, which only compiles because strict mode is off.
 */

/** Range officer (päävalvoja) state. Mirrors the `range_supervisor` enum. */
export type RangeOfficerState =
  | 'present'
  | 'confirmed'
  | 'not confirmed'
  | 'absent'
  | 'closed';

/**
 * Track officer (ratavalvoja) state. Mirrors the `track_supervisor` enum, with
 * 'private' added for #419. The customer confirmed on 8.10.2026 that members may
 * not enter a track without a track officer, so 'absent' means unusable rather
 * than merely unassigned.
 */
export type TrackOfficerState = 'present' | 'absent' | 'closed' | 'private';

/** What a reserved stretch of time is reserved for. */
export type SegmentStatus =
  | 'free'
  /** #419, yksityistilaisuus. Shooters present, track not open to other members. */
  | 'private'
  /** Reserved for authority use. */
  | 'official'
  /** Closed outright: maintenance, darkness, winter rules. */
  | 'closed';

/**
 * A stretch of one day on one track or section.
 *
 * `start` and `end` are minutes from midnight rather than strings, so that
 * arithmetic and sorting need no parsing. The customer asked for 15-minute input
 * granularity; display granularity is whatever the data says, so a segment may
 * end at 12.45.
 */
export interface TimeSegment {
  start: number;
  end: number;
  status: SegmentStatus;
  /** Who holds the reservation, when it belongs to a named party. */
  reservedFor?: string;
  /**
   * How many lanes this segment occupies. Omitted means the whole section.
   * Lanes within a track are interchangeable (confirmed by the customer on
   * 7.10.2026), so a reservation is a count, never a set of lane identities.
   */
  lanesUsed?: number;
}

/**
 * A separately bookable part of a track.
 *
 * Only some tracks have these: track 1 has three lohkot of 20 lanes, track 4
 * splits into marked and unmarked places. A track without sections is modelled as
 * a single unnamed section so that rendering needs no special case.
 */
export interface LaneSection {
  id: string;
  /** Number within a subdivided track, from 1; null when it is undivided. */
  number: number | null;
  /**
   * Where the section sits, in the words members use on site, e.g.
   * "Vasemmanpuoleisin loossi". Asked for by TASERA in review, 10/2026, because
   * "Lohko 1" alone does not say which bay it is.
   */
  position?: string;
  laneCount: number;
  segments: TimeSegment[];
}

/** Everything the redesigned track view renders for one track on one day. */
export interface TrackDetail {
  id: number;
  name: string;
  /** Finnish; the Swedish and English versions may be empty (#462). */
  description: string;
  descriptionSv: string;
  descriptionEn: string;
  shortDescription: string;
  /** Free-text notice from `track_supervision.notice`. May be null in the API. */
  notice: string | null;
  officer: TrackOfficerState;
  /**
   * Whether this track needs a range officer on site to be usable.
   *
   * True for every track but one. Pasi Autio, 12.10.2026: track 6 may be set to
   * "track officer present" while the range officer is away, and no other track
   * may. The exception is rare and concerns about half a dozen members.
   *
   * Modelled as a property of the track rather than as a check on its id,
   * because an id check would be silently wrong the moment tracks are renamed
   * or reordered. The backend should carry this as a column; until then it is
   * set in trackViewPlaceholder.ts.
   */
  requiresRangeOfficer: boolean;
  /** Whether the track is daylight-only; controls sunset shading. */
  daylightOnly: boolean;
  sections: LaneSection[];
  /** Standing rules (B8, #455), set on the Edit tracks page. */
  rules: TrackRule[];
}

/** A track's standing rule; the view shows its translated text. */
export type TrackRule = 'only_22lr' | 'daylight_only';

/** The day as a whole, shared by every track on it. */
export interface TrackViewDay {
  date: string;
  /** Minutes from midnight. Null when the range is not open that day. */
  open: number | null;
  close: number | null;
  rangeOfficer: RangeOfficerState;
  /** Estimated arrival, minutes from midnight, when one has been given. */
  rangeOfficerArrivingAt: number | null;
  /** Local sunset time in minutes from midnight; null when unavailable. */
  sunset: number | null;
  tracks: TrackDetail[];
}

/**
 * Why a track cannot be used right now, or null when it can.
 *
 * Encodes the rule the customer stated on 8.10.2026: shooting requires a range
 * officer on site, and members may not enter a track with no track officer. The
 * backend does not enforce this today — the two statuses are independent columns
 * with no constraint between them — so the view derives it rather than trusting
 * the payload.
 *
 * A range officer who is booked but not yet on site ('confirmed', 'not
 * confirmed') does not block the track: that is how every future day looks,
 * because 'present' is only set at the range. Members plan ahead, so those days
 * show what will be open, and the view says the officer is still to arrive
 * (see awaitingRangeOfficer). Raised in review of #453.
 *
 * BACKEND(B10): enforce the rule on write; keep this as the display rule.
 */
export type UnavailableReason = 'noRangeOfficer' | 'noTrackOfficer' | null;

/** A range officer is booked for the day but not on site yet. */
export function awaitingRangeOfficer(
  day: Pick<TrackViewDay, 'rangeOfficer'>,
): boolean {
  return (
    day.rangeOfficer === 'confirmed' || day.rangeOfficer === 'not confirmed'
  );
}

export function unavailableReason(
  day: Pick<TrackViewDay, 'rangeOfficer'>,
  track: Pick<TrackDetail, 'officer' | 'requiresRangeOfficer'>,
): UnavailableReason {
  // Range officer first, because it is the broader fact: on a normal track it
  // explains every other track on the page too. For track 6 the check is
  // skipped, and the track's own officer decides.
  if (
    track.requiresRangeOfficer &&
    day.rangeOfficer !== 'present' &&
    !awaitingRangeOfficer(day)
  ) {
    return 'noRangeOfficer';
  }
  // While the range officer is still to arrive, nobody is on site yet:
  // track officers are marked on the tablet on the day, so every booked future
  // day carries 'absent' for them (production, checked 16.11.2026). That
  // means "not yet", not "no one is coming".
  if (track.requiresRangeOfficer && awaitingRangeOfficer(day)) return null;
  // Every track needs its own officer. The exception above is about the range
  // officer, not about going unsupervised altogether.
  if (track.officer === 'absent') return 'noTrackOfficer';
  return null;
}

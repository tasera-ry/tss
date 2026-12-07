export interface DaySchedule {
  available: null;
  close: null;
  date: string;
  open: null;
  rangeId: 56;
  rangeSupervision: string;
  /** Any track has a booking that day, of any type. */
  hasReservations?: boolean;
  rangeSupervisionScheduled: false;
  rangeSupervisorId: null;
  reservationId: null;
  scheduleId: null;
  arriving_at: string | null;
  tracks: Track[];
}

export interface Track {
  description: null;
  id: null;
  name: null;
  notice: string | null;
  short_description: null;
  trackSupervision: null;
  scheduled: {
    visitors: null;
    notice: string | null;
    scheduled_range_supervision_id: null;
    arriving_at: string | null;
    track_id: null;
    track_supervisor: null;
    updated_at: null;
  };
}

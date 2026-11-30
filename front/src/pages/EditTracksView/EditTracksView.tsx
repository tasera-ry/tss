import { useLingui } from '@lingui/react/macro';
import { CircularProgress } from '@mui/material';
import axios from 'axios';
import { useCallback, useEffect, useState } from 'react';
import { useQuery, useQueryClient } from 'react-query';
import { Prompt } from 'react-router-dom';

import api from '@/api/api';
import type { ApiSection } from '@/trackview/trackViewPlaceholder';
import { validateLogin } from '@/utils/Utils';
import { type ApiTrack, TrackEditCard } from './TrackEditCard';

/**
 * Edit tracks (#462): one card per track for its details, standing rules and
 * sections, and adding a track. Deleting a track also deletes its sections,
 * bookings and schedule history (cascade); archiving instead is a follow-up.
 */
export function EditTracksView() {
  const { t } = useLingui();

  useEffect(() => {
    validateLogin().then((loggedIn) => {
      if (!loggedIn) window.location.href = '/';
    });
  }, []);

  const tracks = useQuery<ApiTrack[]>(['tracks'], async () => {
    const response = await axios.get('/api/track');
    return response.data;
  });
  const sections = useQuery<ApiSection[]>(['trackSections'], () =>
    api.getTrackSections(),
  );

  // Cards with unsaved changes: leaving the page would lose them.
  const [unsaved, setUnsaved] = useState<number[]>([]);
  const onDirtyChange = useCallback((trackId: number, dirty: boolean) => {
    setUnsaved((ids) => {
      if (dirty === ids.includes(trackId)) return ids;
      return dirty ? [...ids, trackId] : ids.filter((id) => id !== trackId);
    });
  }, []);
  useEffect(() => {
    if (unsaved.length === 0) return;
    const warn = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = '';
    };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [unsaved.length]);

  return (
    <div className="mx-auto flex w-full max-w-5xl flex-col gap-5 px-4 pt-4 pb-16 sm:px-6">
      <h1 className="font-semibold text-2xl">{t`Edit tracks`}</h1>
      <Prompt
        when={unsaved.length > 0}
        message={t`The page has unsaved changes. Leave without saving?`}
      />
      <p className="-mt-3 text-grey text-sm">
        {t`Sections are the parts of a track that bookings take lanes from.`}
      </p>

      {tracks.isLoading || sections.isLoading ? (
        <div className="flex justify-center p-6">
          <CircularProgress disableShrink />
        </div>
      ) : tracks.isError || sections.isError || !tracks.data ? (
        <p role="alert">{t`Error fetching tracks`}</p>
      ) : (
        <div className="flex flex-col gap-4">
          {[...tracks.data]
            .sort((a, b) => a.id - b.id)
            .map((track) => (
              <TrackEditCard
                key={track.id}
                track={track}
                sections={(sections.data ?? []).filter(
                  (s) => s.track_id === track.id,
                )}
                onDirtyChange={onDirtyChange}
              />
            ))}
          <NewTrack rangeId={tracks.data[0]?.range_id} />
        </div>
      )}
    </div>
  );
}

/**
 * Add a track (#462): its names, description and the lanes of its first
 * section, which the server creates with it. Rules and further sections are
 * set on the track's card afterwards.
 */
function NewTrack({ rangeId }: { rangeId?: number }) {
  const { t } = useLingui();
  const queryClient = useQueryClient();
  const empty = { name: '', short_description: '', description: '', lanes: '' };
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState(empty);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const valid =
    form.name.trim() !== '' &&
    form.description.trim() !== '' &&
    form.short_description.trim() !== '' &&
    /^\d+$/.test(form.lanes) &&
    Number(form.lanes) >= 1 &&
    Number(form.lanes) <= 1000;
  const field =
    'w-full rounded-md border border-black-tint-50 px-2 py-1.5 text-sm';

  if (!open) {
    return (
      <button
        type="button"
        className="self-start rounded-md border border-black-tint-50 bg-white px-3 py-1.5 text-sm"
        onClick={() => setOpen(true)}
      >
        + {t`Add track`}
      </button>
    );
  }

  async function add() {
    setSaving(true);
    setError(null);
    try {
      await api.createTrack({
        range_id: rangeId,
        name: form.name.trim(),
        short_description: form.short_description.trim(),
        description: form.description.trim(),
        lane_count: Number(form.lanes),
      });
      await Promise.all([
        queryClient.invalidateQueries(['tracks']),
        queryClient.invalidateQueries(['trackSections']),
      ]);
      setForm(empty);
      setOpen(false);
    } catch {
      setError(t`The track could not be added.`);
    } finally {
      setSaving(false);
    }
  }

  return (
    <section
      className="flex flex-col gap-3 rounded-xl border border-black-tint-20 bg-white p-4 text-sm sm:p-5"
      aria-labelledby="new-track"
    >
      <h2 id="new-track" className="font-semibold text-lg">
        {t`Add track`}
      </h2>
      <div className="grid grid-cols-1 gap-3 sm:grid-cols-[1fr_1fr_6rem]">
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t`Name`}</span>
          <input
            type="text"
            className={field}
            maxLength={255}
            value={form.name}
            onChange={(e) => setForm({ ...form, name: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t`Short description`}</span>
          <input
            type="text"
            className={field}
            maxLength={25}
            value={form.short_description}
            onChange={(e) =>
              setForm({ ...form, short_description: e.target.value })
            }
          />
        </label>
        <label className="flex flex-col gap-1">
          <span className="font-medium">{t`Lanes`}</span>
          <input
            type="number"
            min={1}
            max={1000}
            className={`${field} tabular-nums`}
            value={form.lanes}
            onChange={(e) => setForm({ ...form, lanes: e.target.value })}
          />
        </label>
        <label className="flex flex-col gap-1 sm:col-span-3">
          <span className="font-medium">{t`Description`}</span>
          <textarea
            className={field}
            rows={2}
            maxLength={255}
            value={form.description}
            onChange={(e) => setForm({ ...form, description: e.target.value })}
          />
        </label>
      </div>
      <p className="text-grey">
        {t`The track gets one section with these lanes; add rules, translations and more sections on its card.`}
      </p>
      {error && (
        <p role="alert" className="font-medium">
          ⚠ {error}
        </p>
      )}
      <div className="flex gap-2">
        <button
          type="button"
          className="rounded-md bg-black-tint-70 px-4 py-1.5 font-medium text-white disabled:opacity-60"
          disabled={!valid || saving}
          onClick={add}
        >
          {t`Add`}
        </button>
        <button
          type="button"
          className="rounded-md border border-black-tint-50 bg-white px-4 py-1.5"
          onClick={() => {
            setForm(empty);
            setError(null);
            setOpen(false);
          }}
        >
          {t`Cancel`}
        </button>
      </div>
    </section>
  );
}

import moment from 'moment';
import { useEffect, useState } from 'react';

// Today's date, updated at midnight and when the tab becomes visible again,
// so a page left open overnight moves the TODAY marker.
export function useToday(): string {
  const [today, setToday] = useState(() => moment().format('YYYY-MM-DD'));

  // biome-ignore lint/correctness/useExhaustiveDependencies: re-arms the midnight timer each time the day changes
  useEffect(() => {
    const update = () => setToday(moment().format('YYYY-MM-DD'));
    const msToMidnight =
      moment().add(1, 'day').startOf('day').diff(moment()) + 1000;
    const timer = setTimeout(update, msToMidnight);
    document.addEventListener('visibilitychange', update);
    return () => {
      clearTimeout(timer);
      document.removeEventListener('visibilitychange', update);
    };
  }, [today]);

  return today;
}

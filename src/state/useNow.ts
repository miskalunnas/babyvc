import { useEffect, useState } from 'react';

const sameMinute = (a: Date, b: Date) => Math.floor(a.getTime() / 60000) === Math.floor(b.getTime() / 60000);

/** The current time, re-rendering only when the minute changes. */
export function useNow(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = window.setInterval(() => {
      setNow((previous) => {
        const next = new Date();
        return sameMinute(previous, next) ? previous : next;
      });
    }, 2000);
    return () => window.clearInterval(id);
  }, []);
  return now;
}

import { formatLongDate, formatTime, greetingFor } from '../state/time';
import { useNow } from '../state/useNow';

interface Props {
  seniorName: string;
}

/** Day, date and time for gentle orientation, with a greeting that follows the time of day. */
export function DateTimeHeader({ seniorName }: Props) {
  const now = useNow();
  return (
    <header className="senior-header">
      <p className="today">
        <span className="today-part">{formatLongDate(now)}</span>
        <span className="today-dot" aria-hidden="true">
          ·
        </span>
        <span className="today-part">{formatTime(now)}</span>
      </p>
      <h1 className="greeting">
        {greetingFor(now)}, {seniorName}
      </h1>
    </header>
  );
}

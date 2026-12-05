import { useState } from 'react';
import { formatDelay, type ReliabilityCell } from '@transitpulse/shared';
import {
  DAY_NAMES,
  DAY_ORDER,
  formatHour,
  formatPct,
  hourRange,
  ON_TIME_BANDS,
  onTimeBand,
} from '../lib/reliability.js';

/** Fewer arrivals than this in one hour: show the cell, but faded, as "not much data". */
const MIN_CELL_ARRIVALS = 5;

const FULL_DAY = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];

function describe(cell: ReliabilityCell): string {
  const parts = [
    `${FULL_DAY[cell.dayOfWeek]} ${formatHour(cell.hour)}`,
    cell.onTimePct === null
      ? 'no arrivals measured'
      : `${formatPct(cell.onTimePct)} on time (${cell.arrivals} arrivals)`,
  ];
  if (cell.avgDelaySeconds !== null)
    parts.push(`average ${formatDelay(cell.avgDelaySeconds).toLowerCase()}`);
  if (cell.tripsChecked > 0) {
    parts.push(`${cell.ghostTrips} ghost trip(s) of ${cell.tripsChecked} checked`);
  }
  return parts.join(' · ');
}

/**
 * On-time % for each day of the week (rows) and hour of the day (columns).
 * It is a real <table>, so screen readers can read it cell by cell, and every
 * cell prints its number: colour helps you scan, but is never the only clue.
 */
export function ReliabilityHeatmap({ cells }: { cells: ReliabilityCell[] }) {
  const [active, setActive] = useState<ReliabilityCell | null>(null);
  // Columns only for hours with measured arrivals (ghost checks alone don't colour a square).
  const hours = hourRange(cells.filter((c) => c.onTimePct !== null));
  const byKey = new Map(cells.map((c) => [`${c.dayOfWeek}:${c.hour}`, c]));

  if (hours.length === 0) return <p className="note">No history for this route yet.</p>;

  return (
    <figure className="heatmap">
      <figcaption>On time, by day and hour (Calgary time)</figcaption>

      <ul className="heatmap__legend" aria-label="Colour legend">
        {[...ON_TIME_BANDS].reverse().map((b) => (
          <li key={b.label}>
            <span className="heatmap__swatch" style={{ background: b.fill }} aria-hidden="true" />
            {b.label}
          </li>
        ))}
        <li>
          <span className="heatmap__swatch heatmap__swatch--empty" aria-hidden="true" />
          no data
        </li>
      </ul>

      <div className="heatmap__scroll">
        <table onMouseLeave={() => setActive(null)}>
          <thead>
            <tr>
              <th scope="col">
                <span className="visually-hidden">Day</span>
              </th>
              {hours.map((h) => (
                <th key={h} scope="col">
                  {formatHour(h).replace(' ', ' ')}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {DAY_ORDER.map((day) => (
              <tr key={day}>
                <th scope="row">{DAY_NAMES[day]}</th>
                {hours.map((hour) => {
                  const cell = byKey.get(`${day}:${hour}`);
                  if (!cell || cell.onTimePct === null) {
                    return <td key={hour} className="heatmap__cell heatmap__cell--empty" />;
                  }
                  const band = onTimeBand(cell.onTimePct);
                  const few = cell.arrivals < MIN_CELL_ARRIVALS;
                  return (
                    <td
                      key={hour}
                      className={`heatmap__cell${few ? ' heatmap__cell--few' : ''}`}
                      style={{ background: band.fill, color: band.ink }}
                      tabIndex={0}
                      title={describe(cell)}
                      aria-label={describe(cell)}
                      onMouseEnter={() => setActive(cell)}
                      onFocus={() => setActive(cell)}
                    >
                      {Math.round(cell.onTimePct)}
                    </td>
                  );
                })}
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <p className="heatmap__detail" aria-live="polite">
        {active ? describe(active) : 'Point at (or tab to) a square for details.'}
      </p>
      <p className="note">
        Faded squares have fewer than {MIN_CELL_ARRIVALS} measured arrivals, so treat them with
        care.
      </p>
    </figure>
  );
}

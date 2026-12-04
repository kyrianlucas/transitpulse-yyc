/**
 * Turn a delay in seconds into short, rider-friendly text.
 * GTFS-Realtime reports delay in seconds: positive = late, negative = early.
 *
 *   formatDelay(0)    -> "On time"
 *   formatDelay(185)  -> "3 min late"
 *   formatDelay(-90)  -> "2 min early"
 */
export function formatDelay(delaySeconds: number): string {
  // Anything under half a minute either way is "on time" to a rider.
  if (Math.abs(delaySeconds) < 30) return 'On time';

  const minutes = Math.round(Math.abs(delaySeconds) / 60);
  return delaySeconds > 0 ? `${minutes} min late` : `${minutes} min early`;
}

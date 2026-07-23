// Review Analytics — shared helpers for Monthly and Yearly reviews

/**
 * Build a YYYY-MM-DD key from a Date without UTC shifting.
 */
export function toLocalDateKey(d) {
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${y}-${m}-${day}`;
}

export function formatRuntime(totalMin) {
  if (!totalMin || totalMin <= 0) return '0m';
  const h = Math.floor(totalMin / 60);
  const m = totalMin % 60;
  return h > 0 ? `${h}h ${m}m` : `${m}m`;
}

export function matchRatingsToWatched(ratings, periodHistory) {
  // ... (full implementation matching rating keys against watched items)
}

export function computePeriodInsights(history, ratings, metadata, periodStart, periodEnd, allHistory) {
  // ... (full analytics engine computing all period insights)
}

/* One definition of "where am I in this series?" for every screen. */

export function localDay(value = new Date()) {
  const date = new Date(value);
  const pad = number => String(number).padStart(2, '0');
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Imports without a real date arrive empty or at the Unix epoch. */
export function isUndated(watchedAt) {
  const year = new Date(watchedAt ?? '').getFullYear();
  return !Number.isFinite(year) || year <= 1970;
}

export const spacedCode = (season, episode) =>
  `S${String(season ?? 0).padStart(2, '0')} E${String(episode ?? 0).padStart(2, '0')}`;

/** TMDB air dates are plain YYYY-MM-DD, so compare them as local calendar days. */
export function hasAired(airDate) {
  return Boolean(airDate) && airDate <= localDay();
}

/**
 * Unique episodes drive completion; repeat plays are counted separately.
 * A finished show has no "next" episode — rewatching is an explicit choice.
 */
export function summarizeProgress(show, watches = []) {
  const seasons = (show?.seasons || [])
    .filter(season => season.season_number > 0 && season.episode_count > 0)
    .sort((a, b) => a.season_number - b.season_number);

  const episodeWatches = watches.filter(entry => entry.seasonNumber > 0);
  const seen = new Set(episodeWatches.map(entry => `${entry.seasonNumber}:${entry.episodeNumber}`));
  const lastAired = show?.last_episode_to_air;

  const order = [];
  const perSeason = new Map();

  for (const season of seasons) {
    const number = season.season_number;
    const summary = { total: season.episode_count, aired: 0, watched: 0 };

    for (let episode = 1; episode <= season.episode_count; episode++) {
      const aired = !lastAired
        || number < lastAired.season_number
        || (number === lastAired.season_number && episode <= lastAired.episode_number);
      const watched = seen.has(`${number}:${episode}`);

      if (aired || watched) {
        summary.aired++;
        order.push({ sn: number, en: episode, watched });
      }
      if (watched) summary.watched++;
    }

    perSeason.set(number, summary);
  }

  const total = seasons.reduce((sum, season) => sum + season.episode_count, 0);
  const aired = order.length;
  const watched = order.filter(item => item.watched).length;

  const lastWatch = episodeWatches.reduce(
    (latest, entry) => (!latest || entry.watchedAt > latest.watchedAt ? entry : latest), null);

  const lastIndex = lastWatch
    ? order.findIndex(item => item.sn === lastWatch.seasonNumber && item.en === lastWatch.episodeNumber)
    : -1;

  const next = order.slice(lastIndex + 1).find(item => !item.watched)
    || order.find(item => !item.watched)
    || null;

  return {
    total,
    aired,
    watched,
    plays: watches.length,
    rewatches: Math.max(0, episodeWatches.length - seen.size),
    remaining: Math.max(0, aired - watched),
    percent: aired > 0 ? Math.round((watched / aired) * 100) : 0,
    complete: aired > 0 && watched >= aired,
    next: next ? { sn: next.sn, en: next.en } : null,
    lastWatch,
    perSeason,
  };
}

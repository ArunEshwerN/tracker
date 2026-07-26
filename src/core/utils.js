export function uuid() {
  return crypto.randomUUID();
}

export function formatDate(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric' });
}

export function formatDateTime(iso) {
  if (!iso) return '—';
  const d = new Date(iso);
  return d.toLocaleDateString('en-US', { year: 'numeric', month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' });
}

export function formatRuntime(minutes) {
  if (!minutes || minutes <= 0) return '—';
  if (minutes < 60) return `${minutes}m`;
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  return m > 0 ? `${h}h ${m}m` : `${h}h`;
}

export function formatRuntimeSmart(totalMinutes) {
  if (!totalMinutes || totalMinutes <= 0) return '—';
  const minutes = Math.round(totalMinutes);
  if (minutes < 60) return `${minutes}m`;

  const hours = Math.floor(minutes / 60);
  const remMinutes = minutes % 60;
  if (minutes < 1440) return remMinutes > 0 ? `${hours}h ${remMinutes}m` : `${hours}h`;

  const days = Math.floor(minutes / 1440);
  const remHours = Math.floor((minutes % 1440) / 60);
  if (minutes < 10080) return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;

  const weeks = Math.floor(minutes / 10080);
  const remDays = Math.floor((minutes % 10080) / 1440);
  if (minutes < 43200) return remDays > 0 ? `${weeks}w ${remDays}d` : `${weeks}w`;

  const months = Math.floor(minutes / 43200);
  const remWeeks = Math.floor((minutes % 43200) / 10080);
  if (minutes < 525600) return remWeeks > 0 ? `${months}mo ${remWeeks}w` : `${months}mo`;

  const years = Math.floor(minutes / 525600);
  const remMonths = Math.floor((minutes % 525600) / 43200);
  return remMonths > 0 ? `${years}y ${remMonths}mo` : `${years}y`;
}

export function formatRuntimeLong(totalMinutes) {
  if (!totalMinutes || totalMinutes <= 0) return { minutes: 0, hours: '0', days: '0', weeks: '0', months: '0', years: '0' };
  return {
    minutes: totalMinutes,
    hours: (totalMinutes / 60).toFixed(1),
    days: (totalMinutes / 1440).toFixed(1),
    weeks: (totalMinutes / 10080).toFixed(2),
    months: (totalMinutes / 43200).toFixed(2),
    years: (totalMinutes / 525600).toFixed(3),
  };
}

export function debounce(fn, ms = 300) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => fn(...args), ms);
  };
}

export function escapeHtml(str) {
  if (!str) return '';
  return str.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
}

export function truncate(str, len = 150) {
  if (!str || str.length <= len) return str || '';
  return str.slice(0, len) + '…';
}

export function getYear(dateStr) {
  if (!dateStr) return '—';
  return dateStr.slice(0, 4);
}

export function toSlug(value) {
  if (!value) return '';
  return value
    .normalize('NFKD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/&/g, ' and ')
    .replace(/['’]/g, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .replace(/-{2,}/g, '-');
}

export function daysAgo(n) {
  const d = new Date();
  d.setDate(d.getDate() - n);
  d.setHours(0, 0, 0, 0);
  return d;
}

export function isWithinDays(isoDate, n) {
  return new Date(isoDate) >= daysAgo(n);
}

export function groupBy(arr, keyFn) {
  return arr.reduce((acc, item) => {
    const key = keyFn(item);
    (acc[key] = acc[key] || []).push(item);
    return acc;
  }, {});
}

/* ===== presentation helpers ===== */

export function formatTime(iso) {
  if (!iso) return '';
  return new Date(iso).toLocaleTimeString('en-US', {
    hour: 'numeric',
    minute: '2-digit',
    hour12: true,
  });
}

/** "Today", "Yesterday", "4 days ago", "in 2 weeks", … */
export function relativeDay(iso) {
  if (!iso) return '';

  const then = new Date(iso);
  if (Number.isNaN(then.getTime())) return '';

  const startOfDay = date => {
    const copy = new Date(date);
    copy.setHours(0, 0, 0, 0);
    return copy;
  };

  const days = Math.round(
    (startOfDay(then) - startOfDay(new Date())) / 86400000
  );

  if (days === 0) return 'Today';
  if (days === -1) return 'Yesterday';
  if (days === 1) return 'Tomorrow';

  const abs = Math.abs(days);
  const unit =
    abs < 7 ? [abs, 'day'] :
    abs < 31 ? [Math.round(abs / 7), 'week'] :
    abs < 365 ? [Math.round(abs / 30), 'month'] :
    [Math.round(abs / 365), 'year'];

  const label = `${unit[0]} ${unit[1]}${unit[0] === 1 ? '' : 's'}`;
  return days < 0 ? `${label} ago` : `in ${label}`;
}

export function plural(count, singular, pluralForm = `${singular}s`) {
  return `${count} ${count === 1 ? singular : pluralForm}`;
}

export function episodeCode(seasonNumber, episodeNumber) {
  const season = Number(seasonNumber) || 0;
  const episode = Number(episodeNumber) || 0;
  return `S${String(season).padStart(2, '0')}E${String(episode).padStart(2, '0')}`;
}

export function yearRangeLabel(show) {
  const start = show?.first_air_date?.slice(0, 4) || '';
  if (!start) return '';
  const end = show?.status === 'Ended' || show?.status === 'Canceled'
    ? show?.last_air_date?.slice(0, 4) || ''
    : '';
  return end && end !== start ? `${start}–${end}` : `${start}–`;
}

/** Time-of-day greeting used on the dashboard. */
export function greeting(date = new Date()) {
  const hour = date.getHours();
  if (hour < 5) return 'Still up';
  if (hour < 12) return 'Good morning';
  if (hour < 17) return 'Good afternoon';
  if (hour < 22) return 'Good evening';
  return 'Good night';
}

export function chunk(array, size) {
  const out = [];
  for (let i = 0; i < array.length; i += size) out.push(array.slice(i, i + size));
  return out;
}

export function clamp(value, min, max) {
  return Math.min(max, Math.max(min, value));
}

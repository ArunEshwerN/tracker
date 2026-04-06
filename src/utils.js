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

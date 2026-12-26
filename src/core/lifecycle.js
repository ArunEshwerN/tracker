/* Page-scoped teardown: anything a page starts is stopped before the next one. */

let cleanups = [];

export function onCleanup(fn) {
  cleanups.push(fn);
}

export function runCleanup() {
  const pending = cleanups;
  cleanups = [];
  pending.forEach(fn => {
    try { fn(); } catch (error) { console.warn('Cleanup failed:', error); }
  });
}

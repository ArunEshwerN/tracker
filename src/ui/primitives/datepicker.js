/* Custom Apple TV-style date picker layered over a native <input type="date">.
   The native input stays in the DOM as the value source, so pages keep reading
   .value and listening for input/change events without changes. */

import { openPopover, closePopover, isPopoverOpenFor } from './popover.js';
import { icon } from '../icons.js';
import { escapeHtml } from '../../core/utils.js';

const ISO_DAY = /^\d{4}-\d{2}-\d{2}$/;
const WEEKDAYS = ['Su', 'Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa'];
const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

const displayFmt = new Intl.DateTimeFormat('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
const monthYearFmt = new Intl.DateTimeFormat('en-US', { month: 'long', year: 'numeric' });
const fullDayFmt = new Intl.DateTimeFormat('en-US', { weekday: 'long', month: 'long', day: 'numeric', year: 'numeric' });

function pad(n) {
  return String(n).padStart(2, '0');
}

function toIso(date) {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

function parseIso(str) {
  if (!ISO_DAY.test(str || '')) return null;
  const [y, m, d] = str.split('-').map(Number);
  const date = new Date(y, m - 1, d);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) return null;
  return date;
}

function todayIso() {
  return toIso(new Date());
}

function formatTriggerDate(iso) {
  const date = parseIso(iso);
  return date ? displayFmt.format(date) : 'Select date';
}

function labelFor(input) {
  return input.getAttribute('aria-label')
    || (input.id && document.querySelector(`label[for="${input.id}"]`)?.textContent.trim())
    || input.closest('label')?.querySelector('.label')?.textContent.trim()
    || 'Choose a date';
}

function isOutOfRange(iso, min, max) {
  if (min && iso < min) return true;
  if (max && iso > max) return true;
  return false;
}

function addMonths(year, month, delta) {
  const next = new Date(year, month + delta, 1);
  return { year: next.getFullYear(), month: next.getMonth() };
}

function addDaysToIso(iso, delta) {
  const date = parseIso(iso) || new Date();
  date.setDate(date.getDate() + delta);
  return toIso(date);
}

function enhanceDateInput(input) {
  if (input.dataset.dp) return;
  input.dataset.dp = '1';

  const wrap = document.createElement('span');
  wrap.className = 'dp';

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'dp__trigger';
  trigger.setAttribute('aria-haspopup', 'dialog');
  trigger.setAttribute('aria-expanded', 'false');

  const name = labelFor(input);

  input.before(wrap);
  wrap.append(input, trigger);
  input.classList.add('dp__native');
  input.tabIndex = -1;
  input.setAttribute('aria-hidden', 'true');

  const sync = () => {
    const val = input.value;
    const text = formatTriggerDate(val);
    trigger.innerHTML = `<span class="dp__value ${val ? '' : 'is-placeholder'}">${escapeHtml(text)}</span>${icon('calendar')}`;
    trigger.setAttribute('aria-label', `${name}: ${text}`);
    trigger.disabled = input.disabled;
  };

  // Mirror programmatic `input.value = x` updates onto the visible trigger.
  const native = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value');
  Object.defineProperty(input, 'value', {
    configurable: true,
    get: () => native.get.call(input),
    set: value => { native.set.call(input, value); sync(); },
  });

  input.addEventListener('change', sync);
  input.addEventListener('input', sync);
  new MutationObserver(sync).observe(input, { attributes: true, attributeFilter: ['disabled', 'value'] });

  const explicitLabel = input.id && document.querySelector(`label[for="${input.id}"]`);
  const wrappingLabel = input.closest('label');
  if (explicitLabel) {
    explicitLabel.addEventListener('click', event => {
      event.preventDefault();
      trigger.focus();
    });
  } else if (wrappingLabel) {
    wrappingLabel.addEventListener('click', event => {
      if (wrap.contains(event.target)) return;
      event.preventDefault();
      trigger.focus();
    });
  }

  trigger.addEventListener('click', event => {
    event.preventDefault();
    if (isPopoverOpenFor(trigger)) closePopover(true);
    else open(input, trigger, name);
  });

  trigger.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      open(input, trigger, name);
    }
  });

  sync();
}

function buildCalendarDays(year, month) {
  const first = new Date(year, month, 1);
  const startOffset = first.getDay();
  const start = new Date(year, month, 1 - startOffset);
  const cells = [];

  for (let i = 0; i < 42; i++) {
    const date = new Date(start.getFullYear(), start.getMonth(), start.getDate() + i);
    cells.push({
      iso: toIso(date),
      day: date.getDate(),
      outside: date.getMonth() !== month,
      label: fullDayFmt.format(date),
    });
  }
  return cells;
}

function open(input, trigger, name) {
  const today = todayIso();
  const min = ISO_DAY.test(input.min) ? input.min : '';
  const max = ISO_DAY.test(input.max) ? input.max : '';
  const clearable = input.dataset.clearable === 'true';

  const initialDate = parseIso(input.value) || parseIso(today);
  let viewYear = initialDate.getFullYear();
  let viewMonth = initialDate.getMonth();
  let focusedIso = input.value && parseIso(input.value) ? input.value : today;
  let mode = 'days'; // 'days' | 'months'

  const panel = document.createElement('div');
  panel.className = 'dp-panel';
  panel.setAttribute('role', 'dialog');
  panel.setAttribute('aria-label', name);

  const commit = iso => {
    if (iso && isOutOfRange(iso, min, max)) return;
    const changed = iso !== input.value;
    input.value = iso;
    closePopover(true);
    if (changed) {
      input.dispatchEvent(new Event('input', { bubbles: true }));
      input.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  const render = ({ focusDay = false, focusHeader = false } = {}) => {
    const selected = input.value;
    const heading = mode === 'days'
      ? monthYearFmt.format(new Date(viewYear, viewMonth, 1))
      : String(viewYear);

    const body = mode === 'days'
      ? `<div class="dp__dow" aria-hidden="true">${WEEKDAYS.map(d => `<span>${d}</span>`).join('')}</div>
         <div class="dp__grid" role="grid" aria-label="${escapeHtml(heading)}">
           ${buildCalendarDays(viewYear, viewMonth).map(cell => {
             const disabled = isOutOfRange(cell.iso, min, max);
             const isSelected = cell.iso === selected;
             const isToday = cell.iso === today;
             const classes = [
               'dp__day',
               cell.outside ? 'is-outside' : '',
               isToday ? 'is-today' : '',
               isSelected ? 'is-selected' : '',
             ].filter(Boolean).join(' ');
             return `<button type="button" class="${classes}" data-iso="${cell.iso}"
                       tabindex="${cell.iso === focusedIso ? '0' : '-1'}"
                       aria-label="${escapeHtml(cell.label)}"
                       aria-selected="${isSelected}"
                       ${isToday ? 'aria-current="date"' : ''}
                       ${disabled ? 'disabled aria-disabled="true"' : ''}>${cell.day}</button>`;
           }).join('')}
         </div>`
      : `<div class="dp__months" role="grid" aria-label="Choose month in ${viewYear}">
           ${MONTHS.map((label, index) => {
             const isCurrent = index === viewMonth;
             const isThisMonth = viewYear === new Date().getFullYear() && index === new Date().getMonth();
             const classes = ['dp__month', isCurrent ? 'is-selected' : '', isThisMonth ? 'is-today' : ''].filter(Boolean).join(' ');
             return `<button type="button" class="${classes}" data-month="${index}" aria-selected="${isCurrent}">${label}</button>`;
           }).join('')}
         </div>`;

    const todayDisabled = isOutOfRange(today, min, max);

    panel.innerHTML = `
      <div class="pop__title">${escapeHtml(name)}</div>
      <div class="dp__head">
        <button type="button" class="dp__title" data-action="mode" aria-label="${mode === 'days' ? 'Choose month and year' : 'Back to calendar'}">
          <span>${escapeHtml(heading)}</span>${icon('chevDown')}
        </button>
        <div class="dp__nav">
          <button type="button" class="dp__navbtn" data-action="prev" aria-label="${mode === 'days' ? 'Previous month' : 'Previous year'}">${icon('chevLeft')}</button>
          <button type="button" class="dp__navbtn" data-action="next" aria-label="${mode === 'days' ? 'Next month' : 'Next year'}">${icon('chevRight')}</button>
        </div>
      </div>
      ${body}
      <div class="dp__foot">
        ${clearable && selected
          ? '<button type="button" class="dp__footbtn" data-action="clear">Clear</button>'
          : '<span></span>'}
        <button type="button" class="dp__footbtn dp__footbtn--accent" data-action="today" ${todayDisabled ? 'disabled' : ''}>Today</button>
      </div>`;

    panel.classList.toggle('is-months', mode === 'months');

    if (focusDay && mode === 'days') {
      panel.querySelector(`[data-iso="${focusedIso}"]`)?.focus({ preventScroll: true });
    } else if (focusHeader) {
      panel.querySelector('[data-action="mode"]')?.focus({ preventScroll: true });
    }
  };

  let popover = null;

  panel.addEventListener('click', event => {
    const actionBtn = event.target.closest('[data-action]');
    if (actionBtn) {
      const action = actionBtn.dataset.action;
      if (action === 'mode') {
        mode = mode === 'days' ? 'months' : 'days';
        render({ focusHeader: true });
        popover?.place();
      } else if (action === 'prev' || action === 'next') {
        const delta = action === 'prev' ? -1 : 1;
        if (mode === 'days') {
          ({ year: viewYear, month: viewMonth } = addMonths(viewYear, viewMonth, delta));
        } else {
          viewYear += delta;
        }
        render();
        panel.querySelector(`[data-action="${action}"]`)?.focus({ preventScroll: true });
      } else if (action === 'today') {
        commit(today);
      } else if (action === 'clear') {
        commit('');
      }
      return;
    }

    const dayBtn = event.target.closest('[data-iso]');
    if (dayBtn && !dayBtn.disabled) {
      commit(dayBtn.dataset.iso);
      return;
    }

    const monthBtn = event.target.closest('[data-month]');
    if (monthBtn) {
      viewMonth = Number(monthBtn.dataset.month);
      mode = 'days';
      const clamped = new Date(viewYear, viewMonth, Math.min(
        parseIso(focusedIso)?.getDate() || 1,
        new Date(viewYear, viewMonth + 1, 0).getDate(),
      ));
      focusedIso = toIso(clamped);
      render({ focusDay: true });
      popover?.place();
    }
  });

  panel.addEventListener('keydown', event => {
    event.stopPropagation();

    if (event.key === 'Escape') {
      event.preventDefault();
      if (mode === 'months') {
        mode = 'days';
        render({ focusDay: true });
      } else {
        closePopover(true);
      }
      return;
    }

    if (mode !== 'days') return;

    const moves = {
      ArrowLeft: () => addDaysToIso(focusedIso, -1),
      ArrowRight: () => addDaysToIso(focusedIso, 1),
      ArrowUp: () => addDaysToIso(focusedIso, -7),
      ArrowDown: () => addDaysToIso(focusedIso, 7),
    };

    if (moves[event.key]) {
      event.preventDefault();
      focusedIso = moves[event.key]();
      const target = parseIso(focusedIso);
      if (target) {
        viewYear = target.getFullYear();
        viewMonth = target.getMonth();
      }
      render({ focusDay: true });
    } else if (event.key === 'PageUp' || event.key === 'PageDown') {
      event.preventDefault();
      const step = event.key === 'PageUp' ? -1 : 1;
      if (event.shiftKey) viewYear += step;
      else ({ year: viewYear, month: viewMonth } = addMonths(viewYear, viewMonth, step));
      const cur = parseIso(focusedIso)?.getDate() || 1;
      const lastDay = new Date(viewYear, viewMonth + 1, 0).getDate();
      focusedIso = toIso(new Date(viewYear, viewMonth, Math.min(cur, lastDay)));
      render({ focusDay: true });
    } else if ((event.key === 'Enter' || event.key === ' ') && event.target.dataset.iso) {
      event.preventDefault();
      commit(event.target.dataset.iso);
    }
  });

  render();

  popover = openPopover({
    anchor: trigger,
    panel,
    align: 'start',
    onClose: () => trigger.setAttribute('aria-expanded', 'false'),
  });
  trigger.setAttribute('aria-expanded', 'true');

  const touch = window.matchMedia('(pointer: coarse)').matches;
  if (!touch) {
    panel.querySelector(`[data-iso="${focusedIso}"]`)?.focus({ preventScroll: true });
  }
}

/** Upgrades every <input type="date">, including ones rendered later. Call once at boot. */
export function initDatePickers() {
  const scan = root => {
    if (root.matches?.('input[type="date"]')) enhanceDateInput(root);
    root.querySelectorAll?.('input[type="date"]').forEach(enhanceDateInput);
  };

  scan(document);

  new MutationObserver(records => {
    for (const record of records) {
      record.addedNodes.forEach(node => { if (node.nodeType === 1) scan(node); });
    }
  }).observe(document.body, { childList: true, subtree: true });
}

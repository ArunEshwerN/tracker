/* Custom dropdown layered over a native <select>. The select stays in the DOM
   as the value source, so pages keep reading .value and listening for change. */

import { openPopover, closePopover, isPopoverOpenFor } from './popover.js';
import { icon } from '../icons.js';
import { escapeHtml } from '../../core/utils.js';

const SEARCH_THRESHOLD = 12;
let uid = 0;

function labelFor(select) {
  return select.getAttribute('aria-label')
    || (select.id && document.querySelector(`label[for="${select.id}"]`)?.textContent.trim())
    || 'Choose an option';
}

function enhanceSelect(select) {
  if (select.dataset.dd || select.multiple || select.size > 1) return;
  select.dataset.dd = '1';

  const wrap = document.createElement('span');
  wrap.className = 'dd';
  const style = select.getAttribute('style');
  if (style) wrap.setAttribute('style', style);
  if (select.classList.contains('review-nav__select')) wrap.classList.add('review-nav__select');

  const trigger = document.createElement('button');
  trigger.type = 'button';
  trigger.className = 'dd__trigger';
  trigger.setAttribute('role', 'combobox');
  trigger.setAttribute('aria-haspopup', 'listbox');
  trigger.setAttribute('aria-expanded', 'false');

  const name = labelFor(select);

  select.before(wrap);
  wrap.append(select, trigger);
  select.classList.add('dd__native');
  select.tabIndex = -1;
  select.setAttribute('aria-hidden', 'true');

  const sync = () => {
    const text = select.options[select.selectedIndex]?.textContent.trim() || '';
    trigger.innerHTML = `<span class="dd__value">${escapeHtml(text)}</span>${icon('chevDown')}`;
    trigger.setAttribute('aria-label', `${name}: ${text}`);
    trigger.disabled = select.disabled;
  };

  // Programmatic `select.value = x` fires no event, so mirror it here.
  const native = Object.getOwnPropertyDescriptor(HTMLSelectElement.prototype, 'value');
  Object.defineProperty(select, 'value', {
    configurable: true,
    get: () => native.get.call(select),
    set: value => { native.set.call(select, value); sync(); },
  });

  select.addEventListener('change', sync);
  new MutationObserver(sync).observe(select, { childList: true, subtree: true, attributes: true });

  document.querySelector(select.id ? `label[for="${select.id}"]` : null)
    ?.addEventListener('click', event => { event.preventDefault(); trigger.focus(); });

  trigger.addEventListener('click', () => {
    if (isPopoverOpenFor(trigger)) closePopover(true);
    else open(select, trigger, name);
  });

  trigger.addEventListener('keydown', event => {
    if (['ArrowDown', 'ArrowUp'].includes(event.key)) {
      event.preventDefault();
      open(select, trigger, name);
    } else if (event.key.length === 1 && event.key !== ' ' && !event.ctrlKey && !event.metaKey && !event.altKey) {
      event.preventDefault();
      event.stopPropagation();
      open(select, trigger, name, event.key);
    }
  });

  sync();
}

function open(select, trigger, name, typed = '') {
  const id = `dd-${++uid}`;
  const options = [...select.options];
  const searchable = options.length > SEARCH_THRESHOLD;

  const panel = document.createElement('div');
  panel.className = 'dd-panel';
  panel.innerHTML = `
    <div class="pop__title">${escapeHtml(name)}</div>
    ${searchable
      ? `<input type="search" class="pop__search" placeholder="Search…" aria-label="Search options"
                aria-controls="${id}" autocomplete="off">`
      : ''}
    <div class="pop__list" role="listbox" id="${id}" tabindex="-1" aria-label="${escapeHtml(name)}">
      ${options.map((option, index) => `
        <div class="pop__item" role="option" id="${id}-${index}" data-index="${index}"
             aria-selected="${index === select.selectedIndex}" aria-disabled="${option.disabled}">
          <span>${escapeHtml(option.textContent.trim())}</span>${icon('check')}
        </div>`).join('')}
      <div class="pop__empty" hidden>No matches</div>
    </div>`;

  const list = panel.querySelector('.pop__list');
  const search = panel.querySelector('.pop__search');
  const items = [...list.querySelectorAll('[role="option"]')];
  const focusTarget = search || list;
  let active = Math.max(0, select.selectedIndex);
  let buffer = '';
  let bufferTimer = null;

  const usable = () => items.filter(item => !item.hidden && item.getAttribute('aria-disabled') !== 'true');

  const highlight = (item, scroll = true) => {
    if (!item) return;
    items.forEach(other => other.classList.toggle('is-active', other === item));
    active = Number(item.dataset.index);
    focusTarget.setAttribute('aria-activedescendant', item.id);
    if (scroll) item.scrollIntoView({ block: 'nearest' });
  };

  const step = delta => {
    const pool = usable();
    if (!pool.length) return;
    const at = pool.indexOf(items[active]);
    highlight(pool[at < 0 ? 0 : Math.max(0, Math.min(pool.length - 1, at + delta))]);
  };

  const choose = index => {
    const changed = index !== select.selectedIndex;
    select.selectedIndex = index;
    closePopover(true);
    if (changed) {
      select.dispatchEvent(new Event('input', { bubbles: true }));
      select.dispatchEvent(new Event('change', { bubbles: true }));
    }
  };

  const typeAhead = key => {
    clearTimeout(bufferTimer);
    buffer += key.toLowerCase();
    bufferTimer = setTimeout(() => { buffer = ''; }, 600);
    highlight(usable().find(item => item.textContent.trim().toLowerCase().startsWith(buffer)));
  };

  const filter = () => {
    const query = search.value.trim().toLowerCase();
    items.forEach(item => { item.hidden = !item.textContent.toLowerCase().includes(query); });
    panel.querySelector('.pop__empty').hidden = usable().length > 0;
    highlight(usable()[0]);
  };

  search?.addEventListener('input', event => { event.stopPropagation(); filter(); });
  search?.addEventListener('change', event => event.stopPropagation());

  list.addEventListener('click', event => {
    const item = event.target.closest('[role="option"]');
    if (item && item.getAttribute('aria-disabled') !== 'true') choose(Number(item.dataset.index));
  });

  list.addEventListener('pointermove', event => {
    const item = event.target.closest('[role="option"]');
    if (item) highlight(item, false);
  });

  panel.addEventListener('keydown', event => {
    event.stopPropagation();

    if (event.key === 'ArrowDown') { event.preventDefault(); step(1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); step(-1); }
    else if (event.key === 'Home' && !search) { event.preventDefault(); highlight(usable()[0]); }
    else if (event.key === 'End' && !search) { event.preventDefault(); highlight(usable().at(-1)); }
    else if (event.key === 'Enter' || (event.key === ' ' && !search)) {
      event.preventDefault();
      if (items[active] && !items[active].hidden) choose(active);
    }
    else if (event.key === 'Escape') { event.preventDefault(); closePopover(true); }
    else if (event.key === 'Tab') { event.preventDefault(); closePopover(true); }
    else if (!search && event.key.length === 1 && !event.ctrlKey && !event.metaKey) typeAhead(event.key);
  });

  openPopover({
    anchor: trigger,
    panel,
    matchWidth: true,
    onClose: () => trigger.setAttribute('aria-expanded', 'false'),
  });
  trigger.setAttribute('aria-expanded', 'true');

  highlight(items[active], false);
  items[active]?.scrollIntoView({ block: 'center' });

  const touch = window.matchMedia('(pointer: coarse)').matches;
  (search && !touch ? search : list).focus({ preventScroll: true });

  if (typed) {
    if (search) { search.value = typed; filter(); }
    else typeAhead(typed);
  }
}

/** Upgrades every select, including ones rendered later. Call once at boot. */
export function initDropdowns() {
  const scan = root => {
    if (root.matches?.('select')) enhanceSelect(root);
    root.querySelectorAll?.('select').forEach(enhanceSelect);
  };

  scan(document);

  new MutationObserver(records => {
    for (const record of records) {
      record.addedNodes.forEach(node => { if (node.nodeType === 1) scan(node); });
    }
  }).observe(document.body, { childList: true, subtree: true });
}

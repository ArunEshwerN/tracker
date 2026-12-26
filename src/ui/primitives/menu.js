/* Action menu. Items: { label, icon, run, href, checked, danger }, 'separator',
   or { heading }. Falsy entries are skipped. */

import { openPopover, closePopover, isPopoverOpenFor } from './popover.js';
import { icon } from '../icons.js';
import { escapeHtml } from '../../core/utils.js';

export function openMenu(anchor, items, { label = 'Actions', align = 'end' } = {}) {
  if (isPopoverOpenFor(anchor)) { closePopover(true); return; }

  const entries = items.filter(Boolean);
  const panel = document.createElement('div');
  panel.className = 'menu-panel';

  panel.innerHTML = `
    <div class="pop__title">${escapeHtml(label)}</div>
    <div class="pop__list" role="menu" aria-label="${escapeHtml(label)}">
      ${entries.map((item, index) => {
        if (item === 'separator') return '<div class="pop__sep" role="separator"></div>';
        if (item.heading) return `<div class="pop__heading">${escapeHtml(item.heading)}</div>`;

        const body = `${item.icon ? icon(item.icon) : '<span class="pop__blank"></span>'}
          <span>${escapeHtml(item.label)}</span>
          ${item.checked ? icon('check') : item.href ? icon('external') : ''}`;
        const cls = `pop__item ${item.danger ? 'pop__item--danger' : ''}`;

        return item.href
          ? `<a class="${cls}" role="menuitem" href="${item.href}" target="_blank" rel="noopener"
                data-index="${index}">${body}</a>`
          : `<button type="button" class="${cls}" data-index="${index}"
                     role="${item.checked === undefined ? 'menuitem' : 'menuitemradio'}"
                     ${item.checked === undefined ? '' : `aria-checked="${item.checked}"`}>${body}</button>`;
      }).join('')}
    </div>`;

  const nodes = [...panel.querySelectorAll('[data-index]')];

  panel.addEventListener('click', event => {
    const node = event.target.closest('[data-index]');
    if (!node) return;

    const item = entries[Number(node.dataset.index)];
    closePopover(true);
    item.run?.();
  });

  panel.addEventListener('keydown', event => {
    event.stopPropagation();
    const at = nodes.indexOf(document.activeElement);
    const go = index => nodes[(index + nodes.length) % nodes.length]?.focus();

    if (event.key === 'ArrowDown') { event.preventDefault(); go(at + 1); }
    else if (event.key === 'ArrowUp') { event.preventDefault(); go(at - 1); }
    else if (event.key === 'Home') { event.preventDefault(); go(0); }
    else if (event.key === 'End') { event.preventDefault(); go(-1); }
    else if (event.key === 'Escape' || event.key === 'Tab') { event.preventDefault(); closePopover(true); }
  });

  anchor.setAttribute('aria-haspopup', 'menu');
  anchor.setAttribute('aria-expanded', 'true');
  openPopover({ anchor, panel, align, onClose: () => anchor.setAttribute('aria-expanded', 'false') });
  nodes[0]?.focus({ preventScroll: true });
}

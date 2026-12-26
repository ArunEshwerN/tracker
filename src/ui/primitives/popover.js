/* Floating layer shared by dropdowns and menus. On narrow screens it
   becomes a bottom sheet. Only one is open at a time. */

let current = null;

const isSheet = () => window.matchMedia('(max-width: 40rem)').matches;

export function closePopover(restoreFocus = false) {
  current?.close(restoreFocus);
}

export function openPopover({ anchor, panel, align = 'start', matchWidth = false, onClose }) {
  closePopover();

  const sheet = isSheet();
  const layer = document.createElement('div');
  layer.className = `pop-layer ${sheet ? 'pop-layer--sheet' : ''}`;
  panel.classList.add('pop');
  layer.appendChild(panel);

  // Stay inside an open dialog so its focus trap includes the popover.
  (anchor.closest('.modal-overlay') || document.body).appendChild(layer);

  const place = () => {
    if (sheet || !anchor.isConnected) return;

    const box = anchor.getBoundingClientRect();
    const gap = 6;
    const margin = 8;

    if (matchWidth) panel.style.minWidth = `${box.width}px`;
    panel.style.maxHeight = '';

    const below = window.innerHeight - box.bottom - gap - margin;
    const above = box.top - gap - margin;
    const height = panel.offsetHeight;
    const up = height > below && above > below;
    const max = Math.max(160, Math.min(420, up ? above : below));
    panel.style.maxHeight = `${max}px`;

    const width = panel.offsetWidth;
    let left = align === 'end' ? box.right - width : box.left;
    left = Math.max(margin, Math.min(left, window.innerWidth - width - margin));

    panel.style.left = `${left}px`;
    panel.style.top = `${up ? Math.max(margin, box.top - gap - panel.offsetHeight) : box.bottom + gap}px`;
    panel.classList.toggle('pop--up', up);
  };

  const onPointerDown = event => {
    if (panel.contains(event.target) || anchor.contains(event.target)) return;
    close(false);
  };

  const onScroll = event => {
    if (!panel.contains(event.target)) place();
  };

  const onRoute = () => close(false);

  function close(restoreFocus = false) {
    if (current?.close !== close) return;
    current = null;
    layer.remove();
    document.removeEventListener('pointerdown', onPointerDown, true);
    window.removeEventListener('resize', place);
    window.removeEventListener('scroll', onScroll, true);
    window.removeEventListener('hashchange', onRoute);
    onClose?.();
    if (restoreFocus && anchor.isConnected) anchor.focus();
  }

  current = { close, anchor };
  place();

  document.addEventListener('pointerdown', onPointerDown, true);
  window.addEventListener('resize', place);
  window.addEventListener('scroll', onScroll, true);
  window.addEventListener('hashchange', onRoute);

  return { close, place };
}

export const isPopoverOpenFor = anchor => current?.anchor === anchor;

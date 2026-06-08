export function showModal(title, bodyHtml, footerHtml = '') {
  hideModal();
  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `<div class="modal">
    <div class="modal__header">
      <div class="modal__title">${title}</div>
      <button class="modal__close" id="modal-close">✕</button>
    </div>
    <div class="modal__body">${bodyHtml}</div>
    ${footerHtml ? `<div class="modal__footer">${footerHtml}</div>` : ''}
  </div>`;
  document.body.appendChild(overlay);
  overlay.querySelector('#modal-close').addEventListener('click', hideModal);
  overlay.addEventListener('click', (e) => { if (e.target === overlay) hideModal(); });
  return overlay;
}

export function hideModal() {
  document.querySelectorAll('.modal-overlay').forEach(el => el.remove());
}

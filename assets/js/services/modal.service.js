import { escapeAttr, icon, refreshIcons } from '../utils/dom.js';

/**
 * Modale accessible et réutilisable (recherche, profil, formulaires admin, confirmations).
 * - ferme au clic sur le fond, via [data-modal-close] ou Échap ;
 * - piège le focus clavier dans la modale ;
 * - verrouille le défilement de la page ;
 * - restaure le focus sur l'élément déclencheur à la fermeture.
 */

let activeModal = null;

const FOCUSABLE =
  'a[href], button:not([disabled]), input:not([disabled]):not([type="hidden"]), select:not([disabled]), textarea:not([disabled]), [tabindex]:not([tabindex="-1"])';

function getFocusable(panel) {
  return Array.from(panel.querySelectorAll(FOCUSABLE)).filter(
    (el) => el.offsetParent !== null || el === document.activeElement
  );
}

export function openModal({
  content = '',
  size = 'md',
  label = '',
  className = '',
  onMount = null,
  onClose = null
} = {}) {
  closeModal('replaced');

  const root = document.getElementById('overlay-root');
  if (!root) throw new Error('Conteneur de modale introuvable.');

  const previousFocus = document.activeElement instanceof HTMLElement ? document.activeElement : null;

  const overlay = document.createElement('div');
  overlay.className = 'modal-overlay';
  overlay.innerHTML = `
    <div class="modal modal--${escapeAttr(size)}${className ? ` ${escapeAttr(className)}` : ''}" role="dialog" aria-modal="true" aria-label="${escapeAttr(label || 'Fenêtre de dialogue')}" tabindex="-1">
      <button type="button" class="modal__close" data-modal-close aria-label="Fermer la fenêtre">${icon('X', 18)}</button>
      <div class="modal__content">${content}</div>
    </div>
  `;

  root.appendChild(overlay);
  document.body.classList.add('modal-open');

  const panel = overlay.querySelector('.modal');
  refreshIcons(overlay);

  const onKeydown = (event) => {
    if (!activeModal || activeModal.overlay !== overlay) return;

    if (event.key === 'Escape') {
      event.preventDefault();
      closeModal('escape');
      return;
    }

    if (event.key === 'Tab') {
      const focusable = getFocusable(panel);
      if (!focusable.length) {
        event.preventDefault();
        panel.focus();
        return;
      }
      const first = focusable[0];
      const last = focusable[focusable.length - 1];
      const current = document.activeElement;

      if (event.shiftKey) {
        if (current === first || !panel.contains(current)) {
          event.preventDefault();
          last.focus();
        }
      } else if (current === last || !panel.contains(current)) {
        event.preventDefault();
        first.focus();
      }
    }
  };

  const onClick = (event) => {
    if (event.target === overlay) {
      closeModal('backdrop');
      return;
    }
    if (event.target instanceof Element && event.target.closest('[data-modal-close]')) {
      event.preventDefault();
      closeModal('button');
    }
  };

  overlay.addEventListener('mousedown', onClick);
  document.addEventListener('keydown', onKeydown, true);

  const api = {
    overlay,
    panel,
    close: (reason = 'api') => closeModal(reason),
    replaceContent(html) {
      const contentEl = panel.querySelector('.modal__content');
      if (contentEl) {
        contentEl.innerHTML = html;
        refreshIcons(panel);
      }
    }
  };

  activeModal = { overlay, panel, previousFocus, onClose, onKeydown };

  // Animation d'ouverture
  requestAnimationFrame(() => overlay.classList.add('is-open'));

  if (typeof onMount === 'function') {
    onMount(panel, api);
  }

  // Focus initial : premier champ de saisie visible, sinon la modale.
  const focusTarget =
    panel.querySelector('[data-autofocus]') || getFocusable(panel)[0] || panel;
  window.setTimeout(() => {
    if (activeModal?.overlay === overlay) focusTarget.focus({ preventScroll: true });
  }, 30);

  return api;
}

export function closeModal(reason = 'dismiss') {
  const current = activeModal;
  if (!current) return;
  activeModal = null;

  document.removeEventListener('keydown', current.onKeydown, true);
  current.overlay.classList.remove('is-open');
  current.overlay.classList.add('is-closing');
  document.body.classList.remove('modal-open');

  const overlay = current.overlay;
  window.setTimeout(() => overlay.remove(), 190);

  if (current.previousFocus && document.contains(current.previousFocus)) {
    current.previousFocus.focus({ preventScroll: true });
  }
  if (typeof current.onClose === 'function') {
    current.onClose(reason);
  }
}

export function isModalOpen() {
  return Boolean(activeModal);
}

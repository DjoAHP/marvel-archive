import { APP_CONFIG, FIREBASE_CONFIG } from '../config/app.config.js';
import { getState } from '../core/store.js';
import {
  resetDemoProgress,
  erasePersonalProgress,
  signInWithGoogleAccount,
  signOutAccount
} from '../core/actions.js';
import { canAccessAdmin, authService } from '../services/auth.service.js';
import { getStats } from '../data/catalog.service.js';
import { openModal, closeModal } from '../services/modal.service.js';
import { escapeHtml, icon } from '../utils/dom.js';
import { initials } from '../utils/format.js';

/**
 * Modale de profil / session.
 *
 * - Firebase désactivé : branche démo locale strictement identique à la Phase 1
 *   (session locale, réinitialisation du profil de démonstration).
 * - Firebase activé : invité (connexion Google, effacement local) ou connecté
 *   (email, déconnexion, effacement de la progression du compte), avec des
 *   états de synchronisation toujours réels.
 */
export function openProfileModal() {
  const state = getState();
  if (!FIREBASE_CONFIG.enabled) {
    return openDemoProfileModal(state);
  }
  return openFirebaseProfileModal(state);
}

/* -------------------------------------------------------------------------- */
/* Mode démonstration local (Firebase désactivé) — inchangé Phase 1            */
/* -------------------------------------------------------------------------- */

function openDemoProfileModal(state) {
  const user = state.user || {
    displayName: 'Invité',
    initials: 'MA',
    isDemo: false,
    isAdmin: false,
    provider: 'none'
  };
  const sync = state.sync || { label: 'Stockage local', icon: 'CloudOff', detail: '' };
  const isAdmin = canAccessAdmin(user);
  const stats = getStats(state);
  const seedCount = Object.keys(state.demoSeed || {}).length;
  const personalCount = Object.keys(state.personal || {}).length;

  const sessionLabel = user.isDemo ? 'Session locale de démonstration' : user.pending ? 'Connexion à configurer (Phase 3)' : 'Compte connecté';
  const ownershipLabel = user.isDemo
    ? 'Vos statuts sont enregistrés dans le stockage local de ce navigateur (localStorage).'
    : 'La synchronisation Firestore sera activée en Phase 3.';

  const content = `
    <div class="profile-modal">
      <header class="profile-modal__head">
        <span class="avatar avatar--lg" aria-hidden="true">${escapeHtml(user.initials || initials(user.displayName))}</span>
        <div class="profile-modal__identity">
          <p class="kicker">Profil & session</p>
          <h2 class="profile-modal__name">${escapeHtml(user.displayName)}</h2>
          <p class="profile-modal__session">${escapeHtml(sessionLabel)}${user.email ? ` · ${escapeHtml(user.email)}` : ''}</p>
        </div>
        ${user.isDemo ? '<span class="data-badge data-badge--warning">Démo locale</span>' : '<span class="data-badge data-badge--info">Phase 3</span>'}
      </header>

      <section class="profile-modal__section" aria-labelledby="profile-data-title">
        <h3 class="profile-block__title" id="profile-data-title">${icon('HardDrive', 15)} Où sont stockées vos données ?</h3>
        <dl class="profile-facts">
          <div>
            <dt>Session</dt>
            <dd>${user.isDemo ? 'Aucun compte distant n’est utilisé. Cette session de démonstration est propre à ce navigateur.' : 'Firebase Authentication sera branché en Phase 3.'}</dd>
          </div>
          <div>
            <dt>Progression</dt>
            <dd>${escapeHtml(ownershipLabel)}</dd>
          </div>
          <div>
            <dt>Synchronisation</dt>
            <dd><strong>${escapeHtml(sync.label)}</strong> — ${escapeHtml(sync.detail || 'Aucune synchronisation distante.')}</dd>
          </div>
          <div>
            <dt>Catalogue</dt>
            <dd>Les albums éditoriaux viennent de fichiers JSON (<code>assets/data/</code>) ; vos modifications d’administration restent locales à ce navigateur.</dd>
          </div>
        </dl>
      </section>

      <section class="profile-modal__section" aria-labelledby="profile-stats-title">
        <h3 class="profile-block__title" id="profile-stats-title">${icon('ChartNoAxesColumn', 15)} Votre progression dans ce navigateur</h3>
        <div class="profile-stats">
          <div><strong>${stats.read}</strong><span>lus</span></div>
          <div><strong>${stats.owned}</strong><span>possédés</span></div>
          <div><strong>${stats.toBuy}</strong><span>à acheter</span></div>
          <div><strong>${stats.progress}%</strong><span>du parcours</span></div>
        </div>
        <p class="profile-modal__hint">${icon('Info', 13)} <span>${personalCount} statut${personalCount > 1 ? 's' : ''} enregistré${personalCount > 1 ? 's' : ''} localement${
          state.personalSource === 'demo-seed' || user.isDemo ? ` · profil de démonstration : ${seedCount} albums pré-remplis au premier lancement` : ''
        }.</span></p>
      </section>

      <section class="profile-modal__section" aria-labelledby="profile-next-title">
        <h3 class="profile-block__title" id="profile-next-title">${icon('Rocket', 15)} Et ensuite ?</h3>
        <p class="profile-modal__text">
          La <strong>Phase 3</strong> ajoutera la connexion Google (Firebase Authentication) et la synchronisation Firestore de votre progression.
          Le catalogue, lui, restera consultable sans compte. D'ici là, aucune donnée ne quitte ce navigateur.
        </p>
      </section>

      <div class="profile-reset" id="profile-reset-zone">
        <button type="button" class="btn btn--ghost btn--sm btn--block" id="profile-reset-btn">
          ${icon('RotateCcw', 14)} Réinitialiser la progression de démonstration
        </button>
        <div class="profile-reset__confirm" id="profile-reset-confirm" hidden>
          <p>Remplacer votre progression actuelle par le profil de démonstration (${seedCount} albums) ? Cette action est irréversible.</p>
          <div class="profile-reset__actions">
            <button type="button" class="btn btn--ghost btn--sm" id="profile-reset-cancel">Annuler</button>
            <button type="button" class="btn btn--danger btn--sm" id="profile-reset-confirm-btn">${icon('RotateCcw', 14)} Confirmer la réinitialisation</button>
          </div>
        </div>
      </div>

      <footer class="profile-modal__footer">
        ${isAdmin ? `<a class="btn btn--soft" href="#/admin">${icon('Settings2', 15)} Administration locale</a>` : ''}
        <button type="button" class="btn btn--ghost" data-modal-close>Fermer</button>
      </footer>
    </div>`;

  return openModal({
    content,
    size: 'md',
    label: 'Profil et session',
    onMount(panel) {
      const resetBtn = panel.querySelector('#profile-reset-btn');
      const confirmBox = panel.querySelector('#profile-reset-confirm');
      const cancelBtn = panel.querySelector('#profile-reset-cancel');
      const confirmBtn = panel.querySelector('#profile-reset-confirm-btn');

      resetBtn?.addEventListener('click', () => {
        resetBtn.hidden = true;
        confirmBox.hidden = false;
        confirmBtn?.focus({ preventScroll: true });
      });

      cancelBtn?.addEventListener('click', () => {
        confirmBox.hidden = true;
        resetBtn.hidden = false;
        resetBtn.focus({ preventScroll: true });
      });

      confirmBtn?.addEventListener('click', () => {
        const ok = resetDemoProgress();
        if (ok) closeModal('progress-reset');
      });
    }
  });
}

/* -------------------------------------------------------------------------- */
/* Mode Firebase (Phase 3)                                                     */
/* -------------------------------------------------------------------------- */

function openFirebaseProfileModal(state) {
  const user = state.user || {
    uid: 'guest',
    displayName: 'Invité',
    initials: initials('Invité'),
    email: null,
    isGuest: true,
    isDemo: false
  };
  const connected = Boolean(user && !user.isGuest && !user.isDemo);
  const sync = state.sync || {
    mode: 'initializing',
    label: 'Connexion au service…',
    icon: 'RefreshCw',
    detail: ''
  };
  const stats = getStats(state);
  const personalCount = Object.keys(state.personal || {}).length;

  const blockedByService = !connected && ['initializing', 'config-error', 'sdk-unavailable'].includes(sync.mode);
  let signInHint = '';
  if (!connected && sync.mode === 'initializing') {
    signInHint = 'Connexion au service Firebase en cours…';
  } else if (!connected && sync.mode === 'config-error') {
    signInHint = 'Configuration Firebase incomplète : renseignez assets/js/config/firebase.config.js puis rechargez la page.';
  } else if (!connected && sync.mode === 'sdk-unavailable') {
    signInHint = 'Service Firebase indisponible (hors-ligne sans cache du SDK ou réseau bloqué). La progression locale reste utilisable.';
  }

  const sessionLine = connected
    ? `Compte Google${user.email ? ` · ${escapeHtml(user.email)}` : ''}`
    : 'Mode invité — aucun compte connecté';

  const progressionFact = connected
    ? 'Associée à votre compte Firebase et synchronisée avec Cloud Firestore lorsque l’état ci-dessous l’indique.'
    : 'Stockée dans ce navigateur uniquement (mode invité). Connectez-vous pour la synchroniser.';

  const authSection = connected
    ? `
      <section class="profile-modal__section profile-auth" aria-labelledby="profile-auth-title">
        <h3 class="profile-block__title" id="profile-auth-title">${icon('UserRound', 15)} Compte connecté</h3>
        <p class="profile-modal__text">Vous êtes connecté avec Google. Votre progression est liée à ce compte ; la déconnexion ne l’efface pas de Firebase.</p>
        <button type="button" class="btn btn--ghost btn--block" id="profile-signout-btn">
          ${icon('LogOut', 15)} <span data-btn-label>Se déconnecter</span>
        </button>
      </section>`
    : `
      <section class="profile-modal__section profile-auth" aria-labelledby="profile-auth-title">
        <h3 class="profile-block__title" id="profile-auth-title">${icon('LogIn', 15)} Connexion Google</h3>
        <p class="profile-modal__text">Le catalogue reste consultable sans compte. Connectez-vous avec Google pour synchroniser votre progression entre vos appareils.</p>
        <button type="button" class="btn btn--primary btn--block" id="profile-signin-btn" ${blockedByService ? 'disabled' : ''}>
          ${icon('LogIn', 15)} <span data-btn-label>Se connecter avec Google</span>
        </button>
        <p class="profile-modal__hint profile-modal__hint--auth">${icon('Info', 13)} <span>${
          blockedByService
            ? escapeHtml(signInHint)
            : 'Si une progression invitée existe dans ce navigateur, elle sera importée automatiquement par album : la version la plus récente est conservée.'
        }</span></p>
      </section>`;

  const eraseLabel = connected ? 'Effacer ma progression du compte' : 'Effacer ma progression locale';
  const eraseConfirmText = connected
    ? 'Effacer définitivement la progression enregistrée dans votre compte Firebase (Cloud Firestore) ? Cette action est irréversible.'
    : 'Effacer définitivement votre progression enregistrée dans ce navigateur (mode invité) ? Cette action est irréversible.';

  const content = `
    <div class="profile-modal">
      <header class="profile-modal__head">
        <span class="avatar avatar--lg" aria-hidden="true">${escapeHtml(user.initials || initials(user.displayName))}</span>
        <div class="profile-modal__identity">
          <p class="kicker">Profil & session</p>
          <h2 class="profile-modal__name">${escapeHtml(user.displayName)}</h2>
          <p class="profile-modal__session">${sessionLine}</p>
        </div>
        ${
          connected
            ? '<span class="data-badge data-badge--success">Compte connecté</span>'
            : '<span class="data-badge data-badge--info">Mode invité</span>'
        }
      </header>

      <section class="profile-modal__section" aria-labelledby="profile-data-title">
        <h3 class="profile-block__title" id="profile-data-title">${icon('HardDrive', 15)} Où sont stockées vos données ?</h3>
        <dl class="profile-facts">
          <div>
            <dt>Session</dt>
            <dd>${
              connected
                ? `Connecté avec Google${user.email ? ` (${escapeHtml(user.email)})` : ''}.`
                : 'Aucun compte connecté : la progression est propre à ce navigateur.'
            }</dd>
          </div>
          <div>
            <dt>Progression</dt>
            <dd>${progressionFact}</dd>
          </div>
          <div>
            <dt>Synchronisation</dt>
            <dd><strong>${escapeHtml(sync.label)}</strong> — ${escapeHtml(sync.detail || '')}</dd>
          </div>
          <div>
            <dt>Catalogue</dt>
            <dd>Les albums éditoriaux viennent de fichiers JSON (<code>assets/data/</code>) et restent consultables sans compte. Les surcharges d’administration sont publiées dans Cloud Firestore pour tous les visiteurs.</dd>
          </div>
        </dl>
      </section>

      ${authSection}

      <section class="profile-modal__section" aria-labelledby="profile-stats-title">
        <h3 class="profile-block__title" id="profile-stats-title">${icon('ChartNoAxesColumn', 15)} Votre progression</h3>
        <div class="profile-stats">
          <div><strong>${stats.read}</strong><span>lus</span></div>
          <div><strong>${stats.owned}</strong><span>possédés</span></div>
          <div><strong>${stats.toBuy}</strong><span>à acheter</span></div>
          <div><strong>${stats.progress}%</strong><span>du parcours</span></div>
        </div>
        <p class="profile-modal__hint">${icon('Info', 13)} <span>${personalCount} statut${personalCount > 1 ? 's' : ''} enregistré${personalCount > 1 ? 's' : ''} ${
          connected ? 'pour ce compte' : 'localement dans ce navigateur'
        }.</span></p>
      </section>

      <div class="profile-error" id="profile-error" role="alert" hidden></div>

      <div class="profile-reset" id="profile-erase-zone">
        <button type="button" class="btn btn--ghost btn--sm btn--block" id="profile-erase-btn">
          ${icon('Trash2', 14)} <span data-btn-label>${escapeHtml(eraseLabel)}</span>
        </button>
        <div class="profile-reset__confirm" id="profile-erase-confirm" hidden>
          <p>${eraseConfirmText}</p>
          <div class="profile-reset__actions">
            <button type="button" class="btn btn--ghost btn--sm" id="profile-erase-cancel">Annuler</button>
            <button type="button" class="btn btn--danger btn--sm" id="profile-erase-confirm-btn">
              ${icon('Trash2', 14)} <span data-btn-label>Confirmer l’effacement</span>
            </button>
          </div>
        </div>
      </div>

      <footer class="profile-modal__footer">
        ${
          canAccessAdmin(user)
            ? `<a class="btn btn--soft" href="#/admin">${icon('Settings2', 15)} Administration partagée</a>`
            : ''
        }
        <button type="button" class="btn btn--ghost" data-modal-close>Fermer</button>
      </footer>
    </div>`;

  return openModal({
    content,
    size: 'md',
    label: 'Profil et session',
    onMount(panel) {
      const errorBox = panel.querySelector('#profile-error');

      const clearError = () => {
        if (!errorBox) return;
        errorBox.hidden = true;
        errorBox.textContent = '';
      };
      const showError = (message) => {
        if (!errorBox) return;
        errorBox.textContent = message;
        errorBox.hidden = false;
      };

      const signInBtn = panel.querySelector('#profile-signin-btn');
      if (signInBtn) {
        const label = signInBtn.querySelector('[data-btn-label]');
        signInBtn.addEventListener('click', async () => {
          clearError();
          signInBtn.disabled = true;
          if (label) label.textContent = 'Connexion en cours…';
          const result = await signInWithGoogleAccount();
          if (result?.ok) {
            if (result.redirecting) {
              if (label) label.textContent = 'Redirection vers Google…';
              return;
            }
            if (panel.isConnected) closeModal('signed-in');
            return;
          }
          signInBtn.disabled = false;
          if (label) label.textContent = 'Se connecter avec Google';
          showError(result?.cancelled ? 'Connexion annulée.' : result?.message || 'La connexion Google a échoué.');
        });
      }

      const signOutBtn = panel.querySelector('#profile-signout-btn');
      if (signOutBtn) {
        const label = signOutBtn.querySelector('[data-btn-label]');
        signOutBtn.addEventListener('click', async () => {
          clearError();
          signOutBtn.disabled = true;
          if (label) label.textContent = 'Déconnexion…';
          const result = await signOutAccount();
          if (result?.ok) {
            if (panel.isConnected) closeModal('signed-out');
            return;
          }
          signOutBtn.disabled = false;
          if (label) label.textContent = 'Se déconnecter';
          showError(result?.message || 'La déconnexion a échoué.');
        });
      }

      const eraseBtn = panel.querySelector('#profile-erase-btn');
      const confirmBox = panel.querySelector('#profile-erase-confirm');
      const cancelBtn = panel.querySelector('#profile-erase-cancel');
      const confirmBtn = panel.querySelector('#profile-erase-confirm-btn');
      const eraseLabelText = eraseBtn?.querySelector('[data-btn-label]')?.textContent || eraseLabel;

      eraseBtn?.addEventListener('click', () => {
        clearError();
        eraseBtn.hidden = true;
        confirmBox.hidden = false;
        cancelBtn?.focus({ preventScroll: true });
      });

      cancelBtn?.addEventListener('click', () => {
        confirmBox.hidden = true;
        eraseBtn.hidden = false;
        eraseBtn.focus({ preventScroll: true });
      });

      confirmBtn?.addEventListener('click', async () => {
        clearError();
        confirmBtn.disabled = true;
        const label = confirmBtn.querySelector('[data-btn-label]');
        if (label) label.textContent = 'Effacement…';
        const ok = await erasePersonalProgress();
        if (ok) {
          if (panel.isConnected) closeModal('progress-erased');
          return;
        }
        confirmBtn.disabled = false;
        if (label) label.textContent = 'Confirmer l’effacement';
        confirmBox.hidden = true;
        eraseBtn.hidden = false;
        const eraseLabelEl = eraseBtn.querySelector('[data-btn-label]');
        if (eraseLabelEl) eraseLabelEl.textContent = eraseLabelText;
        showError('L’effacement a échoué. Votre progression est conservée.');
      });
    }
  });
}

/** Petit utilitaire de diagnostic (non utilisé dans l'interface, utile en console). */
export function getSessionSummary() {
  const state = getState();
  return {
    app: `${APP_CONFIG.name} v${APP_CONFIG.version} (Phase ${APP_CONFIG.phase})`,
    demoMode: APP_CONFIG.demoMode,
    firebaseConfigured: FIREBASE_CONFIG.enabled,
    firebaseReady: Boolean(authService.getBackend()),
    user: state.user,
    sync: state.sync,
    adminAllowed: canAccessAdmin(state.user)
  };
}

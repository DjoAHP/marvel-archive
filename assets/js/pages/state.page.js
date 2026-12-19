import { escapeHtml, icon } from '../utils/dom.js';

/**
 * Vues d'état globales : chargement, erreur bloquante, page introuvable.
 * Aucune statistique n'est affichée sur ces écrans.
 */

export function renderLoadingState() {
  return {
    title: 'Chargement',
    label: 'Chargement',
    html: `
      <div class="state-view state-view--loading" role="status" aria-live="polite">
        <div class="state-view__spinner" aria-hidden="true"><span></span></div>
        <p class="kicker">MARVEL ARCHIVE</p>
        <h1 class="page-title">Ouverture de <em>l’archive…</em></h1>
        <p class="page-lede">Chargement du catalogue éditorial et de votre progression locale.</p>
        <div class="skeleton-grid" aria-hidden="true">
          <span class="skeleton skeleton--card"></span>
          <span class="skeleton skeleton--card"></span>
          <span class="skeleton skeleton--card"></span>
          <span class="skeleton skeleton--card"></span>
        </div>
      </div>`
  };
}

export function renderErrorState(error) {
  const message = typeof error === 'string' ? error : error?.message || 'Erreur inconnue.';
  return {
    title: 'Erreur de chargement',
    label: 'Erreur',
    html: `
      <div class="state-view state-view--error reveal">
        <span class="state-view__icon state-view__icon--danger">${icon('TriangleAlert', 30)}</span>
        <p class="kicker">Erreur de chargement</p>
        <h1 class="page-title">Impossible d’ouvrir <em>l’archive.</em></h1>
        <p class="page-lede">Les fichiers de données n’ont pas pu être chargés. Vos données personnelles dans ce navigateur ne sont pas affectées.</p>
        <div class="state-view__detail" role="alert">
          <strong>Détail technique</strong>
          <code>${escapeHtml(message)}</code>
        </div>
        <div class="state-view__actions">
          <button type="button" class="btn btn--primary" data-action="retry-bootstrap">${icon('RotateCcw', 16)} Réessayer</button>
          <a class="btn btn--ghost" href="#/">${icon('House', 16)} Retour à l'accueil</a>
        </div>
        <p class="state-view__hint">${icon('Info', 13)} <span>Astuce : servez le dossier avec un serveur HTTP local, par exemple <code>python3 -m http.server 8080</code>. L'ouverture directe du fichier <code>index.html</code> (protocole <code>file://</code>) bloque les modules JavaScript et le chargement des JSON.</span></p>
      </div>`
  };
}

export function renderNotFound(route) {
  return {
    title: 'Page introuvable',
    label: 'Page introuvable',
    html: `
      <div class="state-view reveal">
        <span class="state-view__code" aria-hidden="true">404</span>
        <p class="kicker">Page introuvable</p>
        <h1 class="page-title">Cette page n’existe <em>pas.</em></h1>
        <p class="page-lede">L’adresse <code>#${escapeHtml(route?.path || '/')}</code> ne correspond à aucune section de MARVEL ARCHIVE.</p>
        <div class="state-view__actions">
          <a class="btn btn--primary" href="#/">${icon('House', 16)} Retour à l'accueil</a>
          <a class="btn btn--ghost" href="#/bibliotheque">${icon('LibraryBig', 16)} Explorer la bibliothèque</a>
        </div>
      </div>`
  };
}

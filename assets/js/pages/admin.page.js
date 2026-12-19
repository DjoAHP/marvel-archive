import { getState, updateUi } from '../core/store.js';
import { canAccessAdmin } from '../services/auth.service.js';
import { getOverrideStats, makeComicId } from '../data/admin.repository.js';
import {
  saveCatalogComic,
  deleteCatalogComic,
  resetCatalogOverrides
} from '../core/actions.js';
import { openModal, closeModal } from '../services/modal.service.js';
import { renderCover } from '../services/cover.service.js';
import { pageHeading, emptyState, dataStatusBadge } from '../components/ui.js';
import { escapeHtml, escapeAttr, icon, categoryStyle, refreshIcons, options } from '../utils/dom.js';
import { formatYear, normalizeText, pluralize } from '../utils/format.js';
import { EDITION_TYPES, IMPORTANCE } from '../core/constants.js';
import { APP_CONFIG, FIREBASE_CONFIG } from '../config/app.config.js';

/**
 * F. ADMINISTRATION — Phase 1 : administration locale de démonstration.
 *
 * Sécurité :
 *   - guard de route (app.js) + vérification de défense en profondeur ici ;
 *   - en mode Firebase (Phase 4), seul un utilisateur avec le custom claim
 *     `admin: true` pourra lire/écrire les overrides, via les règles Firestore.
 *
 * Les modifications sont stockées dans localStorage (overrides) et ne
 * touchent jamais le fichier JSON de base.
 */

const TEMPLATE_OPTIONS = [
  { value: '', label: 'Automatique (selon l’album)' },
  { value: 'orbit', label: 'Orbite' },
  { value: 'rays', label: 'Rayons' },
  { value: 'columns', label: 'Colonnes' },
  { value: 'halftone', label: 'Trame' },
  { value: 'split', label: 'Diagonales' },
  { value: 'grid', label: 'Grille' }
];

export function renderAccessDenied() {
  return {
    title: 'Accès restreint',
    label: 'Administration',
    html: `
      <div class="access-denied reveal">
        <span class="access-denied__icon">${icon('Lock', 30)}</span>
        <p class="kicker">Administration</p>
        <h1 class="page-title">Accès <em>restreint.</em></h1>
        <p class="page-lede">Cette interface est réservée aux administrateurs autorisés. Vos droits ne permettent pas d'accéder à la gestion du catalogue.</p>
        <a class="btn btn--ghost" href="#/">${icon('House', 16)} Retour à l'accueil</a>
      </div>`
  };
}

export function renderAdminPhase4() {
  return {
    title: 'Administration',
    label: 'Administration',
    html: `
      <div class="state-view reveal">
        <span class="state-view__icon">${icon('Settings2', 30)}</span>
        <p class="kicker">Administration</p>
        <h1 class="page-title">Administration <em>partagée.</em></h1>
        <p class="page-lede">Firebase est activé sur cette application. L’écriture partagée du catalogue dans Cloud Firestore — réservée aux administrateurs disposant du custom claim <code>admin</code> — arrive en <strong>Phase 4</strong>.</p>
        <div class="state-view__hint">${icon('Info', 14)} <span>Aucune modification locale du catalogue n’est proposée ici : en mode Firebase, les surcharges locales de démonstration sont désactivées pour ne pas laisser croire à une publication partagée.</span></div>
        <div class="state-view__actions">
          <a class="btn btn--primary" href="#/">${icon('House', 16)} Retour à l'accueil</a>
          <a class="btn btn--ghost" href="#/bibliotheque">${icon('LibraryBig', 16)} Explorer la bibliothèque</a>
        </div>
      </div>`
  };
}

/* ------------------------------------------------------------------ */
/* Formulaire d'ajout / modification                                   */
/* ------------------------------------------------------------------ */

function textField({ name, label, value = '', type = 'text', required = false, full = false, placeholder = '', min, max, hint = '', step }) {
  return `
    <label class="form-field${full ? ' form-field--full' : ''}">
      <span class="form-label">${escapeHtml(label)}${required ? ' <span class="req" aria-hidden="true">*</span>' : ''}</span>
      <input class="form-input" type="${escapeAttr(type)}" name="${escapeAttr(name)}" value="${escapeAttr(value ?? '')}"
        ${required ? 'required' : ''} ${min !== undefined ? `min="${escapeAttr(String(min))}"` : ''} ${max !== undefined ? `max="${escapeAttr(String(max))}"` : ''} ${step !== undefined ? `step="${escapeAttr(String(step))}"` : ''}
        placeholder="${escapeAttr(placeholder)}" autocomplete="off">
      ${hint ? `<span class="form-hint">${escapeHtml(hint)}</span>` : ''}
    </label>`;
}

function textareaField({ name, label, value = '', rows = 3, placeholder = '', hint = '', full = true }) {
  return `
    <label class="form-field${full ? ' form-field--full' : ''}">
      <span class="form-label">${escapeHtml(label)}</span>
      <textarea class="form-input form-input--textarea" name="${escapeAttr(name)}" rows="${rows}" placeholder="${escapeAttr(placeholder)}">${escapeHtml(value ?? '')}</textarea>
      ${hint ? `<span class="form-hint">${escapeHtml(hint)}</span>` : ''}
    </label>`;
}

function selectField({ name, label, value, optionList, full = false, hint = '' }) {
  return `
    <label class="form-field${full ? ' form-field--full' : ''}">
      <span class="form-label">${escapeHtml(label)}</span>
      <select class="form-input form-select" name="${escapeAttr(name)}">${options(optionList, value)}</select>
      ${hint ? `<span class="form-hint">${escapeHtml(hint)}</span>` : ''}
    </label>`;
}

function escapeCoverPreview(comic, state) {
  if (comic?.cover) {
    return `<img src="${escapeAttr(comic.cover)}" alt="Couverture actuelle">`;
  }
  return `<div class="cover-upload__generated">${renderCover(comic || { id: 'preview', title_fr: 'Nouvel album', data_status: 'local', categories: [] }, state, { size: 'thumb' })}</div>
    <p class="cover-upload__hint">${icon('Info', 13)} Sans image locale, une couverture générée est utilisée.</p>`;
}

function formMarkup(comic, state) {
  const isEdit = Boolean(comic);
  const draft = comic || {
    title_fr: '',
    title_original: '',
    author: [],
    artist: [],
    original_year: '',
    publisher_fr: 'Panini Comics',
    french_collection: 'À vérifier',
    cover: '',
    cover_title: '',
    cover_subtitle: '',
    cover_template: '',
    issues: [],
    episode_count: '',
    summary: '',
    impact: '',
    importance: 'high',
    categories: [],
    reading_order: '',
    in_reading_path: true,
    edition_type: 'original_arc',
    collects_ids: [],
    duplicates: [],
    notes: ''
  };

  const importanceOptions = Object.values(IMPORTANCE).map((item) => ({ value: item.value, label: item.label }));
  const editionOptions = Object.entries(EDITION_TYPES).map(([value, label]) => ({ value, label }));

  return `
    <form id="comic-form" class="form" novalidate>
      <header class="form__head">
        <p class="kicker">${isEdit ? 'Modifier la fiche' : 'Nouvel album'}</p>
        <h2 class="form__title" id="comic-form-title">${isEdit ? escapeHtml(draft.title_fr) : 'Ajouter un album au catalogue'}</h2>
        <p class="form__lede">Les champs marqués d'un astérisque sont obligatoires. En Phase 1, les modifications sont enregistrées dans ce navigateur uniquement.</p>
      </header>

      <div class="form-errors" id="comic-form-errors" role="alert" tabindex="-1" hidden></div>

      <fieldset class="form-section">
        <legend class="form-section__title">${icon('BookOpen', 15)} Identité éditoriale</legend>
        <div class="form-grid">
          ${textField({ name: 'title_fr', label: 'Titre français', value: draft.title_fr, required: true, placeholder: 'Ex. Fantastic Four (2009) — Solutions' })}
          ${textField({ name: 'title_original', label: 'Titre original / références', value: draft.title_original, placeholder: 'Ex. Fantastic Four (2009) #570–574' })}
          ${textField({ name: 'author', label: 'Scénaristes', value: (draft.author || []).join(', '), placeholder: 'Séparés par des virgules', hint: 'Ex. Jonathan Hickman, Brian Michael Bendis' })}
          ${textField({ name: 'artist', label: 'Dessinateurs', value: (draft.artist || []).join(', '), placeholder: 'Séparés par des virgules' })}
          ${textField({ name: 'original_year', label: 'Année originale', value: draft.original_year ?? '', type: 'number', required: true, min: 1900, max: 2100, placeholder: '2015' })}
          ${textField({ name: 'publisher_fr', label: 'Éditeur français', value: draft.publisher_fr, placeholder: 'Panini Comics' })}
          ${textField({ name: 'french_collection', label: 'Collection Panini', value: draft.french_collection, placeholder: 'À vérifier' })}
          ${selectField({ name: 'edition_type', label: "Type d'édition", value: draft.edition_type, optionList: editionOptions })}
          ${selectField({ name: 'importance', label: 'Importance narrative', value: draft.importance, optionList: importanceOptions })}
          ${textField({ name: 'episode_count', label: 'Nombre d’épisodes inclus', value: draft.episode_count ?? '', type: 'number', min: 0, placeholder: 'À vérifier', hint: 'Laisser vide si non vérifié.' })}
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend class="form-section__title">${icon('Layers', 15)} Collections & parcours</legend>
        <div class="form-grid">
          <div class="form-field form-field--full">
            <span class="form-label">Collections <span class="req" aria-hidden="true">*</span></span>
            <div class="check-grid" role="group" aria-label="Collections associées">
              ${state.categories
                .map(
                  (category) => `
                    <label class="check-pill" style="${categoryStyle(category)}">
                      <input type="checkbox" name="categories" value="${escapeAttr(category.id)}" ${(draft.categories || []).includes(category.id) ? 'checked' : ''}>
                      <span class="check-pill__dot" aria-hidden="true"></span>
                      <span>${escapeHtml(category.number)} · ${escapeHtml(category.name)}</span>
                    </label>`
                )
                .join('')}
            </div>
            <span class="form-hint">Un album peut appartenir à plusieurs collections.</span>
          </div>
          ${textField({ name: 'reading_order', label: 'Ordre de lecture (repère)', value: draft.reading_order ?? '', type: 'number', min: 0, step: 1, placeholder: 'Ex. 360', hint: 'Obligatoire si l’album fait partie du parcours principal.' })}
          <div class="form-field form-field--switch">
            <label class="switch">
              <input type="checkbox" name="in_reading_path" ${draft.in_reading_path !== false ? 'checked' : ''}>
              <span class="switch__track" aria-hidden="true"></span>
              <span class="switch__label">Inclure dans le parcours de lecture principal</span>
            </label>
            <span class="form-hint">À décocher pour une édition alternative (ex. édition française qui compile des récits déjà comptés).</span>
          </div>
        </div>
      </fieldset>

      <fieldset class="form-section">
        <legend class="form-section__title">${icon('ImagePlus', 15)} Couverture</legend>
        <div class="cover-upload">
          <div class="cover-upload__preview" id="comic-cover-preview">${escapeCoverPreview(comic, state)}</div>
          <div class="cover-upload__controls">
            <label class="btn btn--soft btn--sm cover-upload__button">
              ${icon('Upload', 15)} Choisir une image locale
              <input type="file" id="comic-cover-file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only">
            </label>
            <button type="button" class="btn btn--ghost btn--sm" id="comic-cover-remove" ${draft.cover ? '' : 'hidden'}>${icon('X', 14)} Retirer la couverture</button>
            <input type="hidden" name="cover" value="${escapeAttr(draft.cover || '')}">
            <p class="form-hint">Image redimensionnée à ${APP_CONFIG.cover.maxUploadWidth} px de large maximum et stockée localement (max. ${Math.round(APP_CONFIG.cover.maxUploadBytes / 1024)} Ko). Formats : PNG, JPEG, WebP, GIF.</p>
          </div>
        </div>
        <details class="form-details">
          <summary>Habillage de la couverture générée (optionnel)</summary>
          <div class="form-grid">
            ${textField({ name: 'cover_title', label: 'Titre sur la couverture', value: draft.cover_title || '', placeholder: 'Ex. SECRET WARS' })}
            ${textField({ name: 'cover_subtitle', label: 'Sous-titre sur la couverture', value: draft.cover_subtitle || '', placeholder: 'Ex. La fin des mondes' })}
            ${selectField({ name: 'cover_template', label: 'Motif graphique', value: draft.cover_template || '', optionList: TEMPLATE_OPTIONS })}
          </div>
        </details>
      </fieldset>

      <fieldset class="form-section">
        <legend class="form-section__title">${icon('BookOpen', 15)} Contenu & texte</legend>
        <div class="form-grid">
          ${textareaField({ name: 'issues', label: 'Épisodes inclus (un par ligne)', value: (draft.issues || []).join('\n'), rows: 4, placeholder: 'Secret Wars #1\nSecret Wars #2…', hint: 'Références originales exactes. Laisser vide si non vérifié.' })}
          ${textareaField({ name: 'summary', label: 'Résumé sans spoiler', value: draft.summary, rows: 3, placeholder: 'Présentez le récit sans révéler les retournements majeurs.' })}
          ${textareaField({ name: 'impact', label: "Importance dans l'univers Marvel", value: draft.impact, rows: 2, placeholder: 'Pourquoi ce récit compte dans le parcours.' })}
          ${textareaField({ name: 'notes', label: 'Notes éditoriales', value: draft.notes, rows: 2, placeholder: 'Points à vérifier, choix de découpage, avertissements…' })}
        </div>
      </fieldset>

      <details class="form-details">
        <summary>Relations avancées (doublons & compilations)</summary>
        <div class="form-grid">
          ${textField({ name: 'duplicates', label: 'Doublons de contenu (identifiants)', value: (draft.duplicates || []).join(', '), placeholder: 'fr-secret-wars', hint: 'Identifiants séparés par des virgules.' })}
          ${textField({ name: 'collects_ids', label: 'Compile les albums (identifiants)', value: (draft.collects_ids || []).join(', '), placeholder: 'hickman-secret-wars', hint: 'Pour une édition française ou une compilation.' })}
        </div>
      </details>

      <footer class="form__footer">
        <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
        <button type="submit" class="btn btn--primary">
          ${icon('Save', 16)} ${isEdit ? 'Enregistrer les modifications' : 'Ajouter au catalogue'}
        </button>
      </footer>
    </form>`;
}

function splitList(value) {
  return String(value || '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function splitLines(value) {
  return String(value || '')
    .split(/\r?\n/)
    .map((item) => item.trim())
    .filter(Boolean);
}

function resolveEra(state, readingOrder) {
  if (!Number.isFinite(readingOrder)) return null;
  const found = state.eras.find((era) => readingOrder >= era.from_order && readingOrder <= era.to_order);
  return found ? found.id : state.eras[state.eras.length - 1]?.id || null;
}

function fileToResizedDataUrl(file, maxWidth) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onerror = () => reject(new Error('Lecture du fichier impossible.'));
    reader.onload = () => {
      const image = new Image();
      image.onerror = () => reject(new Error("Le fichier sélectionné n'est pas une image valide."));
      image.onload = () => {
        const sourceWidth = image.naturalWidth || image.width;
        const sourceHeight = image.naturalHeight || image.height;
        if (!sourceWidth || !sourceHeight) {
          reject(new Error('Dimensions de l’image invalides.'));
          return;
        }
        const width = Math.min(maxWidth, sourceWidth);
        const height = Math.round((sourceHeight / sourceWidth) * width);
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        ctx.fillStyle = '#0b0d13';
        ctx.fillRect(0, 0, width, height);
        ctx.drawImage(image, 0, 0, width, height);
        resolve(canvas.toDataURL('image/jpeg', 0.84));
      };
      image.src = String(reader.result);
    };
    reader.readAsDataURL(file);
  });
}

function openComicForm(comic) {
  const state = getState();

  openModal({
    content: formMarkup(comic, state),
    size: 'xl',
    label: comic ? `Modifier ${comic.title_fr}` : 'Ajouter un album au catalogue',
    onMount(panel) {
      const form = panel.querySelector('#comic-form');
      const errorsBox = panel.querySelector('#comic-form-errors');
      const fileInput = panel.querySelector('#comic-cover-file');
      const removeCoverBtn = panel.querySelector('#comic-cover-remove');
      const hiddenCover = form.querySelector('input[name="cover"]');
      const preview = panel.querySelector('#comic-cover-preview');

      const showErrors = (messages) => {
        errorsBox.hidden = false;
        errorsBox.innerHTML = `
          <strong class="form-errors__title">${icon('TriangleAlert', 16)} Veuillez corriger les points suivants :</strong>
          <ul>${messages.map((message) => `<li>${escapeHtml(message)}</li>`).join('')}</ul>`;
        refreshIcons(errorsBox);
        errorsBox.focus({ preventScroll: false });
        errorsBox.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
      };

      const clearErrors = () => {
        errorsBox.hidden = true;
        errorsBox.innerHTML = '';
      };

      fileInput.addEventListener('change', async () => {
        const file = fileInput.files?.[0];
        if (!file) return;
        if (!file.type.startsWith('image/')) {
          showErrors(['Le fichier sélectionné doit être une image (PNG, JPEG, WebP ou GIF).']);
          fileInput.value = '';
          return;
        }
        try {
          const dataUrl = await fileToResizedDataUrl(file, APP_CONFIG.cover.maxUploadWidth);
          const approximateBytes = Math.round((dataUrl.length - 'data:image/jpeg;base64,'.length) * 0.75);
          if (approximateBytes > APP_CONFIG.cover.maxUploadBytes) {
            showErrors([
              `L'image reste trop lourde après compression (${Math.round(approximateBytes / 1024)} Ko). Choisissez une image plus légère ou de dimensions inférieures.`
            ]);
            fileInput.value = '';
            return;
          }
          clearErrors();
          hiddenCover.value = dataUrl;
          preview.innerHTML = `<img src="${dataUrl}" alt="Aperçu de la nouvelle couverture">`;
          removeCoverBtn.hidden = false;
        } catch (error) {
          showErrors([error.message || 'Impossible de traiter cette image.']);
          fileInput.value = '';
        }
      });

      removeCoverBtn.addEventListener('click', () => {
        hiddenCover.value = '';
        fileInput.value = '';
        removeCoverBtn.hidden = true;
        preview.innerHTML = escapeCoverPreview(comic ? { ...comic, cover: '' } : null, getState());
        refreshIcons(preview);
      });

      form.addEventListener('submit', (event) => {
        event.preventDefault();
        clearErrors();

        const stateNow = getState();
        const data = new FormData(form);
        const messages = [];

        const titleFr = String(data.get('title_fr') || '').trim();
        const titleOriginal = String(data.get('title_original') || '').trim();
        const author = splitList(data.get('author'));
        const artist = splitList(data.get('artist'));
        const yearRaw = String(data.get('original_year') || '').trim();
        const originalYear = Number(yearRaw);
        const categories = data.getAll('categories').map(String);
        const inPath = data.get('in_reading_path') === 'on';
        const orderRaw = String(data.get('reading_order') || '').trim();
        const readingOrder = orderRaw === '' ? null : Number(orderRaw);
        const episodeRaw = String(data.get('episode_count') || '').trim();
        const episodeCount = episodeRaw === '' ? null : Number(episodeRaw);
        const duplicates = splitList(data.get('duplicates'));
        const collectsIds = splitList(data.get('collects_ids'));

        if (!titleFr) messages.push('Le titre français est obligatoire.');
        if (!yearRaw || !Number.isFinite(originalYear) || originalYear < 1900 || originalYear > 2100) {
          messages.push("L'année originale doit être un nombre entre 1900 et 2100.");
        }
        if (!categories.length) messages.push('Sélectionnez au moins une collection.');
        if (inPath && (orderRaw === '' || !Number.isFinite(readingOrder) || readingOrder < 0)) {
          messages.push("L'ordre de lecture est obligatoire (nombre positif) pour un album du parcours principal.");
        }
        if (orderRaw !== '' && (!Number.isFinite(readingOrder) || readingOrder < 0)) {
          messages.push("L'ordre de lecture doit être un nombre positif ou rester vide.");
        }
        if (episodeRaw !== '' && (!Number.isFinite(episodeCount) || episodeCount < 0)) {
          messages.push("Le nombre d'épisodes inclus doit être un nombre positif ou rester vide.");
        }

        const existingIds = new Set(stateNow.catalog.map((item) => item.id));
        if (comic) existingIds.add(comic.id);
        const unknownDuplicates = duplicates.filter((id) => !existingIds.has(id));
        const unknownCollects = collectsIds.filter((id) => !existingIds.has(id) && id !== comic?.id);
        if (unknownDuplicates.length) messages.push(`Doublons introuvables : ${unknownDuplicates.join(', ')}.`);
        if (unknownCollects.length) messages.push(`Albums compilés introuvables : ${unknownCollects.join(', ')}.`);

        const coverValue = String(data.get('cover') || '').trim();
        if (coverValue && !coverValue.startsWith('data:image/') && !/^(\.\/|\/|https?:\/\/|assets\/)/.test(coverValue)) {
          messages.push('La couverture doit être une image locale ou une URL valide.');
        }

        if (messages.length) {
          showErrors(messages);
          return;
        }

        const id = comic?.id || makeComicId(titleFr, stateNow.catalog.map((item) => item.id));

        const payload = {
          id,
          title_fr: titleFr,
          title_original: titleOriginal,
          cover_title: String(data.get('cover_title') || '').trim(),
          cover_subtitle: String(data.get('cover_subtitle') || '').trim(),
          cover_template: String(data.get('cover_template') || '').trim(),
          author,
          artist,
          original_year: Math.round(originalYear),
          publisher_fr: String(data.get('publisher_fr') || '').trim(),
          french_collection: String(data.get('french_collection') || '').trim(),
          cover: coverValue,
          issues: splitLines(data.get('issues')),
          episode_count: episodeCount === null ? null : Math.round(episodeCount),
          summary: String(data.get('summary') || '').trim(),
          impact: String(data.get('impact') || '').trim(),
          importance: String(data.get('importance') || 'medium'),
          categories,
          reading_order: inPath ? Math.round(readingOrder) : null,
          in_reading_path: inPath,
          era: inPath ? resolveEra(stateNow, Math.round(readingOrder)) : null,
          edition_type: String(data.get('edition_type') || 'original_arc'),
          collects_ids: collectsIds.filter((item) => item !== id),
          duplicates: duplicates.filter((item) => item !== id),
          notes: String(data.get('notes') || '').trim(),
          data_status: comic?.data_status || 'local'
        };

        const result = saveCatalogComic(payload);
        if (!result.ok) {
          const quota = result.error?.name === 'QuotaExceededError';
          showErrors([
            quota
              ? 'Stockage local saturé : réduisez la taille de la couverture ou réinitialisez les modifications du catalogue.'
              : "Impossible d'enregistrer l'album dans le stockage local."
          ]);
          return;
        }

        closeModal('saved');
      });
    }
  });
}

function openDeleteConfirm(comic) {
  const isLocal = comic._origin === 'local';
  openModal({
    size: 'sm',
    label: `Supprimer ${comic.title_fr}`,
    content: `
      <div class="confirm">
        <span class="confirm__icon confirm__icon--danger">${icon('Trash2', 22)}</span>
        <p class="kicker">Suppression</p>
        <h2 class="confirm__title">Supprimer cet album&nbsp;?</h2>
        <p class="confirm__text">
          <strong>${escapeHtml(comic.title_fr)}</strong> sera ${
            isLocal
              ? "définitivement retiré du catalogue local, ainsi que son statut personnel éventuel."
              : "masqué de votre catalogue local. Le fichier JSON d'origine n'est pas modifié : la suppression est réversible via « Réinitialiser les modifications »."
          }
        </p>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--danger" id="confirm-delete-btn">${icon('Trash2', 15)} Supprimer</button>
        </div>
      </div>`,
    onMount(panel) {
      panel.querySelector('#confirm-delete-btn')?.addEventListener('click', () => {
        deleteCatalogComic(comic.id);
        closeModal('deleted');
      });
    }
  });
}

function openResetConfirm() {
  openModal({
    size: 'sm',
    label: 'Réinitialiser les modifications du catalogue',
    content: `
      <div class="confirm">
        <span class="confirm__icon confirm__icon--warning">${icon('RotateCcw', 22)}</span>
        <p class="kicker">Administration locale</p>
        <h2 class="confirm__title">Réinitialiser les modifications&nbsp;?</h2>
        <p class="confirm__text">Tous les ajouts, modifications et suppressions enregistrés localement seront effacés. Le catalogue JSON de base sera restauré tel quel. Votre progression personnelle n'est pas affectée.</p>
        <div class="confirm__actions">
          <button type="button" class="btn btn--ghost" data-modal-close>Annuler</button>
          <button type="button" class="btn btn--danger" id="confirm-reset-btn">${icon('RotateCcw', 15)} Réinitialiser</button>
        </div>
      </div>`,
    onMount(panel) {
      panel.querySelector('#confirm-reset-btn')?.addEventListener('click', () => {
        resetCatalogOverrides();
        closeModal('reset');
      });
    }
  });
}

/* ------------------------------------------------------------------ */
/* Liste du catalogue                                                  */
/* ------------------------------------------------------------------ */

function filteredComics(state, query) {
  const q = normalizeText(query);
  if (!q) return state.catalog;
  return state.catalog.filter((comic) =>
    normalizeText(
      [comic.title_fr, comic.title_original, comic.id, ...(comic.author || []), ...(comic.artist || [])].join(' ')
    ).includes(q)
  );
}

function adminListMarkup(state, query) {
  const list = filteredComics(state, query);

  if (!list.length) {
    return emptyState({
      iconName: state.catalog.length ? 'SearchX' : 'LibraryBig',
      title: state.catalog.length ? 'Aucun album ne correspond à cette recherche' : 'Le catalogue est vide',
      text: state.catalog.length
        ? 'Modifiez votre recherche ou effacez-la pour retrouver tous les albums.'
        : 'Ajoutez un premier album pour commencer à construire votre catalogue.',
      actionHtml: `<button type="button" class="btn btn--primary btn--sm" data-admin-add>${icon('Plus', 15)} Ajouter un album</button>`
    });
  }

  return `
    <div class="admin-table-wrap">
      <table class="admin-table">
        <thead>
          <tr>
            <th scope="col">Album</th>
            <th scope="col">Collections</th>
            <th scope="col">Année</th>
            <th scope="col">Parcours</th>
            <th scope="col">Origine</th>
            <th scope="col" class="admin-table__actions-col">Actions</th>
          </tr>
        </thead>
        <tbody>
          ${list
            .map((comic) => {
              const categories = (comic.categories || [])
                .map((id) => state.categories.find((item) => item.id === id))
                .filter(Boolean);
              const originBadge =
                comic._origin === 'local'
                  ? '<span class="data-badge data-badge--info">Ajout local</span>'
                  : comic._edited
                    ? '<span class="data-badge data-badge--warning">Modifié</span>'
                    : '<span class="data-badge data-badge--muted">Catalogue JSON</span>';
              const inPath = comic.in_reading_path !== false && Number.isFinite(Number(comic.reading_order));
              return `
                <tr>
                  <td data-label="Album">
                    <div class="admin-book">
                      <span class="admin-book__cover">${renderCover(comic, state, { size: 'thumb' })}</span>
                      <div class="admin-book__text">
                        <strong>${escapeHtml(comic.title_fr)}</strong>
                        <span>${escapeHtml(comic.title_original || 'Titre original à vérifier')}</span>
                        <code>${escapeHtml(comic.id)}</code>
                      </div>
                    </div>
                  </td>
                  <td data-label="Collections">
                    <div class="admin-cats">
                      ${categories
                        .map(
                          (category) =>
                            `<span class="mini-cat" style="${categoryStyle(category)}"><span class="mini-cat__dot"></span>${escapeHtml(category.short_name)}</span>`
                        )
                        .join('')}
                    </div>
                  </td>
                  <td data-label="Année">${escapeHtml(formatYear(comic.original_year))}</td>
                  <td data-label="Parcours">${inPath ? `Repère ${escapeHtml(String(comic.reading_order))}` : '<span class="muted">Hors parcours</span>'}</td>
                  <td data-label="Origine"><div class="admin-origin">${originBadge}${dataStatusBadge(comic)}</div></td>
                  <td data-label="Actions">
                    <div class="admin-row-actions">
                      <button type="button" class="icon-btn icon-btn--ghost" data-admin-edit="${escapeAttr(comic.id)}" aria-label="Modifier ${escapeAttr(comic.title_fr)}" title="Modifier">
                        ${icon('Pencil', 16)}
                      </button>
                      <button type="button" class="icon-btn icon-btn--ghost icon-btn--danger" data-admin-delete="${escapeAttr(comic.id)}" aria-label="Supprimer ${escapeAttr(comic.title_fr)}" title="Supprimer">
                        ${icon('Trash2', 16)}
                      </button>
                    </div>
                  </td>
                </tr>`;
            })
            .join('')}
        </tbody>
      </table>
    </div>`;
}

/* ------------------------------------------------------------------ */
/* Rendu de la page                                                    */
/* ------------------------------------------------------------------ */

export function render() {
  const state = getState();

  // Mode Firebase activé : pas d'administration locale trompeuse (Phase 4).
  if (FIREBASE_CONFIG.enabled) {
    return renderAdminPhase4();
  }

  if (!canAccessAdmin(state.user)) {
    return renderAccessDenied();
  }

  const overrideStats = getOverrideStats(state.overrides);
  const hasOverrides = overrideStats.created + overrideStats.updated + overrideStats.deleted > 0;
  const query = state.ui?.admin?.q || '';

  return {
    title: 'Administration',
    label: 'Administration',
    html: `
      <div class="admin-view">
      ${pageHeading({
        kicker: 'Administration · Accès privé',
        title: 'Gérer le <em>catalogue.</em>',
        lede: "Ajoutez des albums, ajustez les informations éditoriales, associez plusieurs collections et modifiez l'ordre de lecture. En Phase 1, toutes les opérations restent locales à ce navigateur.",
        aside: `<button type="button" class="btn btn--primary" data-admin-add>${icon('Plus', 16)} Ajouter un album</button>`
      })}

      <div class="admin-banner reveal" style="--i:1">
        <span class="admin-banner__icon">${icon('FlaskConical', 20)}</span>
        <div class="admin-banner__body">
          <strong>Mode démonstration local — Phase 1</strong>
          <p>Les ajouts, modifications et suppressions sont enregistrés uniquement dans ce navigateur (localStorage). Aucune donnée n'est publiée ni synchronisée. Le catalogue de base reste intact dans <code>assets/data/catalog.json</code>.</p>
        </div>
        <button type="button" class="btn btn--soft btn--sm" data-admin-reset ${hasOverrides ? '' : 'disabled'}>
          ${icon('RotateCcw', 14)} Réinitialiser les modifications
        </button>
      </div>

      <section class="admin-stats reveal" style="--i:2" aria-label="État du catalogue local">
        <div class="admin-stat"><span class="kicker">Catalogue actuel</span><strong>${state.catalog.length}</strong><small>dont ${state.baseComics.length} dans le JSON de base</small></div>
        <div class="admin-stat"><span class="kicker">Ajoutés localement</span><strong>${overrideStats.created}</strong><small>albums créés dans ce navigateur</small></div>
        <div class="admin-stat"><span class="kicker">Modifiés</span><strong>${overrideStats.updated}</strong><small>fiches du JSON de base éditées</small></div>
        <div class="admin-stat"><span class="kicker">Masqués / supprimés</span><strong>${overrideStats.deleted}</strong><small>albums retirés localement</small></div>
      </section>

      <section class="panel admin-panel reveal" style="--i:3" aria-labelledby="admin-list-title">
        <div class="admin-toolbar">
          <div>
            <p class="kicker">Catalogue éditorial</p>
            <h2 class="section-title" id="admin-list-title">Tous les albums</h2>
          </div>
          <label class="search-field admin-toolbar__search">
            <span class="search-field__icon">${icon('Search', 16)}</span>
            <span class="sr-only">Rechercher un album dans l'administration</span>
            <input type="search" id="admin-search" placeholder="Rechercher par titre, auteur, identifiant…" value="${escapeAttr(query)}" autocomplete="off" spellcheck="false">
          </label>
        </div>
        <div id="admin-list">${adminListMarkup(state, query)}</div>
      </section>
      </div>`,
    onMount(root) {
      // Écouteur attaché au conteneur recréé à chaque rendu (et non à #page-root,
      // qui persiste entre les pages) pour éviter d'empiler les écouteurs.
      const view = root.querySelector('.admin-view');
      const listEl = root.querySelector('#admin-list');
      const searchInput = root.querySelector('#admin-search');

      const openFormFor = (id) => {
        const stateNow = getState();
        const comic = id ? stateNow.catalog.find((item) => item.id === id) : null;
        openComicForm(comic || null);
      };

      searchInput.addEventListener('input', () => {
        const value = searchInput.value;
        updateUi('admin', { q: value });
        listEl.innerHTML = adminListMarkup(getState(), value);
        refreshIcons(listEl);
      });

      view.addEventListener('click', (event) => {
        const target = event.target instanceof Element ? event.target : null;
        if (!target) return;

        if (target.closest('[data-admin-add]')) {
          openFormFor(null);
          return;
        }

        const resetBtn = target.closest('[data-admin-reset]');
        if (resetBtn) {
          if (!resetBtn.disabled) openResetConfirm();
          return;
        }

        const editBtn = target.closest('[data-admin-edit]');
        if (editBtn) {
          openFormFor(editBtn.dataset.adminEdit);
          return;
        }

        const deleteBtn = target.closest('[data-admin-delete]');
        if (deleteBtn) {
          const comic = getState().catalog.find((item) => item.id === deleteBtn.dataset.adminDelete);
          if (comic) openDeleteConfirm(comic);
        }
      });
    }
  };
}

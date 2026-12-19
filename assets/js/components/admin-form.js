import { APP_CONFIG } from '../config/app.config.js';
import { getState } from '../core/store.js';
import { closeModal, openModal } from '../services/modal.service.js';
import { renderCover } from '../services/cover.service.js';
import { makeComicId } from '../data/admin.repository.js';
import { translateCatalogError } from '../data/admin.remote.js';
import { EDITION_TYPES, IMPORTANCE } from '../core/constants.js';
import {
  escapeHtml,
  escapeAttr,
  icon,
  categoryStyle,
  refreshIcons,
  options
} from '../utils/dom.js';

/**
 * Formulaire d'ajout / modification d'album, partagé par :
 *   - l'administration locale de démonstration (mode `local`, Phase 1) ;
 *   - l'administration partagée Firestore (mode `shared`, Phase 4).
 *
 * Les identifiants, noms de champs, classes et validations locales sont
 * strictement conservés pour ne pas modifier le comportement de la Phase 1.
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

function formatNumberSpaces(value) {
  return String(value).replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
}

function escapeCoverPreview(comic, state, mode = 'local') {
  if (comic?.cover) {
    return `<img src="${escapeAttr(comic.cover)}" alt="Couverture actuelle">`;
  }
  return `<div class="cover-upload__generated">${renderCover(comic || { id: 'preview', title_fr: 'Nouvel album', data_status: mode === 'shared' ? 'shared' : 'local', categories: [] }, state, { size: 'thumb' })}</div>
    <p class="cover-upload__hint">${icon('Info', 13)} Sans image locale, une couverture générée est utilisée.</p>`;
}

function ledeMarkup(comic, mode) {
  if (mode === 'shared') {
    if (comic?._origin === 'base') {
      return "Enregistré dans Firestore et publié pour tous les visiteurs. La fiche JSON d’origine reste intacte ; votre modification devient une surcharge partagée visible par tous.";
    }
    return "Enregistré dans Firestore et publié pour tous les visiteurs. Le JSON d’origine reste intact : une surcharge partagée est créée.";
  }
  return "Les champs marqués d'un astérisque sont obligatoires. En Phase 1, les modifications sont enregistrées dans ce navigateur uniquement.";
}

function coverHint(mode) {
  const width = APP_CONFIG.cover.maxUploadWidth;
  if (mode === 'shared') {
    const maxKb = Math.round(APP_CONFIG.cover.maxUploadBytesRemote / 1024);
    const maxChars = formatNumberSpaces(APP_CONFIG.cover.maxDataUrlChars);
    return `Image redimensionnée à ${width} px de large maximum et publiée pour tous les visiteurs (max. ${maxKb} Ko / ${maxChars} caractères en data URL). Formats : PNG, JPEG, WebP, GIF.`;
  }
  return `Image redimensionnée à ${width} px de large maximum et stockée localement (max. ${Math.round(APP_CONFIG.cover.maxUploadBytes / 1024)} Ko). Formats : PNG, JPEG, WebP, GIF.`;
}

function formMarkup(comic, state, mode = 'local') {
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
        <p class="form__lede">${ledeMarkup(comic, mode)}</p>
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
          <div class="cover-upload__preview" id="comic-cover-preview">${escapeCoverPreview(comic, state, mode)}</div>
          <div class="cover-upload__controls">
            <label class="btn btn--soft btn--sm cover-upload__button">
              ${icon('Upload', 15)} Choisir une image locale
              <input type="file" id="comic-cover-file" accept="image/png,image/jpeg,image/webp,image/gif" class="sr-only">
            </label>
            <button type="button" class="btn btn--ghost btn--sm" id="comic-cover-remove" ${draft.cover ? '' : 'hidden'}>${icon('X', 14)} Retirer la couverture</button>
            <input type="hidden" name="cover" value="${escapeAttr(draft.cover || '')}">
            <p class="form-hint">${escapeHtml(coverHint(mode))}</p>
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

function sharedErrorMessage(result) {
  const error = result?.error;
  if (!error) return result?.message || "Impossible d'enregistrer l'album.";
  if (error.code && error.code !== 'too-large') {
    return translateCatalogError(error);
  }
  return error.message || translateCatalogError(error);
}

export function openComicForm({ comic = null, mode = 'local', onSave } = {}) {
  const state = getState();
  const isShared = mode === 'shared';

  openModal({
    content: formMarkup(comic, state, mode),
    size: 'xl',
    label: comic ? `Modifier ${comic.title_fr}` : 'Ajouter un album au catalogue',
    onMount(panel) {
      const form = panel.querySelector('#comic-form');
      const errorsBox = panel.querySelector('#comic-form-errors');
      const fileInput = panel.querySelector('#comic-cover-file');
      const removeCoverBtn = panel.querySelector('#comic-cover-remove');
      const hiddenCover = form.querySelector('input[name="cover"]');
      const preview = panel.querySelector('#comic-cover-preview');
      const submitBtn = form.querySelector('button[type="submit"]');
      const originalSubmitHtml = submitBtn ? submitBtn.innerHTML : '';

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

      const restoreSubmit = () => {
        if (!submitBtn) return;
        submitBtn.disabled = false;
        submitBtn.innerHTML = originalSubmitHtml;
        refreshIcons(submitBtn);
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
          if (isShared) {
            const maxBytes = APP_CONFIG.cover.maxUploadBytesRemote;
            const maxChars = APP_CONFIG.cover.maxDataUrlChars;
            if (approximateBytes > maxBytes || dataUrl.length > maxChars) {
              showErrors([
                `La couverture dépasse la limite de publication partagée (${Math.round(maxBytes / 1024)} Ko / ${formatNumberSpaces(maxChars)} caractères). Choisissez une image plus légère.`
              ]);
              fileInput.value = '';
              return;
            }
          } else if (approximateBytes > APP_CONFIG.cover.maxUploadBytes) {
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
        preview.innerHTML = escapeCoverPreview(comic ? { ...comic, cover: '' } : null, getState(), mode);
        refreshIcons(preview);
      });

      form.addEventListener('submit', async (event) => {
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
        if (isShared) {
          if (coverValue.length > APP_CONFIG.cover.maxDataUrlChars && coverValue.startsWith('data:image/')) {
            messages.push(
              `La couverture dépasse la limite de publication partagée (${Math.round(APP_CONFIG.cover.maxUploadBytesRemote / 1024)} Ko / ${formatNumberSpaces(APP_CONFIG.cover.maxDataUrlChars)} caractères). Choisissez une image plus légère.`
            );
          }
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
          data_status: comic?.data_status || (isShared ? 'shared' : 'local')
        };

        if (!isShared) {
          let result;
          try {
            result = onSave ? onSave(payload) : { ok: false, error: new Error('Enregistrement local indisponible.') };
          } catch (error) {
            result = { ok: false, error };
          }
          if (!result?.ok) {
            const quota = result?.error?.name === 'QuotaExceededError';
            showErrors([
              quota
                ? 'Stockage local saturé : réduisez la taille de la couverture ou réinitialisez les modifications du catalogue.'
                : "Impossible d'enregistrer l'album dans le stockage local."
            ]);
            return;
          }
          closeModal('saved');
          return;
        }

        if (submitBtn) {
          submitBtn.disabled = true;
          submitBtn.innerHTML = `${icon('RefreshCw', 16)} Enregistrement…`;
          refreshIcons(submitBtn);
        }

        let result;
        try {
          result = await onSave(payload);
        } catch (error) {
          result = { ok: false, error };
        }

        if (result?.ok) {
          closeModal('saved');
          return;
        }

        restoreSubmit();
        showErrors([sharedErrorMessage(result)]);
      });
    }
  });
}

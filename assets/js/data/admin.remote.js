/**
 * Administration partagée — fonctions pures (testables sous Node).
 *
 * Aucun accès navigateur ni Firebase ici :
 *   - normalisation des documents Firestore `catalog_overrides` vers la forme
 *     d'overrides attendue par `mergeCatalog` + métadonnées d'affichage ;
 *   - construction du document à écrire (métadonnées auteur/date) ;
 *   - estimation de taille UTF-8 et traduction des erreurs Firestore ;
 *   - dérivation honnête de l'état de synchronisation des surcharges.
 */

export const OVERRIDE_KINDS = ['created', 'updated', 'deleted'];

/** Limite client de sécurité sous la limite Firestore (1 Mio). */
export const MAX_OVERRIDE_DOCUMENT_BYTES = 900 * 1024;

/** Surcharges vides compatibles avec mergeCatalog. */
export function emptyOverrides() {
  return { created: {}, updated: {}, deleted: [] };
}

function clone(value) {
  return JSON.parse(JSON.stringify(value));
}

function isObject(value) {
  return Boolean(value) && typeof value === 'object' && !Array.isArray(value);
}

function warn(context, comicId, reason) {
  console.warn(`[admin.remote] Surcharge ignorée (${context}) pour « ${comicId} » : ${reason}`);
}

/**
 * Normalise les documents Firestore `catalog_overrides`.
 * @param {object} docs - { [comicId]: { id, kind, comic, updated_at, updated_by, updated_by_name } }
 * @returns {{ overrides: { created: object, updated: object, deleted: string[] }, meta: object }}
 */
export function normalizeOverrideDocs(docs = {}) {
  const overrides = emptyOverrides();
  const meta = {};
  const deleted = new Set();

  if (!isObject(docs)) return { overrides, meta };

  for (const [comicId, raw] of Object.entries(docs)) {
    if (!isObject(raw)) {
      warn('document', comicId, 'document non objet');
      continue;
    }
    const kind = raw.kind;
    if (!OVERRIDE_KINDS.includes(kind)) {
      warn('kind', comicId, `type inconnu « ${String(kind)} »`);
      continue;
    }

    const entryMeta = {
      kind,
      updated_at: typeof raw.updated_at === 'string' ? raw.updated_at : null,
      updated_by: typeof raw.updated_by === 'string' ? raw.updated_by : '',
      updated_by_name: typeof raw.updated_by_name === 'string' ? raw.updated_by_name : ''
    };

    if (kind === 'deleted') {
      deleted.add(comicId);
      meta[comicId] = entryMeta;
      continue;
    }

    if (!isObject(raw.comic) || raw.comic.id !== comicId) {
      warn(kind, comicId, 'fiche absente ou identifiant incohérent');
      continue;
    }

    if (kind === 'created') overrides.created[comicId] = clone(raw.comic);
    else overrides.updated[comicId] = clone(raw.comic);
    meta[comicId] = entryMeta;
  }

  overrides.deleted = [...deleted].sort((a, b) => a.localeCompare(b));
  return { overrides, meta };
}

function normalizeName(user) {
  const raw = user?.displayName || user?.email || 'Administrateur';
  return String(raw).trim().slice(0, 80) || 'Administrateur';
}

/**
 * Construit le document Firestore complet à écrire.
 * @param {{ comicId: string, kind: string, comic?: object|null, user: object, now?: string }} input
 * @returns {{ id: string, kind: string, comic: object|null, updated_at: string, updated_by: string, updated_by_name: string }}
 */
export function buildOverrideDocument({
  comicId,
  kind,
  comic = null,
  user,
  now = new Date().toISOString()
} = {}) {
  if (typeof comicId !== 'string' || !comicId.trim()) {
    throw new Error('Identifiant d’album manquant.');
  }
  if (!OVERRIDE_KINDS.includes(kind)) {
    throw new Error(`Type de surcharge invalide : ${String(kind)}.`);
  }
  if (!user || typeof user.uid !== 'string' || !user.uid.trim()) {
    throw new Error('Administrateur non identifié.');
  }

  let nextComic = null;
  if (kind !== 'deleted') {
    if (!isObject(comic)) {
      throw new Error('Fiche album manquante pour cette surcharge.');
    }
    if (comic.id !== comicId) {
      throw new Error('L’identifiant de la fiche ne correspond pas à la surcharge.');
    }
    nextComic = clone(comic);
  }

  return {
    id: comicId,
    kind,
    comic: nextComic,
    updated_at: typeof now === 'string' && now ? now : new Date().toISOString(),
    updated_by: user.uid,
    updated_by_name: normalizeName(user)
  };
}

/** Taille UTF-8 réelle du document sérialisé, en octets. */
export function estimateOverrideBytes(doc) {
  const json = JSON.stringify(doc ?? null);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(json).length;
  }
  return unescape(encodeURIComponent(json)).length;
}

/**
 * Traduit une erreur Firestore en message français explicite.
 * @param {unknown} error
 */
export function translateCatalogError(error) {
  const code = error?.code || '';
  switch (code) {
    case 'permission-denied':
      return 'Droits administrateur requis (custom claim admin) ou règle Firestore refusée.';
    case 'unavailable':
    case 'deadline-exceeded':
      return 'Cloud Firestore est momentanément injoignable. Vérifiez le réseau puis réessayez.';
    case 'invalid-argument':
      return 'Document refusé par les règles de validation Firestore (champs ou taille invalides).';
    case 'resource-exhausted':
      return 'Limite de taille ou de quota Firestore atteinte pour ce document.';
    case 'unauthenticated':
      return 'Session Firebase absente ou expirée : reconnectez-vous avec un compte administrateur.';
    default: {
      const fallback = error?.message || 'erreur inconnue';
      return `Écriture Firestore impossible (${code || fallback}).`;
    }
  }
}

/**
 * Dérive l'état d'affichage des surcharges partagées (priorités validées).
 * @returns {{ status: 'error'|'offline'|'syncing'|'synced', label: string, detail: string }}
 */
export function deriveCatalogSync({
  online = true,
  fromCache = false,
  hasPendingWrites = false,
  error = null,
  hasSnapshot = false
} = {}) {
  if (error) {
    return {
      status: 'error',
      label: 'Surcharges partagées inaccessibles',
      detail: translateCatalogError(error)
    };
  }
  if (online === false && hasSnapshot) {
    return {
      status: 'offline',
      label: 'Hors ligne — surcharges en cache',
      detail: 'Les surcharges partagées proviennent du cache local ; les modifications seront envoyées au retour du réseau.'
    };
  }
  if (online === false) {
    return {
      status: 'offline',
      label: 'Hors ligne — catalogue de base affiché',
      detail: 'Les surcharges partagées n’ont pas encore été chargées ; le catalogue JSON de base est affiché.'
    };
  }
  if (hasPendingWrites) {
    return {
      status: 'syncing',
      label: 'En attente de confirmation…',
      detail: 'Écriture des surcharges en cours vers Cloud Firestore.'
    };
  }
  if (fromCache || !hasSnapshot) {
    return {
      status: 'syncing',
      label: 'Chargement des surcharges…',
      detail: 'Lecture des surcharges partagées depuis Cloud Firestore.'
    };
  }
  return {
    status: 'synced',
    label: 'Surcharges synchronisées',
    detail: 'Les surcharges partagées sont à jour depuis Cloud Firestore.'
  };
}

import { APP_CONFIG, FIREBASE_CONFIG } from '../config/app.config.js';
import { getState, setState } from './store.js';
import { loadOverrides, mergeCatalog } from '../data/admin.repository.js';
import { emptyOverrides } from '../data/admin.remote.js';
import { loadPersonal } from '../data/personal.repository.js';

/**
 * Chargement initial des données éditoriales et personnelles.
 *
 * Séparation stricte :
 *   - catalogue JSON de base (immuable) + overrides admin locaux = catalogue affiché ;
 *   - données personnelles (statuts, dates) chargées séparément, jamais dans le JSON.
 *
 * Toute erreur réseau ou de format bascule l'application dans un état
 * d'erreur honnête (écran dédié avec bouton « Réessayer »).
 */

async function fetchJson(url) {
  let response;
  try {
    response = await fetch(url, { cache: 'no-store' });
  } catch (error) {
    throw new Error(`Ressource inaccessible (${url}). Vérifiez que l'application est servie via HTTP(S).`);
  }
  if (!response.ok) {
    throw new Error(`Le fichier ${url} est introuvable (HTTP ${response.status}).`);
  }
  try {
    return await response.json();
  } catch {
    throw new Error(`Le fichier ${url} contient un JSON invalide.`);
  }
}

export async function bootstrapData() {
  setState({ status: 'loading', error: null });

  try {
    const [catalogJson, categoriesJson, pathJson, demoJson] = await Promise.all([
      fetchJson(APP_CONFIG.data.catalog),
      fetchJson(APP_CONFIG.data.categories),
      fetchJson(APP_CONFIG.data.readingPath),
      fetchJson(APP_CONFIG.data.demoProfile)
    ]);

    const baseComics = Array.isArray(catalogJson?.comics) ? catalogJson.comics : [];
    const categories = Array.isArray(categoriesJson?.categories) ? categoriesJson.categories : [];
    const eras = Array.isArray(pathJson?.eras) ? pathJson.eras : [];
    const seedItems = demoJson?.items && typeof demoJson.items === 'object' ? demoJson.items : {};

    // Mode Firebase : le JSON de base est la seule source au démarrage ; les
    // surcharges Firestore arrivent par l'abonnement public (catalog-sync).
    // Les overrides localStorage ne sont ni lus ni modifiés dans ce mode.
    const overrides = FIREBASE_CONFIG.enabled ? emptyOverrides() : loadOverrides();
    const catalog = mergeCatalog(baseComics, overrides);

    const user = getState().user;
    // Firebase désactivé : session démo (`demo-local`).
    // Firebase activé : invité (`guest`, sans seed de démonstration) tant que
    // la session Firebase n'a pas déterminé l'utilisateur connecté.
    const scope = user?.uid || (FIREBASE_CONFIG.enabled ? 'guest' : 'demo-local');
    const personalResult = loadPersonal({
      scope,
      seedItems,
      seedEnabled: Boolean(user?.isDemo)
    });

    if (personalResult.error) {
      console.warn('[bootstrap] Stockage local indisponible : la progression reste en mémoire pour cette session.');
    }

    setState({
      status: 'ready',
      error: null,
      meta: catalogJson?.meta || {},
      baseComics,
      baseIds: baseComics.map((comic) => comic.id),
      overrides,
      overrideMeta: {},
      catalog,
      categories,
      eras,
      demoSeed: seedItems,
      personal: personalResult.items,
      personalSource: personalResult.source
    });
  } catch (error) {
    console.error('[bootstrap] Échec du chargement des données', error);
    setState({
      status: 'error',
      error: { message: error?.message || 'Erreur inconnue pendant le chargement des données.' }
    });
  }
}

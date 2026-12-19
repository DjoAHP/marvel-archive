/**
 * Routeur par hash (#/...) — compatible hébergement statique (Netlify, etc.).
 *
 * Pourquoi le hash ? Aucune règle de réécriture serveur n'est nécessaire :
 * chaque vue possède une URL partageable et le bouton « Précédent » du
 * navigateur fonctionne nativement. Le service worker et les liens profonds
 * restent simples à gérer.
 *
 * Format des routes :
 *   #/                      → tableau de bord
 *   #/parcours              → parcours chronologique
 *   #/bibliotheque          → bibliothèque (catégories)
 *   #/bibliotheque/:slug    → page d'une collection
 *   #/collection            → ma collection
 *   #/comic/:id             → fiche album
 *   #/admin                 → administration (protégée)
 */

const ROUTES = [
  { name: 'dashboard', pattern: /^\/?$/, nav: 'dashboard' },
  { name: 'parcours', pattern: /^\/parcours\/?$/, nav: 'parcours' },
  { name: 'library', pattern: /^\/bibliotheque\/?$/, nav: 'library' },
  { name: 'category', pattern: /^\/bibliotheque\/([^/]+)\/?$/, nav: 'library', params: ['slug'] },
  { name: 'collection', pattern: /^\/collection\/?$/, nav: 'collection' },
  { name: 'comic', pattern: /^\/comic\/([^/]+)\/?$/, nav: 'library', params: ['id'] },
  { name: 'admin', pattern: /^\/admin\/?$/, nav: 'admin', admin: true }
];

function safeDecode(value) {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Transforme un hash (ex. "#/comic/secret-wars?x=1") en descripteur de route.
 * Ne lève jamais : toute route inconnue devient « not-found ».
 */
export function resolveRoute(hash = window.location.hash) {
  let raw = String(hash || '').replace(/^#/, '');
  if (!raw) raw = '/';
  if (!raw.startsWith('/')) raw = `/${raw}`;

  const queryIndex = raw.indexOf('?');
  const path = queryIndex >= 0 ? raw.slice(0, queryIndex) : raw;
  const queryString = queryIndex >= 0 ? raw.slice(queryIndex + 1) : '';
  const query = Object.fromEntries(new URLSearchParams(queryString).entries());

  for (const route of ROUTES) {
    const match = path.match(route.pattern);
    if (!match) continue;
    const params = {};
    (route.params || []).forEach((key, index) => {
      params[key] = safeDecode(match[index + 1] || '');
    });
    return {
      name: route.name,
      path,
      params,
      query,
      nav: route.nav,
      admin: Boolean(route.admin),
      found: true
    };
  }

  return { name: 'not-found', path, params: {}, query, nav: null, admin: false, found: false };
}

/**
 * Démarre l'écoute des changements de route.
 * @param {(route: object) => void} onChange
 */
export function startRouter(onChange) {
  const handle = () => onChange(resolveRoute());
  window.addEventListener('hashchange', handle);
  handle();
  return () => window.removeEventListener('hashchange', handle);
}

/** Navigation programmatique. */
export function navigate(path, { replace = false } = {}) {
  const clean = String(path || '/').replace(/^#/, '');
  const target = `#${clean.startsWith('/') ? clean : `/${clean}`}`;
  if (window.location.hash === target) return;
  if (replace) {
    window.location.replace(target);
  } else {
    window.location.hash = target;
  }
}

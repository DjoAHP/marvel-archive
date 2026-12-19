import { sanitizeRecord } from './personal.repository.js';

/**
 * Fusion pure de deux progressions personnelles (invité/local ↔ cloud).
 *
 * Règles :
 *   - album présent d'un seul côté → conservé (et envoyé au cloud s'il vient du local) ;
 *   - album présent des deux côtés → l'enregistrement au `updated_at` le plus récent gagne ;
 *     en cas d'égalité, le cloud est conservé (aucune écriture inutile) ;
 *   - chaque enregistrement est nettoyé par sanitizeRecord (invariants métier).
 *
 * @param {Record<string, object>} [localItems]
 * @param {Record<string, object>} [cloudItems]
 * @returns {{
 *   merged: Record<string, object>,
 *   toUpload: Record<string, object>,
 *   stats: { localOnly: number, cloudOnly: number, conflictsLocalWins: number, conflictsCloudWins: number }
 * }}
 */
export function mergePersonal(localItems = {}, cloudItems = {}) {
  const local = localItems && typeof localItems === 'object' ? localItems : {};
  const cloud = cloudItems && typeof cloudItems === 'object' ? cloudItems : {};

  const merged = {};
  const toUpload = {};
  const stats = {
    localOnly: 0,
    cloudOnly: 0,
    conflictsLocalWins: 0,
    conflictsCloudWins: 0
  };

  const ids = new Set([...Object.keys(local), ...Object.keys(cloud)]);

  for (const id of ids) {
    const hasLocal = Object.prototype.hasOwnProperty.call(local, id) && local[id] != null;
    const hasCloud = Object.prototype.hasOwnProperty.call(cloud, id) && cloud[id] != null;

    if (hasLocal && !hasCloud) {
      const clean = sanitizeRecord(local[id]);
      merged[id] = clean;
      toUpload[id] = clean;
      stats.localOnly += 1;
      continue;
    }

    if (!hasLocal && hasCloud) {
      merged[id] = sanitizeRecord(cloud[id]);
      stats.cloudOnly += 1;
      continue;
    }

    if (hasLocal && hasCloud) {
      const localTime = Date.parse(local[id]?.updated_at || '');
      const cloudTime = Date.parse(cloud[id]?.updated_at || '');
      const localMs = Number.isFinite(localTime) ? localTime : -Infinity;
      const cloudMs = Number.isFinite(cloudTime) ? cloudTime : -Infinity;

      if (localMs > cloudMs) {
        const clean = sanitizeRecord(local[id]);
        merged[id] = clean;
        toUpload[id] = clean;
        stats.conflictsLocalWins += 1;
      } else {
        // Cloud plus récent OU égalité : le cloud fait foi.
        merged[id] = sanitizeRecord(cloud[id]);
        stats.conflictsCloudWins += 1;
      }
    }
  }

  return { merged, toUpload, stats };
}

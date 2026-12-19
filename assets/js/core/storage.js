import { APP_CONFIG } from '../config/app.config.js';

/**
 * Accès sécurisé au localStorage.
 * Toutes les clés sont préfixées par la version de l'application.
 */

function fullKey(key) {
  return `${APP_CONFIG.storage.prefix}:${key}`;
}

export function storageAvailable() {
  try {
    const probe = `${fullKey('__probe__')}`;
    window.localStorage.setItem(probe, '1');
    window.localStorage.removeItem(probe);
    return true;
  } catch {
    return false;
  }
}

export function readJson(key, fallback = null) {
  try {
    const raw = window.localStorage.getItem(fullKey(key));
    if (raw === null) return fallback;
    return JSON.parse(raw);
  } catch (error) {
    console.warn(`[storage] Lecture impossible pour « ${key} »`, error);
    return fallback;
  }
}

/**
 * Écrit une valeur JSON. Retourne { ok, error } pour permettre
 * à l'appelant de signaler un quota dépassé ou un stockage bloqué.
 */
export function writeJson(key, value) {
  try {
    window.localStorage.setItem(fullKey(key), JSON.stringify(value));
    return { ok: true, error: null };
  } catch (error) {
    console.warn(`[storage] Écriture impossible pour « ${key} »`, error);
    return { ok: false, error };
  }
}

export function removeKey(key) {
  try {
    window.localStorage.removeItem(fullKey(key));
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error };
  }
}

export function readText(key, fallback = '') {
  try {
    return window.localStorage.getItem(fullKey(key)) ?? fallback;
  } catch {
    return fallback;
  }
}

export function writeText(key, value) {
  try {
    window.localStorage.setItem(fullKey(key), String(value));
    return { ok: true, error: null };
  } catch (error) {
    return { ok: false, error };
  }
}

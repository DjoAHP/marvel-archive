/**
 * Constantes métier et libellés d'interface.
 * Une seule source de vérité pour les statuts, l'importance et les types d'édition.
 */

export const STATUS = {
  to_buy: {
    value: 'to_buy',
    label: 'À acheter',
    actionLabel: 'À acheter',
    icon: 'ShoppingCart',
    description: "À ajouter à votre collection."
  },
  owned: {
    value: 'owned',
    label: 'Possédé',
    actionLabel: 'Possédé',
    icon: 'Bookmark',
    description: 'Dans votre collection, pas encore lu.'
  },
  read: {
    value: 'read',
    label: 'Lu',
    actionLabel: 'Lu',
    icon: 'CircleCheck',
    description: 'Lu — et donc nécessairement possédé.'
  }
};

export const STATUS_ORDER = ['to_buy', 'owned', 'read'];

export function normalizeStatus(value) {
  return STATUS[value] ? value : 'to_buy';
}

/** Un album lu est toujours possédé ; un album possédé n'est pas forcément lu. */
export function isOwnedStatus(status) {
  return status === 'owned' || status === 'read';
}

export const IMPORTANCE = {
  essential: { value: 'essential', label: 'Incontournable', short: 'Clé', tone: 'essential', rank: 4 },
  high: { value: 'high', label: 'Importante', short: 'Haute', tone: 'high', rank: 3 },
  medium: { value: 'medium', label: 'Utile', short: 'Moyenne', tone: 'medium', rank: 2 },
  low: { value: 'low', label: 'Complément', short: 'Basse', tone: 'low', rank: 1 }
};

export function getImportance(value) {
  return IMPORTANCE[value] || IMPORTANCE.medium;
}

export const EDITION_TYPES = {
  original_arc: 'Récit original',
  event: 'Événement',
  classic: 'Classique / roman graphique',
  one_shot: 'One-shot',
  french_edition: 'Édition française'
};

export function getEditionType(value) {
  return EDITION_TYPES[value] || 'Récit original';
}

export const DATA_STATUS = {
  demo: { label: 'Démonstration', tone: 'warning' },
  local: { label: 'Ajout local', tone: 'info' },
  shared: { label: 'Ajout partagé', tone: 'info' },
  verified: { label: 'Vérifié', tone: 'success' }
};

export function getDataStatus(value) {
  return DATA_STATUS[value] || DATA_STATUS.demo;
}

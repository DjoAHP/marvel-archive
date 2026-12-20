# Configuration Firebase — Guide pas à pas (Phases 3 & 4)

> **Statut vérifié au 20/12/2026**
>
> - La **Phase 3** (Firebase Authentication Google + synchronisation Firestore de la progression personnelle) est **implémentée et validée en réel** sur un projet Firebase : configuration Web renseignée dans `assets/js/config/firebase.config.js` (`enabled: true`), Google Auth activé, domaine `localhost` autorisé, Cloud Firestore créé, `firestore.rules` **publiées via la console**, connexion Google, écriture/lecture Firestore, persistance au rechargement, migration invité → compte avec fusion, hors-ligne, multi-appareils, déconnexion et effacement testés avec succès par l'utilisateur.
> - La **Phase 4** (administration partagée du catalogue via `catalog_overrides`, réservée au custom claim `admin`) est **implémentée, testée en simulé et validée en réel** : 16 suites E2E (`tests/e2e_phase4.py`, backend Firestore simulé) + 14 tests unitaires (`tests/unit_phase4_admin_remote.test.mjs`), non-régression Phase 1 (14/14) et Phase 3 (17/17). Côté projet réel (20/12/2026) : règles durcies republiées, custom claim `admin: true` posé via `~/marvel-admin-tools/set-admin.js`, domaine Netlify autorisé, et l'utilisateur a **confirmé 5 vérifications guidées de la checklist §6 bis** : création partagée visible par un visiteur sans compte (sans rechargement, encart et marque `PARTAGÉ`), masquage puis restauration, refus d'accès sans claim (« Accès restreint »), hors-ligne puis reconnexion, reset par saisie de `RÉINITIALISER`. Les 4 vérifications réelles restantes ont été **confirmées par l'utilisateur le 20/12/2026** (modification de base vue visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies) : la checklist §6 bis est clôturée ; le rejet au retour réseau reste couvert en simulé (suite 10b) et le refus d'écriture côté règles par l'émulateur.
> - La **Phase 5** (tests des règles sur émulateur) est **implémentée et validée** : suite `tests/rules/` (16/16 contre l'émulateur Firestore local, projet factice `demo-marvel-archive`, non-vacuité vérifiée par mutation temporaire des règles), exécutée par `bash tests/rules/run.sh` — voir `tests/rules/README.md`.
> - Le code reste couvert par les tests automatisés : **25 tests unitaires Node**, **14 suites E2E Phase 1** (mode démo forcé par interception), **17 suites E2E Phase 3** et **16 suites E2E Phase 4** avec un **backend Firebase simulé** (`tests/mock_firebase_backend.js`) — aucun réseau Firebase dans les tests automatisés — et **16 tests des règles Firestore sur émulateur** (`tests/rules/`, projet factice local).
> - **Limites restantes** : les tests de règles tournent sur l'**émulateur Firestore local** (projet factice `demo-marvel-archive`), pas sur le projet réel, et il n'existe pas de suite E2E automatisée contre le projet réel. La version **durcie Phase 4** a été republiée et validée par l'usage le 20/12/2026 ; le refus d'écriture côté règles pour un non-admin et la validation des documents sont couverts par `tests/rules/` (16/16).
> - Pour revenir au mode démonstration locale : passer `FIREBASE_CONFIG.enabled` à `false` dans `assets/js/config/firebase.config.js`.
> - **Site en ligne** : <https://marvel-archive-app.netlify.app>, déployé automatiquement par Netlify à chaque push sur `main` du dépôt <https://github.com/DjoAHP/marvel-archive>. Le domaine `marvel-archive-app.netlify.app` a été **ajouté le 20/12/2026** dans *Authentication → Settings → Authorized domains*, autorisant la connexion Google sur le site déployé (en plus de `localhost`).
>
> Ce guide décrit la procédure complète pour configurer un projet Firebase, déployer les règles, obtenir le claim admin et faire la validation réelle (Phases 3 et 4).

---

## 1. Ce qui existe déjà dans le dépôt

| Fichier | Rôle |
|---|---|
| `assets/js/config/firebase.config.js` | Bloc de config Web + drapeau `enabled` (actuellement `true` sur le projet réel ; `false` = mode démo) + `adminEmails`. |
| `assets/js/services/firebase.provider.js` | Validation de config, import dynamique du SDK `11.6.0` depuis gstatic, création App/Auth/Firestore (cache persistant) et backend réel. |
| `assets/js/services/auth.service.js` | Démo locale (Firebase off) ou Firebase Auth : `onAuthStateChanged`, Google popup avec repli redirection, `signOut`, custom claim `admin`, erreurs traduites. |
| `assets/js/services/sync.service.js` | Fabrique d'états de synchronisation honnêtes (`local`, `config-error`, `initializing`, `sdk-unavailable`, `guest`, `syncing`, `synced`, `offline`, `error`). |
| `assets/js/services/session.service.js` | Cycle de vie de la session : restauration, cache local par uid, abonnement temps réel `onSnapshot`, migration, écritures optimistes, effacement, connectivité. |
| `assets/js/data/personal.merge.js` | Fusion pure album par album (`mergePersonal`) : `updated_at` le plus récent gagne, égalité → cloud. |
| `assets/js/data/personal.remote.js` | Cache local par compte (`personal:cache:<uid>`) et migration invité → cloud (`migrateGuestToCloud`, vide l'invité seulement après succès complet). |
| `firestore.rules` | Règles de sécurité : lecture publique et écriture admin validée pour `catalog_overrides` (durcies en Phase 4 : `kind`, ids, bornes de chaînes/listes, fiche `comic` complète ou `null`, couverture ≤ 600 000 caractères, `updated_by` = requérant), données personnelles par propriétaire avec invariants de statuts et `Timestamp`. **Version durcie Phase 4 republiée sur le projet réel le 20/12/2026 ; non testées sur émulateur.** |
| `firebase.json`, `firestore.indexes.json` | Déclaration Firestore (règles + index) et Hosting statique alternatif à Netlify. |
| `assets/js/data/admin.remote.js`, `assets/js/services/catalog-sync.service.js`, `assets/js/pages/admin-shared.page.js`, `assets/js/components/admin-form.js` | **Phase 4** : helpers partagés (normalisation, tailles, états, erreurs), abonnement public temps réel à `catalog_overrides`, écran d'administration partagée, formulaire album (modes local/partagé). |
| `tests/mock_firebase_backend.js`, `tests/e2e_phase3.py`, `tests/e2e_phase4.py` | Backend Firebase simulé (personnel **et** catalogue : surcharges, file hors-ligne, claim admin, erreurs) + 17 suites E2E Phase 3 et 16 suites E2E Phase 4 (aucun accès réseau Firebase). |

Comportement avec `enabled: true` **avant** de renseigner la config : l'application affiche « Configuration Firebase incomplète », reste en invité local, désactive le bouton de connexion et masque l'administration. Aucune fausse connexion.

---

## 2. Créer le projet Firebase (console)

1. Ouvrir la [console Firebase](https://console.firebase.google.com/) et créer un projet (ex. `marvel-archive`). Google Analytics est optionnel.
2. **Authentication** → *Commencer* → onglet **Sign-in method** → activer **Google** (choisir l'email de support) → Enregistrer.
3. **Firestore Database** → *Créer une base de données* → mode **production** → choisir une région proche (ex. `europe-west1`).
4. **Paramètres du projet** (roue crantée) → *Vos applications* → ajouter une application **Web** (`</>`), nommer par exemple `MARVEL ARCHIVE Web` (ne pas cocher Hosting pour l'instant).
5. Copier l'objet de configuration Web proposé (`apiKey`, `authDomain`, `projectId`, `storageBucket`, `messagingSenderId`, `appId`).

> La configuration Web Firebase est **publique** par nature : elle identifie le projet, elle ne donne aucun droit. La sécurité vient des règles Firestore et des règles d'authentification. **Ne jamais** mettre de clé privée ou de compte de service dans le frontend.

6. **Authentication → Settings → Authorized domains** : vérifier que `localhost` y est, et ajouter le domaine Netlify du projet : `marvel-archive-app.netlify.app` (ou votre domaine personnalisé). Sans cela, Google refusera la connexion en ligne (`auth/unauthorized-domain`) ; `localhost` ne suffit pas pour le site déployé.

---

## 3. Renseigner la configuration Web dans l'application

Éditer `assets/js/config/firebase.config.js` :

```js
export const FIREBASE_CONFIG = {
  enabled: true, // passer à true quand la config ci-dessous est renseignée

  config: {
    apiKey: 'AIza…',
    authDomain: 'marvel-archive.firebaseapp.com',
    projectId: 'marvel-archive',
    storageBucket: 'marvel-archive.appspot.com',
    messagingSenderId: '1234567890',
    appId: '1:1234567890:web:abcdef'
  },

  adminEmails: []
};
```

Règles de validation côté client (`validateFirebaseConfig`) : `apiKey`, `authDomain`, `projectId` et `appId` sont obligatoires, non vides, sans placeholder (`…`, `VOTRE_`, `YOUR_`, `XXX`). `storageBucket` et `messagingSenderId` ne sont pas bloquants.

Le dépôt est actuellement configuré avec `enabled: true` et la configuration Web d'un projet réel validé. Passer `enabled` à `false` restaure le mode démonstration locale (seed de démonstration, admin locale, 14 suites Phase 1).

---

## 4. Custom claim administrateur (Phase 4)

L'écriture partagée du catalogue dans Firestore (`catalog_overrides`) et l'accès à l'écran d'administration reposent sur un **custom claim** `admin: true`, défini uniquement côté serveur. Côté application, un compte avec ce claim voit l'entrée « Administration » dans la navigation et l'écran « Administration partagée » sur `#/admin` ; un compte sans claim (ou un invité) voit un écran d'accès restreint explicite. La sécurité réelle est enforced par les règles Firestore — la garde client n'est qu'une défense en profondeur.

Exemple de script d'administration (à exécuter **hors application**, avec un compte de service téléchargé depuis la console → *Paramètres du projet → Comptes de service* → *Générer une nouvelle clé privée*) :

```js
// scripts/set-admin.js — exemple à créer séparément, jamais embarqué dans le frontend
// Prérequis : npm install firebase-admin
const admin = require('firebase-admin');

admin.initializeApp({
  credential: admin.credential.cert(require(process.env.SERVICE_ACCOUNT_PATH))
});

const uid = process.argv[2];
if (!uid) {
  console.error('Usage : node scripts/set-admin.js <uid>');
  process.exit(1);
}

admin
  .auth()
  .setCustomUserClaims(uid, { admin: true })
  .then(() => console.log(`Custom claim admin défini pour ${uid}`))
  .then(() => admin.app().delete())
  .catch((error) => {
    console.error(error);
    process.exit(1);
  });
```

- Récupérer l'`uid` de l'utilisateur dans **Authentication → Users** après sa première connexion Google.
- L'utilisateur doit se reconnecter (ou rafraîchir son jeton) pour que le claim soit pris en compte.
- Ne jamais accorder ce claim depuis le client.
- Pour retirer les droits : `setCustomUserClaims(uid, { admin: false })`.

---

## 5. Déployer les règles et index Firestore

Deux options.

### Option A — Console Firebase (sans installer d'outil)

1. Ouvrir **Firestore Database → Règles**.
2. Coller l'intégralité du contenu de `firestore.rules` du dépôt, puis **Publier**.
3. `firestore.indexes.json` est vide (aucun index composite requis pour `users/{uid}/personal`).

### Option B — Firebase CLI

Prérequis : Node.js + Firebase CLI (`npm install -g firebase-tools`).

```bash
firebase login
firebase use --add                      # sélectionner le projet créé (alias par défaut)
firebase deploy --only firestore:rules,firestore:indexes
```

Hébergement Firebase optionnel à la place de Netlify :

```bash
firebase deploy --only hosting
```

`firebase.json` publie la racine en excluant `docs/`, `tests/`, `README.md`, les configurations et fichiers sensibles.

### Ce que vérifient les règles (`firestore.rules`)

- `catalog_overrides/{comicId}` (durcies en Phase 4) : lecture publique ; création / mise à jour / suppression réservées au custom claim `admin == true` **avec validation stricte du document** :
  - `id` = id du document, slug ASCII minuscules/traits d'union ≤ 48 caractères (suffixe `-2`, `-3`… autorisé) ;
  - `kind` ∈ `created | updated | deleted` ; `comic` complet et valide ou `null` (tombstone) ;
  - fiche validée : types (`title_fr` ≤ 200, `title_original`/`summary`/`impact`/`notes` bornés, listes `author`/`artist`/`issues` ≤ 30 entrées bornées, `original_year` entier 1900–2035, `importance`/`edition_type`/`data_status` dans leurs enums, `reading_order` entier ou `null`, booléens `in_reading_path`, listes d'ids `collects_ids`/`duplicates`/`categories`) ;
  - `cover` : vide, URL `https`/relative, ou data URL `data:image/(png|jpeg|webp|gif);base64,` de **≤ 600 000 caractères** ;
  - `updated_at` de type `timestamp` ; `updated_by` **égal à l'uid du requérant** ; `updated_by_name` ≤ 80 caractères ;
  - clés strictes : aucun champ hors schéma.
- `users/{uid}` : lisible et modifiable uniquement par le propriétaire ; clés strictes `displayName`, `email`, `createdAt`, `updatedAt` ; `createdAt` et `updatedAt` doivent être des `timestamp` ; `createdAt` immuable en mise à jour ; suppression interdite.
- `users/{uid}/personal/{comicId}` : propriétaire uniquement ; clés strictes `status`, `owned_at`, `read_at`, `updated_at`, `note?` :
  - `status` ∈ `to_buy | owned | read` ;
  - `updated_at` obligatoire de type `timestamp` ;
  - `to_buy` ⇒ `owned_at` et `read_at` nuls ;
  - `owned` ⇒ `owned_at` non nul de type `timestamp`, `read_at` nul ;
  - `read` ⇒ `owned_at` et `read_at` non nuls de type `timestamp` (lu implique possédé) ;
  - `note` optionnelle, chaîne non vide ≤ 1000 caractères.
- `users/{uid}/settings/{settingId}` : propriétaire uniquement (non utilisé en Phase 3).
- Tout le reste : refus par défaut.

> **Statut des règles au 20/12/2026** : la version **Phase 3** a été publiée sur le projet réel via la console et validée par l'usage (écriture/lecture propriétaire, migration, effacement). La version **durcie Phase 4** (validation des surcharges) a été **republiée par l'utilisateur le 20/12/2026** et validée par l'usage (administration fonctionnelle). Elle est **couverte par la suite de tests sur émulateur `tests/rules/`** (16/16, `@firebase/rules-unit-testing`, projet factice `demo-marvel-archive`) : anonyme, utilisateur sans claim, `admin: false`, admin, validation stricte, espace personnel, profil, préférences et refus par défaut. L'émulateur valide la logique des règles ; il ne remplace pas un test sur le projet réel.
>
> ⚠️ **Point d'attention** : une règle invalide (syntaxe ou logique) peut bloquer **toutes** les écritures du projet. Publier d'abord les règles durcies, puis faire immédiatement le test d'écriture Phase 3 (modifier un statut personnel) **et** le test Phase 4 (créer un album partagé) pour confirmer que rien n'est cassé ; en cas de problème, remettre la version précédente depuis l'historique de la console.

---

## 6. Checklist de validation réelle

> **Validation réelle effectuée avec succès par l'utilisateur le 19/12/2026** (étapes 1 à 12 et 14). L'étape 13 (tentatives d'accès anonyme / autre uid) n'a pas fait l'objet d'un test manuel rapporté : elle est à couvrir par les tests émulateur en Phase 5. La checklist reste utile pour refaire la validation sur un autre projet.

Une fois le projet créé et la configuration renseignée :

1. Servir l'application en local (`python3 -m http.server 4173 --bind 127.0.0.1`) et ouvrir **`http://localhost:4173/`** (préférer `localhost` à `127.0.0.1`, déjà présent par défaut dans les domaines autorisés Firebase ; si vous utilisez `127.0.0.1`, ajoutez-le aussi dans *Authorized domains*).
2. Le catalogue est consultable **sans compte**. Le chip de synchronisation indique « Mode invité ». L'entrée « Administration » est absente.
3. Ajouter quelques statuts en invité (dans **Ma collection**), vérifier qu'ils sont stockés localement (`marvel_archive_v1:personal:guest`).
4. Ouvrir la modale Profil → **Se connecter avec Google** : la popup Google s'ouvre, la connexion aboutit. Si la popup est bloquée, l'application bascule sur une redirection.
5. Après connexion : le chip indique « Synchronisé » (uniquement après confirmation serveur), la progression invitée est importée dans `users/{uid}/personal/*` (console Firestore), le stockage invité est vidé, et un toast indique le nombre d'albums importés.
6. Modifier un statut : observer brièvement « Synchronisation… » puis « Synchronisé » ; vérifier le document dans Firestore (`owned_at`, `read_at`, `updated_at` de type `timestamp` et conformes aux invariants).
7. Recharger la page : la session est restaurée, l'état est « Synchronisé ».
8. **Multi-appareils** : se connecter avec le même compte Google sur un second navigateur ou un téléphone ; modifier un statut sur l'un, vérifier qu'il apparaît sur l'autre sans rechargement.
9. **Hors-ligne** : couper le réseau ; le chip indique « Hors ligne — en attente » ; modifier un statut ; rétablir le réseau : l'écriture part vers Firestore et l'état revient à « Synchronisé ».
10. **Déconnexion** : la progression du compte reste dans Firestore ; l'invité revient à une progression locale vide (le cache du compte n'est jamais chargé comme invité).
11. **Effacement** : invité → efface le stockage local ; connecté → supprime les documents `users/{uid}/personal/*` dans Firestore et le cache local. En cas d'échec, la progression est conservée et l'erreur est affichée.
12. **Configuration invalide** : vider `apiKey` dans `firebase.config.js` et recharger → « Configuration Firebase incomplète », bouton de connexion désactivé.
13. **Règles** : dans la console Firestore, tenter une lecture/écriture anonyme ou depuis un autre uid → refus. Seul le propriétaire accède à ses données.
14. Vérifier que `FIREBASE_CONFIG.enabled` reste documenté comme optionnel : remettre `false` restaure exactement le mode démo Phase 1.

En cas de problème, la console du navigateur (F12) affiche les codes d'erreur Firebase ; l'application traduit les plus courants (`auth/unauthorized-domain`, `auth/operation-not-allowed`, `auth/popup-blocked`, `auth/popup-closed-by-user`, `auth/network-request-failed`, `auth/too-many-requests`).

---

## 6 bis. Checklist de validation réelle — Phase 4 (administration partagée)

> **État au 20/12/2026 — checklist clôturée** : règles durcies republiées (§5), custom claim `admin: true` défini (§4), domaine Netlify autorisé. **Confirmés par l'utilisateur le 20/12/2026** : items 1, 2, 3 (création partagée + visiteur), 4 (modification de base vue visiteur), 5 (masquage/restauration), 6 (statut orphelin intact), 7 (reset), 8 (garde client), 9 (hors-ligne/reconnexion), 11 (limite > 420 Ko), 12 (écriture personnelle après règles durcies). **Couverts par l'émulateur** : refus d'écriture côté règles pour non-admin et validation des surcharges. **Couvert en simulé** : item 10, rejet au retour réseau avec rollback (suite 10b Phase 4). Checklist conservée pour refaire la validation sur un autre projet.

1. ✅ Recharger l'application connectée : l'entrée « Administration » apparaît dans la navigation, `#/admin` affiche « Administration partagée — Cloud Firestore » avec votre identité et le badge « Surcharges synchronisées ». *(confirmé 20/12/2026)*
2. ✅ Ajouter un album (titre, année, collection, couverture) : le badge passe brièvement par la synchronisation puis revient ; l'album apparaît dans le tableau avec le badge « Ajout partagé », vos nom et date. Vérifier le document `catalog_overrides/<id>` dans la console Firestore (`kind: created`, `updated_by` = votre uid, `updated_at` timestamp). *(confirmé 20/12/2026)*
3. ✅ **Visiteur** (navigation privée ou autre appareil, sans compte) : l'album ajouté est visible **sans rechargement** dans la collection et sa fiche (badge `PARTAGÉ`, encart « Album ajouté par un administrateur »). *(confirmé 20/12/2026)*
4. ✅ Modifier une fiche de base (titre, résumé) : la modification est visible pour le visiteur, avec badge « Modifié » et métadonnées dans le tableau admin. *(confirmé 20/12/2026)*
5. ✅ Masquer un album de base : tombstone `kind: deleted` dans Firestore, album absent pour le visiteur ; bascule « Afficher les albums masqués (1) » côté admin ; restaurer → document supprimé, album de retour pour tous. *(confirmé 20/12/2026)*
6. ✅ Supprimer l'album ajouté : document retiré de Firestore ; **le statut personnel d'un lecteur qui l'avait marqué reste intact** (orphelin conservé) — vérifier `users/{uid}/personal` inchangé. *(confirmé 20/12/2026)*
7. ✅ **Réinitialisation** : créer 2–3 surcharges, puis « Réinitialiser les surcharges » → saisir `RÉINITIALISER` → collection `catalog_overrides` vide dans la console, catalogue JSON de base restauré pour tous les visiteurs. *(confirmé 20/12/2026)*
8. ✅ **Refus sans droit** : se connecter avec un second compte Google **sans claim** → `#/admin` affiche « Accès restreint » *(garde client confirmée 20/12/2026)* ; toute tentative d'écriture directe via la console Firestore en tant que non-admin est refusée (règles) — **couvert par les tests émulateur** `tests/rules/` (anonyme, sans claim, `admin: false`).
9. ✅ **Hors-ligne** (admin) : couper le réseau, ajouter un album (toast « Hors-ligne : modification en attente… », badge « Hors ligne — surcharges en cache », bouton de reset désactivé), rétablir le réseau → écriture confirmée, badge « Surcharges synchronisées », document présent dans la console. *(confirmé 20/12/2026)*
10. ✅ **Rejet au retour réseau** (optionnel, avancé) : hors-ligne, soumettre un ajout, puis retirer le claim `admin` depuis un script admin **avant** de rétablir le réseau → l'écriture est rejetée, toast « Droits administrateur requis », retour au catalogue serveur (rollback visible). *(couvert en simulé — suite 10b Phase 4 — et refus serveur couvert par `tests/rules/` ; non rejoué manuellement en réel)*
11. ✅ Vérifier les limites : tenter un ajout avec une image > 420 Ko → refus client, aucun document créé dans Firestore. *(confirmé 20/12/2026)*
12. ✅ Reconfirmer la Phase 3 : modifier un statut personnel et se déconnecter/reconnecter (les règles durcies ne doivent rien casser). *(confirmé 20/12/2026)*

---

## 7. Modèle Firestore Phases 3 & 4

```text
users/{uid}
  { displayName, email, createdAt, updatedAt }     // Timestamps

users/{uid}/personal/{comicId}
  {
    status: 'to_buy' | 'owned' | 'read',
    owned_at: Timestamp | null,
    read_at: Timestamp | null,
    updated_at: Timestamp,
    note?: string                                    // omise si vide
  }

users/{uid}/settings/preferences                     // réservé (non utilisé en Phase 3)

catalog_overrides/{comicId}                          // Phase 4 : surcharges partagées du catalogue
  {
    id: string,                                      // = comicId (slug ≤ 48 + suffixe éventuel)
    kind: 'created' | 'updated' | 'deleted',
    comic: object | null,                            // fiche complète (data_status 'shared' pour un ajout) ou null (tombstone)
    updated_at: Timestamp,
    updated_by: string,                              // uid admin (imposé par les règles)
    updated_by_name: string                         // ≤ 80 caractères
  }
```

- Le catalogue de base reste un fichier JSON statique servi avec l'application ; les surcharges sont fusionnées côté client (`mergeCatalog`), dernier écrivain gagne, temps réel pour tous les visiteurs.
- Limites applicatives : couverture ≤ 420 Ko bruts / data URL ≤ 600 000 caractères, document ≤ 900 Ko (contrôles client + règle serveur sur la couverture).

- Le catalogue de base reste un fichier JSON statique servi avec l'application.
- Côté client, les dates sont stockées en chaînes ISO dans `localStorage` ; la conversion ISO ↔ `Timestamp` Firestore est centralisée dans `assets/js/services/firebase.provider.js`.
- Cache persistant du SDK : `persistentLocalCache` + `persistentMultipleTabManager` (repli `getFirestore` si IndexedDB est indisponible).

---

## 8. Sécurité — pièges à éviter

- **Ne jamais** se fier à `user.isAdmin` côté client pour la sécurité : uniquement un custom claim vérifié par les règles.
- **Ne jamais** stocker de clé privée ou de compte de service dans le dépôt frontend.
- **Ne pas** rendre `users/{uid}` lisible publiquement.
- **Ne pas** désactiver les règles (« mode test ») sur un projet accessible publiquement.
- **Ne jamais** afficher « Synchronisé » tant que l'écriture Firestore n'est pas confirmée (le code ne le fait pas : `synced` exige un snapshot serveur sans écriture en attente).
- **Ne pas** mettre les statuts personnels dans le JSON public du catalogue.
- **Ne pas** vider le stockage invité tant que toutes les écritures de migration ne sont pas confirmées.

---

## 9. Tests automatisés (sans projet Firebase réel)

```bash
# Unitaires (fusion + états de synchro Phase 3 ; normalisation/surcharges Phase 4) — Node v18+
node --test tests/unit_personal_merge.test.mjs tests/unit_phase4_admin_remote.test.mjs

# Règles Firestore sur l'émulateur local (JRE + dépendances tests/rules/ ; projet factice demo-marvel-archive)
bash tests/rules/run.sh

# Non-régression Phase 1 (mode démo forcé par interception de firebase.config.js)
python3 -u tests/e2e_phase1.py

# Phase 3 avec backend Firebase simulé (fausse config + mock, aucun réseau Firebase)
python3 -u tests/e2e_phase3.py

# Phase 4 : administration partagée avec le même backend simulé
python3 -u tests/e2e_phase4.py
```

La suite `tests/e2e_phase3.py` couvre : config incomplète, SDK indisponible, invité et écran partagé, connexion popup (claim admin), transitions de synchro, rechargement, mise à jour distante, migration cloud vide, fusion avec conflits, échec partiel de migration, erreur d'écriture, hors-ligne / retour réseau, déconnexion, effacement (invité, compte, échec), popup bloquée → redirection, popup fermée, domaine non autorisé et mobile 390 px.

La suite `tests/e2e_phase4.py` couvre : accès invité/non-admin, chargement admin (surcharges locales ignorées), création partagée, modification de base + temps réel visiteur + restauration, masquage + albums masqués, suppression d'un ajout partagé (statuts orphelins intacts), reset renforcé (succès, échec partiel, reprise), validation et limites de taille, refus d'écriture et claim perdu, hors-ligne puis reconnexion, rejet au retour réseau (rollback), lecture refusée + réessayer, temps réel multi-admin, visiteur public (dont premier chargement hors-ligne) et mobile 390 px. Elle rejoue aussi les suites Phase 1 et Phase 3 en non-régression (ignorable avec `SKIP_REGRESSION=1`).

La suite `tests/rules/` (16 tests, Node + `@firebase/rules-unit-testing`, exécutée par `bash tests/rules/run.sh` contre l'émulateur Firestore local et le projet factice `demo-marvel-archive`) couvre les **règles Firestore** elles-mêmes : lecture publique de `catalog_overrides`, écriture refusée pour anonyme / utilisateur sans claim / `admin: false`, écriture admin valide (création, modification, suppression, tombstone), validation stricte (ids, champs, bornes, couverture ≤ 600 000 caractères, `updated_by` = uid), espace personnel (propriétaire, invariants `to_buy`/`owned`/`read`, note, refus des autres et de l'admin), profil (`createdAt` immuable, suppression refusée), préférences et refus par défaut. Prérequis et limites : `tests/rules/README.md`.

Les tests `tests/e2e_phase1.py` forcent `FIREBASE_CONFIG.enabled = false` par interception, même si le dépôt est configuré sur un projet réel. Les tests unitaires vérifient l'état de synchronisation par défaut selon `FIREBASE_CONFIG.enabled` et, pour la Phase 4, la normalisation des documents, les bornes de taille, les états dérivés du catalogue et la traduction des erreurs.

Ces tests E2E valident le **comportement applicatif** contre un modèle simulé du backend ; les règles Firestore sont validées séparément par la suite émulateur `tests/rules/` (pas sur le projet réel). La validation Phase 3 avec le vrai projet Firebase a été faite **manuellement** (voir §6) et la validation Phase 4 l'a été le 20/12/2026 (§6 bis).

---

## 10. Travaux restants après la validation réelle

### Phase 4 — Administration partagée (implémentée, validée en réel le 20/12/2026)

- [x] Écran d'administration connecté à `catalog_overrides` (lecture publique, écriture admin via custom claim) — **implémenté et testé en simulé** (16/16 suites E2E + 14 tests unitaires).
- [x] Guard admin côté client à partir du claim (`canAccessAdmin`) **et** côté règles (durcies : validation stricte des documents).
- [x] Traçabilité par surcharge : `updated_at`, `updated_by`, `updated_by_name` affichés (pas de journal d'audit complet — choix assumé).
- [x] **Republier les règles `firestore.rules` durcies** sur le projet réel (§5) — fait par l'utilisateur le 20/12/2026.
- [x] **Définir le custom claim `admin: true`** sur le compte administrateur (§4) via `~/marvel-admin-tools/set-admin.js` — fait par l'utilisateur le 20/12/2026 ; accès à l'administration confirmé.
- [x] **Ajouter `marvel-archive-app.netlify.app`** dans *Authentication → Settings → Authorized domains* — fait le 20/12/2026 (requis pour la connexion Google en ligne).
- [x] **Vérifications guidées de la checklist §6 bis** : visiteur sans compte (création partagée visible), masquage/restauration, reset par saisie, refus sans droit (garde client), hors-ligne/reconnexion — **confirmées par l'utilisateur le 20/12/2026**.
- [x] **Compléter les points restants de la checklist §6 bis** : modification de base visible visiteur, statut orphelin intact, limite > 420 Ko, écriture personnelle après règles durcies — **confirmés par l'utilisateur le 20/12/2026** ; rejet au retour réseau couvert en simulé (suite 10b) ; refus d'écriture côté règles couvert par `tests/rules/`.
- [ ] Couvertures : décider entre data URL (simple mais lourde — limites 420 Ko / 600 000 caractères appliquées) et Firebase Storage / Cloudinary.

### Phase 5 — Industrialisation

- [x] Tests des règles avec l'émulateur (`firebase-tools` + JRE portable + `@firebase/rules-unit-testing`) — `tests/rules/` 16/16, non-vacuité vérifiée par mutation ; `bash tests/rules/run.sh`.
- [ ] Tests E2E avec un compte Firebase de test réel.
- [ ] Monitoring (budget Firestore, quotas, erreurs).
- [x] Ajouter `marvel-archive-app.netlify.app` dans **Firebase Authentication → Settings → Authorized domains** — fait le 20/12/2026 ; la connexion Google sur le site déployé est donc autorisée.
- [x] Vérification HTTPS/PWA sur le domaine déployé (`https://marvel-archive-app.netlify.app`, 19/12/2026 : SW actif, routes principales, rechargement hors-ligne après un premier chargement en ligne).

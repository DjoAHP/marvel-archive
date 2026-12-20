# Tests des règles Firestore sur émulateur

Suite isolée de tests de sécurité pour `firestore.rules` (Phase 5). Elle valide la
logique des règles **localement**, contre l'émulateur Firestore de Firebase, avec un
projet **factice** `demo-marvel-archive` : elle ne se connecte **jamais** au vrai
projet Firebase et n'utilise aucune clé.

## Prérequis (hors dépôt, une fois)

- **Node.js 18+** et `npm`.
- **Java 25** (requis par l'émulateur Firestore v1.23.0, compilé en Java 25 ;
  Java 21 échoue avec `UnsupportedClassVersionError`). Option sans sudo : JRE
  Temurin portable dans `~/.local/share/java/temurin-25/` :

  ```bash
  mkdir -p ~/.local/share/java
  curl -fsSL "https://api.adoptium.net/v3/binary/latest/25/ga/linux/x64/jre/hotspot/normal/eclipse" \
    -o /tmp/temurin25-jre.tar.gz
  tar -xzf /tmp/temurin25-jre.tar.gz -C ~/.local/share/java
  ln -sfn "$(find ~/.local/share/java -maxdepth 1 -type d -name 'jdk-25*' | head -n 1)" \
    ~/.local/share/java/temurin-25
  ```

  `run.sh` utilise `JAVA_HOME`, puis `java` du `PATH`, puis ce JRE portable, et
  refuse toute version < 25.
- **Dépendances locales** : installer **hors de `/mnt/c`** puis lier par symlink.
  Sur WSL, `node_modules` sur `/mnt/c` (9p) rend le CLI Firebase inutilisable
  (~59 s par commande contre 0,7 s sur le FS Linux) :

  ```bash
  mkdir -p ~/.local/share/marvel-rules-tests
  cp tests/rules/package.json tests/rules/package-lock.json ~/.local/share/marvel-rules-tests/
  ( cd ~/.local/share/marvel-rules-tests && npm ci --no-audit --no-fund )
  rm -rf tests/rules/node_modules
  ln -s "$HOME/.local/share/marvel-rules-tests/node_modules" tests/rules/node_modules
  ```

  `tests/rules/node_modules` est un symlink ignoré par git ; `run.sh` accepte
  aussi directement `~/.local/share/marvel-rules-tests/node_modules`.
- **Émulateur Firestore** (téléchargé une fois dans `~/.cache/firebase/emulators/`) :
  `cd tests/rules && ./node_modules/.bin/firebase setup:emulators:firestore`

## Lancer les tests

```bash
bash tests/rules/run.sh
```

Le script démarre l'émulateur Firestore sur `127.0.0.1:8080`, charge le fichier
`firestore.rules` du dépôt (source unique), exécute les tests puis arrête
l'émulateur. Code de sortie `0` si tout passe, non nul sinon.

`run.sh` peut être lancé depuis n'importe quel dossier. Si le port 8080 est occupé,
arrêtez le processus concerné ou modifiez le port dans `firebase.json` et dans
`tests/rules/rules.test.mjs` (`PORT`).

## Couverture (16 tests)

- `catalog_overrides` : lecture publique (anonyme, utilisateur, admin) ; écriture
  refusée pour anonyme, utilisateur sans claim, `admin: false` ; écriture admin
  valide (création, modification, suppression, tombstone `deleted` + `comic: null`,
  id suffixé `-2`).
- Validation stricte des surcharges (refus même pour un admin) : id du document,
  `kind`, champs requis/supplémentaires, `updated_by` = uid, `updated_by_name` ≤ 80,
  `updated_at` Timestamp, cohérence `comic.id`, bornes des champs, enums, catégories
  non vides, couverture (`data:text/html` refusée, `javascript:` refusée, data URL
  600 001 refusée, 600 000 acceptée), id de document invalide (majuscule/underscore,
  préfixe `-`, > 80 caractères).
- Espace personnel `users/{uid}/personal/{comicId}` : propriétaire (`to_buy`,
  `owned`, `read`, `note`, suppression) ; invariants de statuts refusés ; autre
  utilisateur et anonyme refusés ; un admin ne peut pas lire/écrire chez un autre.
- Profil `users/{uid}` : création/mise à jour par le propriétaire, `createdAt`
  immuable, suppression et tiers refusés.
- `users/{uid}/settings/{settingId}` : propriétaire autorisé, autres refusés.
- Refus par défaut sur tout chemin inconnu, y compris pour un admin.

## Non-vacuité

Pour vérifier que la suite détecte bien une régression des règles, on peut la lancer
contre une copie mutée (sans toucher au dépôt) :

```bash
FIREBASE_RULES_PATH=/tmp/regles-permissives.rules bash tests/rules/run.sh
```

La variable d'environnement `FIREBASE_RULES_PATH` remplace le fichier de règles chargé.
Avec `isAdmin()` neutralisé (`return true;`), 2 tests de refus d'écriture doivent
échouer (`écriture non-admin refusée`, `claim admin: false insuffisant`).

## Limites

- L'émulateur **simule** Firestore localement : il valide la logique des règles, pas
  le projet réel. Les règles restent publiées dans la console Firebase par
  l'administrateur.
- Pas de test des Cloud Functions ni des règles Storage (non utilisées).
- Si `firestore.rules` évolue, mettre cette suite à jour en même temps.

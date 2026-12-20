#!/usr/bin/env bash
# MARVEL ARCHIVE — Tests des règles Firestore sur l'émulateur local.
# Projet FACTICE demo-marvel-archive : ne touche jamais le vrai projet Firebase.
set -euo pipefail

SCRIPT_DIR="$(cd "$(dirname "${BASH_SOURCE[0]}")" && pwd)"
ROOT_DIR="$(cd "$SCRIPT_DIR/../.." && pwd)"
JRE_DEFAULT="$HOME/.local/share/java/temurin-25"
NODE_MODULES_FALLBACK="$HOME/.local/share/marvel-rules-tests/node_modules"
MIN_JAVA_MAJOR=25

java_major() {
  "$1" -version 2>&1 | sed -n 's/.*version "\([0-9][0-9]*\).*/\1/p' | head -n 1
}

# 1. Java : JAVA_HOME, puis PATH, puis JRE portable. L'émulateur Firestore
#    v1.23.0 est compilé en Java 25 : une version inférieure échoue au démarrage.
JAVA_BIN=""
for candidate in "${JAVA_HOME:+$JAVA_HOME/bin/java}" "$(command -v java || true)" "$JRE_DEFAULT/bin/java"; do
  if [ -n "$candidate" ] && [ -x "$candidate" ]; then JAVA_BIN="$candidate"; break; fi
done
if [ -z "$JAVA_BIN" ]; then
  echo "ERREUR : Java introuvable." >&2
  echo "Installez le JRE portable : voir tests/rules/README.md (§ Prérequis)." >&2
  exit 1
fi
JAVA_MAJOR="$(java_major "$JAVA_BIN")"
if [ -z "$JAVA_MAJOR" ] || [ "$JAVA_MAJOR" -lt "$MIN_JAVA_MAJOR" ]; then
  echo "ERREUR : Java $MIN_JAVA_MAJOR+ requis (trouvé : ${JAVA_MAJOR:-inconnu} — $JAVA_BIN)." >&2
  echo "L'émulateur Firestore v1.23.0 est compilé en Java 25." >&2
  echo "Voir tests/rules/README.md (§ Prérequis)." >&2
  exit 1
fi
export JAVA_HOME="$(dirname "$(dirname "$(readlink -f "$JAVA_BIN")")")"
export PATH="$JAVA_HOME/bin:$PATH"

# 2. Dépendances : tests/rules/node_modules (ou symlink), sinon copie FS Linux.
FIREBASE_BIN=""
for candidate in "$SCRIPT_DIR/node_modules/.bin/firebase" "$NODE_MODULES_FALLBACK/.bin/firebase"; do
  if [ -x "$candidate" ]; then FIREBASE_BIN="$candidate"; break; fi
done
if [ -z "$FIREBASE_BIN" ]; then
  echo "ERREUR : dépendances de test absentes." >&2
  echo "Voir tests/rules/README.md (§ Prérequis) : installation sur le FS Linux + symlink." >&2
  exit 1
fi

cd "$ROOT_DIR"

# 3. Émulateur Firestore (projet factice demo- : jamais le vrai projet).
"$FIREBASE_BIN" emulators:exec \
  --only firestore \
  --project demo-marvel-archive \
  "node --test tests/rules/rules.test.mjs"

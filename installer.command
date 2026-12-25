#!/bin/bash
# Fabrique Train-it sur ce Mac et l'installe dans ~/Applications.
#   ./installer.command            installe ou met à jour
#   ./installer.command --retour   remet la version précédente
# Les outils manquants restent dans .outils : supprimer ce dossier les efface.
set -euo pipefail
cd "$(dirname "$0")"
ICI="$PWD"
APP="$HOME/Applications/Train-it.app"
PRECEDENTE="$HOME/Applications/Train-it (précédente).app"
DONNEES="$HOME/Library/Application Support/local.trainit.mac"
NODE=v26.15.1
NODE_SHA=61736b6519adcc3142aba5a7cffe0763cd750f96b58a27ea4c95f109d9fe6515
PNPM=pnpm@10.28.0

fermer() {
  osascript -e 'if application id "local.trainit.mac" is running then tell application id "local.trainit.mac" to quit' >/dev/null 2>&1 || true
  sleep 1
  pkill -f "$APP/Contents/MacOS/" 2>/dev/null || true
}

if [ "${1:-}" = "--retour" ]; then
  [ -d "$PRECEDENTE" ] || { echo "Aucune version précédente."; exit 1; }
  fermer
  rm -rf "$ICI/.outils/remplacee.app"; mkdir -p "$ICI/.outils"
  mv "$APP" "$ICI/.outils/remplacee.app"
  mv "$PRECEDENTE" "$APP"
  open "$APP"
  echo "Version précédente remise. Les copies de la base d'avant mise à jour sont dans :"
  echo "$DONNEES/avant-evolution"
  exit 0
fi

[ "$(uname -sm)" = "Darwin arm64" ] || { echo "Train-it s'installe sur un Mac Apple Silicon."; exit 1; }
xcode-select -p >/dev/null 2>&1 || { echo "Il manque les outils d'Apple. Lance : xcode-select --install"; exit 1; }

echo "1/4 Outils"
if ! command -v rustup >/dev/null; then
  export RUSTUP_HOME="$ICI/.outils/rustup" CARGO_HOME="$ICI/.outils/cargo"
  if [ ! -x "$CARGO_HOME/bin/cargo" ]; then
    mkdir -p .outils
    curl -fsSL -o .outils/rustup-init https://static.rust-lang.org/rustup/dist/aarch64-apple-darwin/rustup-init
    chmod +x .outils/rustup-init
    .outils/rustup-init -y -q --profile minimal --default-toolchain none --no-modify-path
  fi
  export PATH="$CARGO_HOME/bin:$PATH"
fi
if [ ! -x ".outils/node-$NODE-darwin-arm64/bin/node" ]; then
  mkdir -p .outils
  curl -fsSL -o .outils/node.tar.gz "https://nodejs.org/dist/$NODE/node-$NODE-darwin-arm64.tar.gz"
  echo "$NODE_SHA  .outils/node.tar.gz" | shasum -a 256 -c - >/dev/null
  tar xzf .outils/node.tar.gz -C .outils
  rm .outils/node.tar.gz
fi
export PATH="$ICI/.outils/node-$NODE-darwin-arm64/bin:$PATH"

echo "2/4 Bibliothèques"
npx --yes "$PNPM" install --frozen-lockfile --silent

echo "3/4 Fabrication (quelques minutes la première fois)"
npx --yes "$PNPM" --filter @train-it/mac exec tauri build --bundles app
NOUVELLE="$ICI/apps/mac/src-tauri/target/release/bundle/macos/Train-it.app"
[ -d "$NOUVELLE" ] || { echo "La fabrication a échoué."; exit 1; }

echo "4/4 Installation"
mkdir -p "$HOME/Applications"
fermer
if [ -d "$APP" ]; then
  rm -rf "$PRECEDENTE"
  mv "$APP" "$PRECEDENTE"
fi
ditto "$NOUVELLE" "$APP"
open "$APP"
echo "Train-it est installé dans ~/Applications."

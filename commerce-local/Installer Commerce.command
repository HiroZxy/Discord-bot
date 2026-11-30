#!/bin/bash
# Double-clic (ou clic droit → Ouvrir) : installe Commerce dans ~/Library/Application Support/Commerce
# et active son démarrage automatique. Ne modifie rien d'autre.
cd "$(dirname "$0")" || exit 1
NODE="$(command -v node)"
for c in /usr/local/bin/node /opt/homebrew/bin/node; do [ -z "$NODE" ] && [ -x "$c" ] && NODE="$c"; done
if [ -z "$NODE" ]; then echo "Node.js introuvable. Installe Node 24 (LTS) depuis https://nodejs.org puis relance."; read -n 1 -s -r -p "Appuie sur une touche."; exit 1; fi
"$NODE" install-startup.mjs install
read -n 1 -s -r -p "Terminé. Appuie sur une touche pour fermer."

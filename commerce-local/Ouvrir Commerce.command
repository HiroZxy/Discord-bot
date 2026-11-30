#!/bin/bash
# Raccourci générique. L'installateur crée une version avec les chemins exacts de ton Mac sur le Bureau.
PORT=3000; URL="http://localhost:$PORT/"; LABEL="fr.commerce.app"; DIR="$HOME/Library/Application Support/Commerce"
health() { /usr/bin/curl -fsS -m 3 "http://127.0.0.1:$PORT/api/data" >/dev/null 2>&1; }
if health; then open "$URL"; exit 0; fi
if launchctl print "gui/$(id -u)/$LABEL" >/dev/null 2>&1; then launchctl kickstart "gui/$(id -u)/$LABEL" >/dev/null 2>&1
else echo "Service non installé : lancement de secours, garde ce Terminal ouvert."; cd "$DIR" 2>/dev/null || cd "$(dirname "$0")"; node server.mjs & fi
for i in $(seq 1 30); do if health; then open "$URL"; exit 0; fi; sleep 1; done
echo "Commerce ne répond pas. Journal : $DIR/data/server-error.log"; read -n 1 -s -r -p "Appuie sur une touche."

# Commerce : installation rapide (Mac)

1. **Installe Node.js 24** (version LTS) depuis le site officiel https://nodejs.org (fichier .pkg pour macOS), puis ouvre l'app Terminal et vérifie : `node --version` doit afficher `v24.x`.
2. **Dézippe le dossier `commerce-local`**, puis fais un clic droit sur **« Installer Commerce.command »** et choisis **Ouvrir**. macOS demande une confirmation, car le fichier vient d'Internet : accepte.
   - L'installateur copie l'app dans `~/Library/Application Support/Commerce`.
   - Il active le démarrage automatique à l'ouverture de session.
   - Il vérifie que le serveur répond, puis teste la relance automatique.
   - Il crée **« Ouvrir Commerce »** sur ton Bureau.
3. **Double-clique sur « Ouvrir Commerce »** sur le Bureau. Va ensuite dans **Réglages** : connecte Shopify, puis Meta Ads, puis clique sur **Synchroniser**.

Depuis ton téléphone, sur le même Wi-Fi : `http://[IP de ton Mac]:3000/`. Tu trouves l'IP dans Réglages Système → Wi-Fi → Détails. Les mots de passe et tokens se saisissent uniquement sur le Mac.

Ce qui dépend de ton Mac : l'autorisation de macOS pour le fichier .command, Node 24 installé, et le Mac allumé et réveillé pour que l'app soit joignable. L'installation n'a pas été faite à distance : c'est toi qui la lances.

Pour retirer le service (tes données sont conservées) :

```bash
node install-startup.mjs uninstall
```

# Commerce : suivi financier e-commerce local

Commerce est une application privée qui tourne **sur ton ordinateur**. Elle affiche :

- tes ventes Shopify ;
- tes dépenses Meta ;
- tes coûts produit et tes frais de paiement ;
- tes abonnements ;
- ton bénéfice estimé ;
- ta trésorerie.

Aucun compte en ligne, aucune donnée publiée sur Internet, aucune dépendance npm.

> Démarrage express : voir **TUTO_INSTALLATION_RAPIDE.md** (trois étapes).

## 1. Installation et lancement

Il faut **Node.js 24** (référence 24.22.0), qui contient `node:sqlite`. Vérifie avec `node --version`.

### Lancement manuel
Garde le Terminal ouvert pendant l'utilisation :

```bash
npm run dev
```

Ouvre ensuite http://localhost:3000/. Il n'y a ni build, ni framework, ni `npm install`.

### Service macOS
`node install-startup.mjs install` (ou double-clic sur « Installer Commerce.command »).

- Copie l'app dans `~/Library/Application Support/Commerce`, sans jamais écraser `data/`. Une ancienne version est d'abord sauvegardée.
- Crée le LaunchAgent `fr.commerce.app` (RunAtLoad, KeepAlive, ThrottleInterval 10).
- Vérifie que `/` et `/api/data` répondent, arrête le processus une fois et contrôle que macOS le relance.
- Crée « Ouvrir Commerce » sur le Bureau.

Autres commandes :

```bash
node install-startup.mjs status
```

```bash
node install-startup.mjs verify
```

```bash
node install-startup.mjs uninstall
```

`uninstall` conserve les données.

### Windows et Linux
`install-startup.mjs` sait préparer une tâche planifiée Windows (ouverture de session) ou un service utilisateur systemd. **Ces deux chemins n'ont pas été testés sur une vraie machine.**

### Téléphone
Sur le même Wi-Fi, ouvre `http://[IP du Mac]:3000/`. L'ordinateur doit être allumé et le serveur lancé. N'ouvre jamais le port 3000 sur Internet.

Pour un accès hors Wi-Fi, il faut un VPN privé comme Tailscale, installé sur les deux appareils. Il faut aussi ajouter ses adresses à la liste des hôtes autorisés dans `server.mjs`. Ce n'est pas configuré.

### Tests
`npm test` lance les tests sur données **fictives** : 36 tests, dont des connecteurs simulés. Ils ne vérifient pas tes vrais comptes Shopify ou Meta.

## 2. Fonctionnement

### Pages et vues
- **Cinq pages :**
  - Vue d'ensemble, avec trois onglets : Global, Shopify et Meta ;
  - Trésorerie ;
  - Dépenses ;
  - Abonnements ;
  - Réglages.
- **Détails :**
  - chaque carte KPI s'ouvre sur son détail (graphique, calcul, détail par jour, commandes) ;
  - les campagnes, ensembles et publicités Meta ont leur propre page ;
  - les budgets publicitaires ont une page dédiée.
- **Filtres :** boutique et période sont partagés par toutes les vues. Quand une seule boutique est choisie, une case permet d'inclure les frais « Global ».
- **Démo / Données réelles :** le bouton en haut à droite bascule entre les deux. La Démo utilise des boutiques fictives ; le mode réel n'affiche jamais de fausse donnée.

### Les données de ta boutique

| Élément | Valeur |
|---|---|
| Boutique | Navezia, suivie depuis le 05/11/2026 |
| Grille canotta (livraison incluse, par colis) | 1 pièce 9,53 € · 2 = 13,03 € · 3 = 16,53 € · 4 = 20,03 € · +3,50 € par pièce supplémentaire |
| Articles reconnus | « LiberaForma™ – Canotta con Reggiseno Integrato » et « LiberaForma – Canotta con Reggiseno Integrato » (1 pièce chacun) |

Tout autre article (par exemple les collants VeloCaldo) a un coût « À renseigner » et est signalé. Pour l'ajouter : Réglages → Paramètres de la boutique → Articles et pièces.

Paiement de l'agent : chaque matin, pour les commandes de la veille.

### Préréglages, modifiables dans Réglages

| Paramètre | Valeur |
|---|---|
| Carte, Apple Pay, Google Pay | 1,5 % + 0,25 € |
| PayPal | 2,9 % + 0,35 € |
| Klarna | 4,99 % + 0,35 € |
| Frais Meta | 3 % |
| USD → EUR | 0,92 |
| Simulation micro-entreprise | désactivée, taux 12 % |

Les frais exacts Shopify, quand ils sont disponibles, remplacent toujours ces estimations.

## 3. Sources et règles de calcul

### Sources
- **Shopify** est la référence pour les commandes, les encaissements et les remboursements.
- **Meta** est la référence pour le spend et la diffusion.
- Les résultats Meta par campagne sont *attribués par Meta* : ils ne sont jamais ajoutés au CA.

### Formules
- **CA net** = encaissé − remboursements, rattachés à la date de la commande.
- **Coût produit** = tarif du colis pour le nombre de pièces de la commande, selon la grille en vigueur à la date de la commande.
- **Frais de paiement** : on prend, dans cet ordre, le premier disponible :
  1. le frais réel de règlement ;
  2. le frais réel de transaction ;
  3. l'estimation taux × encaissé + part fixe.
- **Publicité** = spend Meta + arrondi(spend du jour × 3 %) + publicité saisie à la main. Les frais Meta ne s'appliquent pas à la publicité saisie.
- **Bénéfice estimé** = CA net − (publicité + coût produit + frais de paiement + abonnements au prorata + autres dépenses + charges micro simulées si activées).
- **ROAS réel** = CA net ÷ (spend Meta hors frais + publicité saisie). Les frais Meta entrent dans les seuils, pas dans le ROAS.

### Seuils ROAS
Les trois seuils sont break-even, cible 20 % et surf scaling 40 %. Pour une marge visée m :

`P × (1 + t) ÷ [P × (1 − m − u) − C − F − A_commande]`

| Terme | Signification |
|---|---|
| P | Panier de référence |
| C | Coût produit moyen, avec la grille actuelle |
| F | Frais de paiement estimés |
| A_commande | Abonnements et autres dépenses du jour ÷ volume de commandes |
| t | Frais Meta |
| u | Taux micro simulé |

Le volume est la moyenne observée, ou une base que tu fixes. Si une donnée manque, le seuil s'affiche « — » avec la raison.

### Ce qui n'est pas inclus
- Aucune provision fiscale implicite.
- La simulation micro est un scénario arithmétique, sans effet sur la trésorerie.
- Ce n'est pas un document comptable ni fiscal.

## 4. Créer les accès (jamais dans un chat)

### Shopify
1. Dans le Dev Dashboard, crée une app pour ta propre organisation, avec les permissions :
   - `read_orders` ;
   - `read_shopify_payments_accounts` ;
   - `read_shopify_payments_payouts` ;
   - `read_all_orders` en plus si tu veux plus de 60 jours d'historique.
2. Publie la version et installe l'app sur la boutique. Après un changement de permissions, ouvre l'app depuis **Applications** dans l'admin Shopify et approuve **Mettre à jour**.
3. Dans Réglages → Shopify, saisis le domaine `2aubdd-00.myshopify.com`, puis le Client ID et le Client secret, et clique sur **Tester et enregistrer**.

Le détail est dans Réglages → « Où trouver ces identifiants ? ».

### Meta
1. Crée une app Meta (cas d'usage « API Marketing »).
2. Crée un utilisateur système avec **Afficher les performances** sur le compte publicitaire, et génère un token `ads_read`.
3. Dans Réglages → Meta, saisis l'ID du compte et le token.

Pour un deuxième compte publicitaire, ajoute son ID dans le même bloc : l'ancien compte est conservé. Le compte doit être en EUR et sur le fuseau Europe/Paris.

### Telegram (optionnel, non activé)
1. Crée un bot avec @BotFather (`/newbot`), puis envoie `/start` à ton bot.
2. Dans Réglages → Alertes Telegram : colle le token, clique sur **Trouver mon chat**, puis **Vérifier et enregistrer**, puis **Envoyer une notif test**.

Le serveur vérifie les rappels chaque minute. Les envois partent après 9 h (heure de Paris), si le Mac est allumé.

Pour un service de rappels indépendant du serveur :

```bash
node install-notifications.mjs --install
```

### Claude
Voir TUTO_CLAUDE.md (`node install-claude.mjs`).

## 5. Limites connues
- **Banque :** pas de connexion bancaire. Les réceptions et prélèvements sont confirmés par toi. La règle de réception des versements est personnelle et estimative.
- **Projection :** pas de solde projeté à 14 jours, pas de recette inventée.
- **Meta :**
  - lecture du spend, des heures, du budget actuel et de l'encours selon les permissions ;
  - pas d'historique de factures ;
  - les budgets historiques sont seulement ceux observés à chaque synchronisation.
- **Import / export :**
  - pas d'import CSV, seulement des exports ;
  - pas de gestion de stock ni de facturation ;
  - pas d'attribution d'une commande Shopify à une publicité.
- **Devise :** EUR et Europe/Paris uniquement. L'USD n'est accepté que pour les abonnements, au taux manuel.
- **Synchronisation :**
  - locale, une fois par heure tant que l'app est ouverte ou le service actif ;
  - rien ne se met à jour quand l'ordinateur est éteint ;
  - l'historique Shopify est limité à 60 jours sans `read_all_orders`.
- **Sécurité réseau :** pas de mot de passe. Quiconque est sur ton Wi-Fi et connaît l'adresse peut consulter l'app. Les accès ne se saisissent que depuis le Mac.
- **Multi-onglets :** les champs de solde sont protégés contre un ancien onglet, mais il n'y a pas de fusion complète entre plusieurs onglets.
- **Dates :** leur validation est surtout syntaxique, et calendaire pour les dates ISO.
- **Rappels Telegram :** ils réduisent les doublons, sans garantie absolue (un message peut être renvoyé si le worker plante juste après l'envoi).

### Écarts assumés par rapport au cahier des charges
- Le code navigateur est découpé en modules (`core.js`, `dashboard.js`, `meta.js`, `pages.js`, `demo.js`) au lieu d'un seul `app.js`.
- Un éditeur simple des articles et pièces a été ajouté dans Réglages.
- La police Inter est le sous-ensemble latin de la version variable (poids 100–900), sous licence OFL.

## 6. Sauvegarde et restauration
- **Sauvegarder :**
  1. Arrête le service : `node install-startup.mjs uninstall`, ou quitte le Terminal.
  2. Copie **`data/commerce.sqlite` et `data/.secret-key`** dans une archive privée chiffrée. Les deux sont indispensables, et ensemble ils donnent accès à tes connexions : ne les partage jamais, ne les mets ni sur un dépôt ni dans un chat.
- **Restaurer :**
  1. Restaure d'abord dans un dossier de test, Wi-Fi coupé si besoin, pour éviter des notifications ou synchronisations en double.
  2. Remets les fichiers dans `data/` (droits 600 et 700).
  3. Relance l'app et vérifie, puis réactive les services.
- Les exports CSV ne remplacent pas une sauvegarde. Aucune sauvegarde automatique n'est livrée.

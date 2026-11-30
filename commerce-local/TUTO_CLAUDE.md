# Connecter Claude Desktop à Commerce (lecture seule)

Il y a deux choses séparées :

1. **Lancer Commerce.** Le service démarre tout seul après l'installation, sinon double-clique sur « Ouvrir Commerce ».
2. **Connecter Claude à tes chiffres**, en option. Dans le Terminal, depuis le dossier installé :

   ```bash
   cd ~/Library/Application\ Support/Commerce
   node install-claude.mjs --dry-run   # montre ce qui sera ajouté
   node install-claude.mjs             # sauvegarde ta config Claude puis ajoute l'entrée « commerce »
   ```

Redémarre ensuite Claude Desktop. Les autres connecteurs déjà configurés sont conservés, et une copie de sauvegarde est créée à côté du fichier de configuration.

## Les 9 outils (lecture seule)

| Outil | Contenu |
|---|---|
| `commerce_status` | Boutiques, connexions, état de synchronisation |
| `commerce_dashboard` | Totaux, période précédente, détail par jour, seuils ROAS |
| `commerce_orders` | Commandes, sans aucune donnée client |
| `commerce_supplier_breakdown` | Vérification fournisseur |
| `commerce_subscriptions` | Abonnements et alertes du jour |
| `commerce_movements` | Trésorerie : solde pointé, versements, paiements confirmés, Meta |
| `commerce_settings` | Réglages non secrets |
| `commerce_meta_report` | Campagnes, ensembles et publicités, avec l'attribution Meta |
| `commerce_meta_daily` | Série quotidienne Meta |

Ce que le connecteur garantit :

- Il ne lit que le serveur Commerce local (127.0.0.1), par des adresses fixes. Il n'accepte ni URL, ni SQL, ni chemin, et n'a aucune écriture.
- Aucun token Shopify, Meta ou Telegram, aucune clé de chiffrement et aucun client n'est exposé.
- Il renvoie les **données réelles**, même si l'interface est en Démo, et il le signale.
- Il utilise le même moteur de calcul que le tableau de bord.

Quand tu autorises un outil dans Claude, les chiffres demandés sont partagés avec ce service. Aucune clé Anthropic n'est demandée.

# Trésorerie : mode d'emploi

## Les trois montants du haut

| Montant | Ce que c'est |
|---|---|
| **Disponible sur [ton compte]** | Le dernier solde que tu as pointé, plus les mouvements confirmés depuis. Tant que tu n'as rien pointé, il reste « inconnu », ce qui n'est jamais 0. |
| **Versements attendus** | Les versements Shopify pas encore confirmés comme reçus. Tu peux les lire si l'app Shopify a les permissions `read_shopify_payments_accounts` et `read_shopify_payments_payouts`, et que tu as approuvé la mise à jour dans l'admin Shopify. |
| **Reçu aujourd'hui** | Information seulement. Ce montant n'est jamais ajouté une deuxième fois au solde. |

Il n'y a aucune projection de solde à 14 jours et aucune recette inventée.

## Le pointage
« Mettre mon solde à jour » enregistre le montant et l'heure du pointage. Mets-le à jour au moins tous les 3 jours, sinon un rappel s'affiche.

## Les confirmations

| Type | Effet sur le solde | Effet sur le bénéfice |
|---|---|---|
| Versement Shopify reçu | + montant | Aucun : le CA est déjà compté |
| Paiement de l'agent fournisseur | − montant | Aucun : le coût produit est déjà déduit |
| Abonnement payé | − montant | Aucun : déjà réparti au jour |
| Prélèvement Meta | − montant | Aucun : déjà compté dans la publicité |
| Autre dépense business | − montant | Crée aussi une dépense de résultat, une seule fois |
| Dépense personnelle | − montant | Aucun |
| Autre versement | + montant | Aucun effet sur le CA |

- La case « déjà compris dans mon solde » enregistre l'historique sans toucher au solde.
- Un double clic ou une nouvelle tentative ne compte jamais deux fois : chaque confirmation a un identifiant unique.
- « Pas reçu » garde le versement à vérifier, sans toucher au solde.

## Le calendrier des réceptions
La règle de réception est la tienne, réglée dans « Détail du calcul · calendrier » :

- manuel ;
- même jour ;
- décalage fixe en jours ouvrés ;
- deux créneaux : le premier versement du jour arrive le jour même, le second le jour ouvré suivant. Le week-end passe au lundi.

Les jours fériés se corrigent à la main, ou s'ajoutent dans la liste des jours fermés. Le statut Shopify « PAID » signifie « envoyé », pas « reçu ». Corriger une date ne crédite jamais le compte.

## Agent fournisseur (mode « chaque matin »)
Chaque matin, la ligne de la veille affiche le coût connu des commandes : nombre de commandes × tarif colis de la grille datée. Si un coût est inconnu, la confirmation est bloquée. Si tu paies un montant différent, l'écart est affiché.

## Meta
Pour Meta, la page affiche :

- le spend du jour (hors frais) et les frais calculés ;
- le budget actif relevé à la dernière synchronisation ;
- l'encours lu par l'API, avec sa date.

Le seuil et le jour de facturation, tu les déclares toi-même. Une baisse de l'encours n'est jamais prise pour un prélèvement.

// Données recueillies au quiz de démarrage (personnelles, mode réel uniquement).
// Tarifs = coût du colis livraison incluse pour N pièces dans la commande (pas un prix unitaire).
export const LIVE_SHOPS = [
  { id: 'shop-1', name: 'Navezia', domain: '2aubdd-00.myshopify.com', launchDate: '2026-11-05' }
];
export const SHOP_GRIDS = {
  'shop-1': [
    { effective: '2026-11-05', prices: [9.53, 13.03, 16.53, 20.03], extra: 3.5, label: '6,03 € par colis + 3,50 € par pièce' }
  ]
};
// Titre Shopify exact → pièces physiques par unité vendue. Un titre absent = unités inconnues (coût « À renseigner »).
export const SHOP_UNITS = {
  'shop-1': {
    'LiberaForma™ – Canotta con Reggiseno Integrato': 1,
    'LiberaForma – Canotta con Reggiseno Integrato': 1
  }
};
// Paiement de l'agent fournisseur : chaque matin, commandes de la veille.
export const AGENT_PAYMENT_MODE = 'daily';

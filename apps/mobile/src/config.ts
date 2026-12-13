/**
 * Adresse de l'API vue par le téléphone.
 *
 * Par défaut, celle de l'émulateur Android : 10.0.2.2 y désigne l'ordinateur hôte, là où
 * tourne l'API (`localhost` désignerait l'émulateur lui-même). Sur un vrai téléphone,
 * définir EXPO_PUBLIC_API_URL avec l'adresse de l'ordinateur sur le Wi-Fi
 * (voir docs/technique/mobile.md).
 */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000';

/**
 * Mode démo : avec EXPO_PUBLIC_API_URL=mock, l'app n'appelle aucun serveur et affiche des
 * tournois fictifs (src/api/mock.ts). Pour développer les écrans, ou pour une démo hors réseau.
 */
export const USE_MOCK_API = API_URL === 'mock';

/**
 * Intervalle de rafraîchissement d'un tournoi en cours. En attendant le temps réel (#21), l'app
 * redemande le planning et l'arbre à intervalle régulier tant que l'écran est ouvert.
 */
export const LIVE_REFRESH_MS = 15_000;

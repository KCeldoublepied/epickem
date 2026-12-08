/**
 * Adresse de l'API vue par le téléphone.
 *
 * Par défaut, celle de l'émulateur Android : 10.0.2.2 y désigne l'ordinateur hôte, là où
 * tourne l'API (`localhost` désignerait l'émulateur lui-même). Sur un vrai téléphone,
 * définir EXPO_PUBLIC_API_URL avec l'adresse de l'ordinateur sur le Wi-Fi
 * (voir docs/technique/mobile.md).
 */
export const API_URL = process.env.EXPO_PUBLIC_API_URL ?? 'http://10.0.2.2:4000';

'use client';

import { useEffect, useRef, useState } from 'react';
import { io, type Socket } from 'socket.io-client';
import { LIVE_EVENTS } from '@epickem/shared';

import { API_URL } from './api-client';

/** `bracket`, `leaderboard` : signal du serveur ; `resync` : reconnexion après une coupure. */
export type LiveSignal = 'bracket' | 'leaderboard' | 'resync';

export type LiveStatus = 'connecting' | 'live' | 'offline';

/**
 * Chaque client recharge après un délai tiré au hasard dans cette fenêtre : sinon, à chaque
 * résultat, tous les spectateurs interrogeraient l'API à la même milliseconde.
 */
const SPREAD_MS = 2000;

/**
 * Socket.io à l'adresse de l'API. En ligne, l'API passe par le relais /api du site, qui ne
 * transmet pas les WebSocket : Socket.io se replie alors sur le long-polling, sans réglage.
 */
function connect(): Socket {
  return /^https?:\/\//.test(API_URL) ? io(API_URL) : io({ path: `${API_URL}/socket.io` });
}

/**
 * Abonnement temps réel (#21, ADR-0005). `watch` est réémis à chaque connexion, car le serveur
 * oublie les salles d'un client déconnecté. Après une coupure, `onSignal('resync')` : des
 * signaux ont pu être manqués, il faut tout recharger.
 */
export function useLive(
  watch: string,
  payload: string | undefined,
  onSignal: (signal: LiveSignal) => void,
): LiveStatus {
  const [status, setStatus] = useState<LiveStatus>('connecting');
  const handler = useRef(onSignal);
  useEffect(() => {
    handler.current = onSignal;
  });

  useEffect(() => {
    const socket = connect();
    let connectedBefore = false;
    // Un rechargement en attente couvre aussi les signaux identiques reçus entre-temps.
    const pending = new Map<LiveSignal, ReturnType<typeof setTimeout>>();
    const signal = (kind: LiveSignal) => {
      if (pending.has(kind)) return;
      const timer = setTimeout(() => {
        pending.delete(kind);
        handler.current(kind);
      }, Math.random() * SPREAD_MS);
      pending.set(kind, timer);
    };
    socket.on('connect', () => {
      const args = payload === undefined ? [] : [payload];
      socket
        .timeout(10_000)
        .emitWithAck(watch, ...args)
        .then((ack: unknown) => {
          const refused = typeof ack === 'object' && ack !== null && 'error' in ack;
          setStatus(refused ? 'offline' : 'live');
          if (connectedBefore && !refused) signal('resync');
          connectedBefore = true;
        })
        .catch(() => setStatus('offline'));
    });
    socket.on('disconnect', () => setStatus('offline'));
    socket.on('connect_error', () => setStatus('offline'));
    socket.on(LIVE_EVENTS.bracketUpdated, () => signal('bracket'));
    socket.on(LIVE_EVENTS.leaderboardUpdated, () => signal('leaderboard'));
    return () => {
      pending.forEach(clearTimeout);
      socket.disconnect();
    };
  }, [watch, payload]);

  return status;
}

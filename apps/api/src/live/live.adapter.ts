import type { INestApplicationContext } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import type { Server, ServerOptions } from 'socket.io';

/**
 * Socket.io sur le serveur HTTP de l'API. Le CORS d'Express ne s'applique pas aux requêtes
 * de Socket.io (repli en long-polling) : on autorise ici la même origine que pour les routes REST.
 */
export class LiveAdapter extends IoAdapter {
  constructor(
    app: INestApplicationContext,
    private readonly origin: string,
  ) {
    super(app);
  }

  override createIOServer(port: number, options?: ServerOptions): Server {
    return super.createIOServer(port, {
      // Options de la gateway, éventuellement absentes : Socket.io complète par ses défauts.
      ...(options as ServerOptions),
      cors: { origin: this.origin },
      // Le client vient du paquet socket.io-client : inutile de le servir.
      serveClient: false,
    }) as Server;
  }
}

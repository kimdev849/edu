import express, { type NextFunction, type Request, type Response } from 'express';
import { createApp } from './app';
import { getDb, initializeDb } from './db/store';

// Entrée utilisée par Vercel (framework « express ») : l'application est
// exportée au lieu d'être démarrée avec app.listen(). Les requêtes sont mises
// en attente tant que la base (PostgreSQL) n'est pas initialisée, car les
// handlers lisent un état chargé en mémoire au démarrage de l'instance.
const inner = createApp();
const app = express();
const ready = initializeDb().then(() => {
  getDb();
});

app.use((req: Request, res: Response, next: NextFunction) => {
  ready.then(() => inner(req, res, next)).catch(next);
});

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  console.error('[EDUFLOW] Initialisation impossible :', error);
  res.status(503).json({ message: 'Base de données indisponible.' });
});

export default app;

import { listen } from './backend/shared/http.js';
import { reservationsService } from './backend/reservations/app.js';
import { syncDatabaseOnStartup } from './db.js';
import { postgresTokenSecret } from './backend/shared/postgres-secret.js';

process.umask(0o077);
await syncDatabaseOnStartup();
const secret = process.env.JWT_SECRET || (process.env.DATABASE_URL ? await postgresTokenSecret(process.env.DATABASE_URL) : undefined);
const server = reservationsService({ path: process.env.RESERVATIONS_DB || 'data/reservas.sqlite', secret });
listen(server, Number(process.env.PORT || 3002));
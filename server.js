import { listen } from './backend/shared/http.js';
import { postgresReservationsService } from './backend/reservations/postgres-app.js';
import { syncDatabaseOnStartup } from './db.js';
import { postgresTokenSecret } from './backend/shared/postgres-secret.js';

process.umask(0o077);
if (!process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL para conectar con PostgreSQL.');
await syncDatabaseOnStartup();
const secret = process.env.JWT_SECRET || await postgresTokenSecret(process.env.DATABASE_URL);
const server = await postgresReservationsService({ connectionString: process.env.DATABASE_URL, secret });
listen(server, Number(process.env.PORT || 3002));
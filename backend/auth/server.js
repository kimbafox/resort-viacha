import { listen } from '../shared/http.js';
import { postgresAuthService } from './postgres-app.js';
import { postgresTokenSecret } from '../shared/postgres-secret.js';

process.umask(0o077);
if (!process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL para conectar con PostgreSQL.');
const secret = process.env.JWT_SECRET || await postgresTokenSecret(process.env.DATABASE_URL);
const server = await postgresAuthService({ connectionString: process.env.DATABASE_URL, secret });
listen(server, Number(process.env.PORT || 3001));
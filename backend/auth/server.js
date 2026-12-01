import { listen } from '../shared/http.js';
import { authService, postgresAuthService } from './app.js';
import { bootstrapAdmin } from './application/bootstrap.js';
import { postgresTokenSecret } from '../shared/postgres-secret.js';

process.umask(0o077);
let server;
if (process.env.DATABASE_URL) {
  const secret = process.env.JWT_SECRET || await postgresTokenSecret(process.env.DATABASE_URL);
  server = await postgresAuthService({ connectionString: process.env.DATABASE_URL, secret });
} else {
  if (process.env.NODE_ENV === 'production') throw new Error('Configura DATABASE_URL para conectar con PostgreSQL.');
  const path = process.env.AUTH_DB || 'data/auth.sqlite';
  const bootstrap = await bootstrapAdmin({ path, email: process.env.ADMIN_BOOTSTRAP_EMAIL, password: process.env.ADMIN_BOOTSTRAP_PASSWORD });
  if (bootstrap === 'created') console.log('Cuenta administradora inicial creada. Retira las variables de inicialización.');
  if (bootstrap === 'existing') console.log('La cuenta administradora inicial ya existe; no se modificó.');
  server = authService({ path, secret: process.env.JWT_SECRET });
}
listen(server, Number(process.env.PORT || 3001));
import { api } from '../shared/http.js';
import { tokens } from '../shared/token.js';
import * as passwords from './infrastructure/passwords.js';
import { postgresAuth } from './infrastructure/postgres.js';
import { accounts } from './application/accounts.js';
import { accountsController } from './presentation/controller.js';
import { spec } from './presentation/spec.js';

export async function postgresAuthService({ connectionString, secret, adminIds = process.env.ADMIN_USER_IDS, staffIds = process.env.STAFF_USER_IDS, bootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL, bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD }) {
  const jwt = tokens(secret);
  const { pool, users, directory } = await postgresAuth(connectionString, passwords, { adminIds, staffIds, bootstrapEmail, bootstrapPassword });
  return api({ db: pool, route: accountsController(accounts(users, passwords), directory, jwt), spec, prefix: '/api/auth' });
}

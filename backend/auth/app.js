import { openDatabase, recordMigration } from '../shared/database.js';
import { api } from '../shared/http.js';
import { accountsController } from './presentation/controller.js';
import { tokens } from '../shared/token.js';
import * as passwords from './infrastructure/passwords.js';
import { accounts } from './application/accounts.js';
import { userRepository } from './infrastructure/repository.js';
import { authSchema } from './infrastructure/schema.js';
import { spec } from './presentation/spec.js';
import { staffDirectory } from './application/staff.js';
import { postgresAuth } from './infrastructure/postgres.js';

export function authService({ path, secret, adminIds = process.env.ADMIN_USER_IDS, staffIds = process.env.STAFF_USER_IDS }) {
  const jwt = tokens(secret);
  const db = openDatabase(path, authSchema);
  const service = accounts(userRepository(db), passwords);
  const parse = value => new Set((value || '').split(',').map(id => Number(id.trim())).filter(id => Number.isSafeInteger(id) && id > 0));
  const admins = parse(adminIds);
  const staff = parse(staffIds);
  const directory = staffDirectory(db, passwords, admins, staff);
  recordMigration(db,'auth-003','Cuentas, roles y auditoría');

  return api({ db, route:accountsController(service,directory,jwt), spec, prefix: '/api/auth' });
}

export async function postgresAuthService({ connectionString, secret, adminIds = process.env.ADMIN_USER_IDS, staffIds = process.env.STAFF_USER_IDS, bootstrapEmail = process.env.ADMIN_BOOTSTRAP_EMAIL, bootstrapPassword = process.env.ADMIN_BOOTSTRAP_PASSWORD }) {
  const jwt = tokens(secret);
  const { pool, users, directory } = await postgresAuth(connectionString, passwords, { adminIds, staffIds, bootstrapEmail, bootstrapPassword });
  return api({ db: pool, route: accountsController(accounts(users, passwords), directory, jwt), spec, prefix: '/api/auth' });
}


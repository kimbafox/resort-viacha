import { credentials } from '../domain/validation.js';
import { authSchema } from '../infrastructure/schema.js';
import * as passwords from '../infrastructure/passwords.js';
import { openDatabase, transaction } from '../../shared/database.js';
import { staffDirectory } from './staff.js';

export async function bootstrapAdmin({ path, email, password }) {
  if (!email && !password) return 'disabled';
  if (!email || !password) throw new Error('Configura ADMIN_BOOTSTRAP_EMAIL y ADMIN_BOOTSTRAP_PASSWORD juntos.');
  const input = credentials({ email, password }, true);
  const db = openDatabase(path, authSchema);
  try {
    staffDirectory(db, passwords, new Set(), new Set());
    const find = db.prepare(`SELECT u.id, s.role, s.active FROM users u
      LEFT JOIN staff_members s ON s.user_id = u.id WHERE u.email = ?`);
    const check = () => {
      const existing = find.get(input.email);
      if (!existing) return false;
      if (existing.role !== 'admin' || existing.active !== 1) {
        throw new Error('El correo de administrador inicial ya pertenece a una cuenta que no es administradora activa.');
      }
      return true;
    };
    if (check()) return 'existing';
    const hash = await passwords.hashPassword(input.password);
    return transaction(db, () => {
      if (check()) return 'existing';
      const user = db.prepare('INSERT INTO users(email, password_hash) VALUES (?, ?) RETURNING id').get(input.email, hash);
      db.prepare("INSERT INTO staff_members(user_id, role) VALUES (?, 'admin')").run(user.id);
      return 'created';
    });
  } finally {
    db.close();
  }
}

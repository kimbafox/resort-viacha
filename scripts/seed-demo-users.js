import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { hashPassword } from '../backend/auth/infrastructure/passwords.js';

export async function seedDemoUsers(pool) {
  const users = await Promise.all(Array.from({ length: 5 }, async (_, index) => {
    const number = String(index + 1).padStart(2, '0');
    return {
      email: `demo-huesped-${number}@example.invalid`,
      name: `Huésped de prueba ${number}`,
      passwordHash: await hashPassword(randomBytes(32).toString('base64url')),
    };
  }));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    const created = [];
    for (const user of users) {
      const result = await client.query(
        `INSERT INTO public.users(email,password_hash,name,role,active)
         VALUES($1,$2,$3,'guest',false) ON CONFLICT DO NOTHING RETURNING email`,
        [user.email, user.passwordHash, user.name],
      );
      if (result.rowCount) created.push(result.rows[0].email);
    }
    await client.query('COMMIT');
    return { created, existing: users.length - created.length };
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    client.release();
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  if (!process.env.DATABASE_URL) throw new Error('Configura DATABASE_URL para conectar con PostgreSQL.');
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL });
  try {
    const result = await seedDemoUsers(pool);
    console.log(`Usuarios de prueba creados: ${result.created.length}.`);
    for (const email of result.created) console.log(email);
    if (result.existing) console.log(`No se modificaron ${result.existing} cuentas existentes; revisa su estado si son datos de prueba.`);
  } finally {
    await pool.end();
  }
}

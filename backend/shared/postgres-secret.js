import { randomBytes } from 'node:crypto';
import pg from 'pg';

export async function postgresTokenSecret(connectionString) {
  if (!connectionString) throw new Error('Configura DATABASE_URL para conectar con PostgreSQL.');
  const client = new pg.Client({ connectionString });
  await client.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('resort-viacha-token-secret'))");
    await client.query('CREATE SCHEMA IF NOT EXISTS resort_private');
    await client.query(`CREATE TABLE IF NOT EXISTS resort_private.app_secrets (
      name TEXT PRIMARY KEY,
      value TEXT NOT NULL
    )`);
    const secret = randomBytes(48).toString('base64url');
    await client.query("INSERT INTO resort_private.app_secrets(name,value) VALUES('jwt',$1) ON CONFLICT(name) DO NOTHING", [secret]);
    const result = await client.query("SELECT value FROM resort_private.app_secrets WHERE name='jwt'");
    await client.query('COMMIT');
    return result.rows[0].value;
  } catch (error) {
    await client.query('ROLLBACK');
    throw error;
  } finally {
    await client.end();
  }
}

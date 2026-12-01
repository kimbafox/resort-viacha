import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { connectDatabase, syncSchema } from '../db.js';
import { startFrontend } from '../frontend/server.js';

const serverUrl = process.env.PG_TEST_DATABASE_URL;

test('sincroniza PostgreSQL sin perder datos y rechaza incompatibilidades', { skip: !serverUrl }, async t => {
  const name = 'resort_test_' + randomBytes(8).toString('hex');
  const admin = new pg.Client({ connectionString: serverUrl });
  await admin.connect();
  await admin.query(`CREATE DATABASE "${name}"`);
  const url = new URL(serverUrl);
  url.pathname = '/' + name;
  let client;
  t.after(async () => {
    if (client) await client.end();
    await admin.query(`DROP DATABASE "${name}"`);
    await admin.end();
  });

  await t.test('npm start sirve registro y login persistentes mediante PostgreSQL', async t => {
    const name = 'resort_auth_test_' + randomBytes(8).toString('hex');
    const admin = new pg.Client({ connectionString: serverUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE "${name}"`);
    const url = new URL(serverUrl);
    url.pathname = '/' + name;
    const directory = mkdtempSync(join(tmpdir(), 'resort-postgres-'));
    writeFileSync(join(directory, 'index.html'), '<html>Resort</html>');
    const keys = ['DATABASE_URL', 'JWT_SECRET', 'AUTH_URL', 'RESERVATIONS_URL', 'RESERVATIONS_DB', 'ADMIN_BOOTSTRAP_EMAIL', 'ADMIN_BOOTSTRAP_PASSWORD', 'ADMIN_USER_IDS', 'STAFF_USER_IDS'];
    const previous = Object.fromEntries(keys.map(key => [key, process.env[key]]));
    for (const key of keys) delete process.env[key];
    process.env.DATABASE_URL = url.toString();
    process.env.RESERVATIONS_DB = join(directory, 'reservas.sqlite');
    const running = new Set();
    const stop = async instance => {
      running.delete(instance);
      await Promise.all(instance.services.filter(server => server.listening).map(server => new Promise((resolve, reject) => server.close(error => error ? reject(error) : resolve()))));
    };
    t.after(async () => {
      for (const instance of running) await stop(instance);
      for (const key of keys) {
        if (previous[key] === undefined) delete process.env[key];
        else process.env[key] = previous[key];
      }
      await admin.query(`DROP DATABASE "${name}" WITH (FORCE)`);
      await admin.end();
      rmSync(directory, { recursive: true, force: true });
    });
    const start = async () => {
      const instance = await startFrontend({ staticDir: directory });
      running.add(instance);
      await new Promise(resolve => instance.server.listen(0, '127.0.0.1', resolve));
      return instance;
    };
    const call = async (instance, path, options = {}) => {
      const response = await fetch(`http://127.0.0.1:${instance.server.address().port}${path}`, options);
      return { status: response.status, body: await response.json() };
    };
    const credentials = { email: 'Ana@ejemplo.com', password: 'testing123' };
    const post = data => ({ method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(data) });
    const first = await start();
    const registrations = await Promise.all(Array.from({ length: 3 }, () => call(first, '/api/auth/register', post(credentials))));
    assert.deepEqual(registrations.map(result => result.status).sort(), [201, 409, 409]);
    const registered = registrations.find(result => result.status === 201).body;
    assert.equal(registered.user.email, 'ana@ejemplo.com');
    assert.equal(registered.user.passwordHash, undefined);
    const profile = await call(first, '/api/auth/profile', {
      method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${registered.token}` },
      body: JSON.stringify({ name: 'Ana' }),
    });
    assert.equal(profile.body.user.name, 'Ana');
    const database = new pg.Client({ connectionString: url.toString() });
    await database.connect();
    const stored = await database.query('SELECT email,name,password_hash FROM users');
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].email, 'ana@ejemplo.com');
    assert.equal(stored.rows[0].name, 'Ana');
    assert.notEqual(stored.rows[0].password_hash, credentials.password);
    await database.end();
    await stop(first);
    process.env.ADMIN_USER_IDS = String(registered.user.id);
    const second = await start();
    const oldSession = await call(second, '/api/booking/reservations', { headers: { authorization: `Bearer ${registered.token}` } });
    assert.equal(oldSession.status, 200);
    assert.equal((await call(second, '/api/auth/login', post({ ...credentials, password: 'incorrecta' }))).status, 401);
    const login = await call(second, '/api/auth/login', post(credentials));
    assert.equal(login.status, 200);
    assert.equal(login.body.user.name, 'Ana');
    assert.equal(login.body.user.role, 'admin');
    const employee = await call(second, '/api/auth/staff', {
      ...post({ email: 'staff@ejemplo.com', password: 'testing123', name: 'Empleado', department: 'Recepción', role: 'staff' }),
      headers: { 'content-type': 'application/json', authorization: `Bearer ${login.body.token}` },
    });
    assert.equal(employee.status, 201);
    const updated = await call(second, `/api/auth/staff/${employee.body.employee.id}`, {
      method: 'PUT', headers: { 'content-type': 'application/json', authorization: `Bearer ${login.body.token}` },
      body: JSON.stringify({ name: 'Empleado', department: 'Recepción', role: 'staff', active: false }),
    });
    assert.equal(updated.status, 200);
    assert.equal((await call(second, '/api/auth/login', post({ email: 'staff@ejemplo.com', password: 'testing123' }))).status, 403);
  });

  client = await connectDatabase(url.toString());
  const tables = await client.query("SELECT tablename FROM pg_tables WHERE schemaname = 'public' ORDER BY tablename");
  assert.deepEqual(tables.rows.map(row => row.tablename), ['catalog', 'operations', 'payments', 'reservations', 'users']);
  const user = await client.query(
    "INSERT INTO users(email, password_hash) VALUES ('Ana@ejemplo.com', 'hash') RETURNING id",
  );
  assert.equal(user.rows[0].id, '1');
  await assert.rejects(
    client.query("INSERT INTO users(email, password_hash) VALUES (' ana@EJEMPLO.com ', 'hash')"),
    error => error.code === '23505',
  );
  await assert.rejects(
    client.query("INSERT INTO payments(reservation_id, user_id, amount_cents, method, status) VALUES (999, 1, 100, 'qr', 'pendiente')"),
    error => error.code === '23503',
  );

  const simultaneous = await Promise.all([connectDatabase(url.toString()), connectDatabase(url.toString())]);
  await Promise.all(simultaneous.map(connection => connection.end()));
  await client.query('ALTER TABLE catalog ALTER COLUMN id DROP IDENTITY');
  await client.query('CREATE SEQUENCE catalog_test_seq OWNED BY catalog.id');
  await client.query("ALTER TABLE catalog ALTER COLUMN id SET DEFAULT nextval('catalog_test_seq')");
  await client.query('ALTER TABLE users DROP COLUMN department');
  await client.query('ALTER TABLE users ALTER COLUMN name TYPE VARCHAR(120)');
  await syncSchema(client);
  const catalog = await client.query("INSERT INTO catalog(kind, code, name) VALUES ('room', 'standard', 'Estándar') RETURNING id");
  assert.equal(catalog.rows[0].id, '1');
  const saved = await client.query('SELECT email, department FROM users WHERE id = $1', [user.rows[0].id]);
  assert.deepEqual(saved.rows, [{ email: 'Ana@ejemplo.com', department: '' }]);
  assert.equal((await client.query("SELECT data_type FROM information_schema.columns WHERE table_name = 'users' AND column_name = 'name'")).rows[0].data_type, 'text');

  await client.query('DROP INDEX resort_users_email_unique');
  const duplicate = await client.query("INSERT INTO users(email, password_hash) VALUES ('ANA@EJEMPLO.COM', 'hash') RETURNING id");
  await assert.rejects(syncSchema(client), error => error.code === '23505');
  assert.equal((await client.query('SELECT count(*)::int AS count FROM users')).rows[0].count, 2);
  await client.query('DELETE FROM users WHERE id = $1', [duplicate.rows[0].id]);
  await syncSchema(client);

  await client.query('ALTER TABLE users DROP COLUMN department');
  await client.query('ALTER TABLE operations ALTER COLUMN kind TYPE INTEGER USING 1');
  await assert.rejects(syncSchema(client), /Tipo incompatible en operations\.kind/);
  const rolledBack = await client.query("SELECT 1 FROM information_schema.columns WHERE table_schema = 'public' AND table_name = 'users' AND column_name = 'department'");
  assert.equal(rolledBack.rowCount, 0);
  assert.equal((await client.query('SELECT email FROM users')).rows[0].email, 'Ana@ejemplo.com');
});

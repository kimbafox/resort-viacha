import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { test } from 'node:test';
import { existsSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import pg from 'pg';
import { connectDatabase, syncSchema } from '../db.js';
import { startFrontend } from '../frontend/server.js';
import { postgresTokenSecret } from '../backend/shared/postgres-secret.js';
import { today, dateText } from '../backend/reservations/domain/rooms.js';
import { seedDemoUsers } from '../scripts/seed-demo-users.js';
import { seedDemoData } from '../scripts/seed-demo-data.js';
import { seedDemoPanel } from '../scripts/seed-demo-panel.js';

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
    await assert.rejects(startFrontend({ staticDir: directory }), /DATABASE_URL/);
    process.env.DATABASE_URL = url.toString();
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
    const secrets = await Promise.all(Array.from({ length: 3 }, () => postgresTokenSecret(url.toString())));
    assert.ok(secrets[0].length >= 32);
    assert.ok(secrets.every(secret => secret === secrets[0]));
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
    const bearer = token => ({ authorization: `Bearer ${token}` });
    const bookingInput = { room: 'estandar', checkIn: today(), checkOut: dateText(Date.parse(today() + 'T00:00:00Z') + 86400000), guests: 2, paymentMethod: 'qr' };
    const peer = await start();
    const book = (key, server = first) => call(server, '/api/booking/reservations', {
      ...post(bookingInput), headers: { ...post(bookingInput).headers, ...bearer(registered.token), 'idempotency-key': key },
    });
    const bookings = await Promise.all(Array.from({ length: 4 }, (_, index) => book('booking-000' + index, index % 2 ? peer : first)));
    assert.deepEqual(bookings.map(result => result.status).sort(), [201, 201, 201, 409]);
    const firstBookingIndex = bookings.findIndex(result => result.status === 201);
    const booked = bookings[firstBookingIndex].body.reservation;
    assert.equal(booked.bookingState, 'pendiente_pago');
    assert.equal((await book('booking-000' + firstBookingIndex)).status, 200);
    const experienceInput = { service: 'piscina', day: bookingInput.checkOut, slot: '10:00', guests: 6, method: 'qr' };
    const experience = (key, server) => call(server, '/api/booking/experience-bookings', {
      ...post(experienceInput), headers: { ...post(experienceInput).headers, ...bearer(registered.token), 'idempotency-key': key },
    });
    const experiences = await Promise.all(Array.from({ length: 3 }, (_, index) => experience('experience-000' + index, index % 2 ? peer : first)));
    assert.deepEqual(experiences.map(result => result.status).sort(), [201, 201, 409]);
    const experienceId = experiences.find(result => result.status === 201).body.reservation.id;
    assert.equal((await call(first, `/api/booking/experience-bookings/${experienceId}`, { method: 'DELETE', headers: bearer(registered.token) })).status, 200);
    const database = new pg.Client({ connectionString: url.toString() });
    await database.connect();
    const stored = await database.query('SELECT email,name,password_hash FROM users');
    assert.equal(stored.rowCount, 1);
    assert.equal(stored.rows[0].email, 'ana@ejemplo.com');
    assert.equal(stored.rows[0].name, 'Ana');
    assert.notEqual(stored.rows[0].password_hash, credentials.password);
    assert.equal((await database.query('SELECT count(*)::int AS count FROM resort_booking.reservations')).rows[0].count, 3);
    assert.equal((await database.query('SELECT count(*)::int AS count FROM resort_booking.payments')).rows[0].count, 5);
    assert.equal((await database.query("SELECT status FROM resort_booking.payments WHERE kind='experiencia' AND booking_id=$1", [experienceId])).rows[0].status, 'anulada');
    await database.end();
    await stop(peer);
    await stop(first);
    process.env.ADMIN_USER_IDS = String(registered.user.id);
    const second = await start();
    const oldSession = await call(second, '/api/booking/reservations', { headers: { authorization: `Bearer ${registered.token}` } });
    assert.equal(oldSession.status, 200);
    assert.equal(oldSession.body.reservations.length, 3);
    const savedExperiences = await call(second, '/api/booking/experience-bookings', { headers: bearer(registered.token) });
    assert.equal(savedExperiences.body.reservations.length, 2);
    assert.equal(existsSync(join(directory, 'reservas.sqlite')), false);
    assert.equal((await call(second, '/api/auth/login', post({ ...credentials, password: 'incorrecta' }))).status, 401);
    const login = await call(second, '/api/auth/login', post(credentials));
    assert.equal(login.status, 200);
    assert.equal(login.body.user.name, 'Ana');
    assert.equal(login.body.user.role, 'admin');
    const send = (path, data, token = login.body.token, method = 'POST') => call(second, '/api/booking' + path, {
      method, headers: { 'content-type': 'application/json', ...bearer(token) }, ...(data === undefined ? {} : { body: JSON.stringify(data) }),
    });
    const payments = await call(second, '/api/booking/payments', { headers: bearer(registered.token) });
    const payment = payments.body.payments.find(p => p.booking_id === booked.id && p.kind === 'habitacion');
    const activeExperience = savedExperiences.body.reservations.find(item => item.status === 'confirmada');
    const experiencePayment = payments.body.payments.find(p => p.booking_id === activeExperience.id && p.kind === 'experiencia');
    assert.equal((await send(`/operations/payments/${experiencePayment.id}`, { action: 'cobrar', reference: 'TEST-EXPERIENCE' })).status, 200);
    assert.equal((await call(second, `/api/booking/experience-bookings/${activeExperience.id}`, { method: 'DELETE', headers: bearer(registered.token) })).status, 200);
    assert.equal((await send(`/operations/payments/${experiencePayment.id}`, { action: 'reembolsar', reference: 'TEST-REFUND' })).status, 200);
    const events = await call(second, `/api/booking/operations/payments/${experiencePayment.id}`, { headers: bearer(login.body.token) });
    assert.deepEqual(events.body.events.map(event => event.status), ['pendiente', 'cobrada', 'reembolso_pendiente', 'reembolsada']);
    const history = await call(second, `/api/booking/operations/history?from=${bookingInput.checkIn}&to=${bookingInput.checkOut}`, { headers: bearer(login.body.token) });
    assert.equal(history.status, 200);
    assert.equal(history.body.summary.refunded, activeExperience.total);
    const proof = await send('/pms/proofs', { paymentId: payment.id, reference: 'TEST-POSTGRES-QR' }, registered.token);
    assert.equal(proof.status, 201);
    assert.equal((await send(`/pms/proofs/${proof.body.data.id}/review`, { approve: true })).status, 200);
    const dashboard = await call(second, '/api/booking/pms/dashboard', { headers: bearer(login.body.token) });
    assert.equal(dashboard.status, 200);
    assert.equal((await call(second, '/api/booking/pms/stays/2147483648', { headers: bearer(login.body.token) })).status, 404);
    assert.equal((await send('/pms/proofs', { paymentId: 2147483648, reference: 'TOO-LARGE' }, registered.token)).status, 400);
    const room = dashboard.body.data.rooms.find(item => item.category === 'estandar');
    const arrival = await send('/pms/check-in', { reservationId: booked.id, roomId: room.id });
    assert.equal(arrival.status, 201);
    const stay = arrival.body.data.stay.id;
    const product = dashboard.body.data.catalog.find(item => item.name === 'Desayuno');
    assert.equal((await send(`/pms/stays/${stay}/charges`, { productId: product.id, quantity: 2 })).status, 200);
    const folio = await call(second, `/api/booking/pms/stays/${stay}`, { headers: bearer(registered.token) });
    assert.equal(folio.body.data.balance, product.price_cents * 2);
    assert.equal((await send(`/pms/stays/${stay}/payments`, { amountCents: folio.body.data.balance, method: 'efectivo', reference: 'TEST-POSTGRES-CASH' })).status, 200);
    const checkout = await send(`/pms/stays/${stay}/check-out`);
    assert.equal(checkout.body.data.stay.status, 'finalizado');
    const after = await call(second, '/api/booking/pms/dashboard', { headers: bearer(login.body.token) });
    const task = after.body.data.tasks[0];
    assert.equal((await send(`/pms/tasks/${task.id}`, { status: 'en_proceso' }, login.body.token, 'PUT')).status, 200);
    assert.equal((await send(`/pms/tasks/${task.id}`, { status: 'finalizada' }, login.body.token, 'PUT')).status, 200);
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
    const seedPool = new pg.Pool({ connectionString: url.toString() });
    try {
      const tables = ['public.catalog', 'public.reservations', 'public.payments', 'public.operations', 'public.staff_audit',
        'resort_booking.reservations', 'resort_booking.experience_bookings', 'resort_booking.payments', 'resort_booking.payment_events',
        'resort_booking.pms_rooms', 'resort_booking.pms_stays', 'resort_booking.pms_catalog', 'resort_booking.pms_charges',
        'resort_booking.pms_settlements', 'resort_booking.pms_proofs', 'resort_booking.pms_tasks', 'resort_booking.pms_audit',
        'resort_booking.pms_stay_proofs', 'resort_booking.resort_catalog'];
      const counts = async () => Object.fromEntries(await Promise.all(tables.map(async table =>
        [table, (await seedPool.query(`SELECT count(*)::int AS count FROM ${table}`)).rows[0].count])));
      const before = await counts();
      const settings = (await seedPool.query('SELECT * FROM resort_booking.pms_payment_settings')).rows;
      const secrets = (await seedPool.query('SELECT name,md5(value) AS fingerprint FROM resort_private.app_secrets')).rows;
      await seedPool.query("INSERT INTO public.catalog(kind,code,name) VALUES('demo','demo-publico-03','existente')");
      await assert.rejects(seedDemoData(seedPool), error => error.code === '23505');
      assert.equal((await seedPool.query("SELECT count(*)::int AS count FROM public.operations WHERE details->>'seed'='resort-demo-data-v1'")).rows[0].count, 0);
      assert.equal((await seedPool.query("SELECT count(*)::int AS count FROM public.users WHERE email LIKE 'demo-personal-%@example.invalid'")).rows[0].count, 0);
      await seedPool.query("DELETE FROM public.catalog WHERE kind='demo' AND code='demo-publico-03'");
      assert.deepEqual(await seedDemoData(seedPool), { created: 5, existing: 0 });
      const after = await counts();
      for (const table of tables) assert.ok(after[table] - before[table] >= 5, `${table} debe tener al menos cinco registros nuevos`);
      assert.deepEqual((await seedPool.query('SELECT * FROM resort_booking.pms_payment_settings')).rows, settings);
      assert.deepEqual((await seedPool.query('SELECT name,md5(value) AS fingerprint FROM resort_private.app_secrets')).rows, secrets);
      const users = await seedPool.query("SELECT active FROM public.users WHERE email LIKE 'demo-%@example.invalid'");
      assert.equal(users.rowCount, 10);
      assert.ok(users.rows.every(user => user.active === false));
      assert.equal((await seedPool.query("SELECT count(*)::int AS count FROM resort_booking.reservations WHERE request_key LIKE 'demo-reserva-%' AND check_out >= $1", [today()])).rows[0].count, 0);
      assert.deepEqual(await seedDemoData(seedPool), { created: 0, existing: 5 });
      assert.deepEqual(await counts(), after);

      const availability = await call(second, '/api/booking/availability/estandar');
      await seedPool.query("INSERT INTO public.catalog(kind,code,name) VALUES('demo','panel-demo-03','existente')");
      await assert.rejects(seedDemoPanel(seedPool), error => error.code === '23505');
      assert.equal((await seedPool.query("SELECT count(*)::int AS count FROM public.users WHERE email LIKE 'panel-demo-%@example.invalid'")).rows[0].count, 0);
      await seedPool.query("DELETE FROM public.catalog WHERE kind='demo' AND code='panel-demo-03'");
      assert.deepEqual(await seedDemoPanel(seedPool), { created: 6, existing: 0 });
      const panelCounts = await counts();
      for (const table of tables) assert.ok(panelCounts[table] - after[table] >= 6, `${table} debe tener al menos seis registros DEMO nuevos`);
      assert.deepEqual((await seedPool.query('SELECT * FROM resort_booking.pms_payment_settings')).rows, settings);
      assert.deepEqual((await seedPool.query('SELECT name,md5(value) AS fingerprint FROM resort_private.app_secrets')).rows, secrets);
      const panelUsers = await seedPool.query("SELECT active FROM public.users WHERE email LIKE 'panel-demo-%@example.invalid'");
      assert.equal(panelUsers.rowCount, 12);
      assert.ok(panelUsers.rows.every(user => user.active === false));
      assert.deepEqual((await call(second, '/api/booking/availability/estandar')).body, availability.body);
      const panel = (await call(second, '/api/booking/pms/dashboard', { headers: bearer(login.body.token) })).body.data;
      assert.equal(panel.reservations.filter(row => row.request_key?.startsWith('panel-demo-') && row.status === 'confirmada' && !row.stay_id).length, 12);
      assert.equal(panel.active.filter(row => panel.rooms.some(room => room.id === row.room_id && room.number.startsWith('DEMO-ESTANCIA-'))).length, 6);
      assert.equal(panel.proofs.filter(row => row.reference.startsWith('panel-demo-')).length, 6);
      assert.equal(panel.stayProofs.filter(row => row.reference.startsWith('panel-demo-')).length, 6);
      assert.equal(panel.tasks.filter(row => row.description.startsWith('Tarea ficticia DEMO')).length, 6);
      assert.equal(panel.catalog.filter(row => row.name.startsWith('Consumo DEMO') && row.enabled === 1).length, 6);
      const offers = await call(second, '/api/booking/pms/resort-catalog', { headers: bearer(login.body.token) });
      assert.equal(offers.body.data.experiences.filter(row => row.id.startsWith('panel-demo-') && !row.enabled).length, 6);
      const customers = await call(second, '/api/auth/customers', { headers: bearer(login.body.token) });
      assert.equal(customers.body.customers.filter(row => row.email.startsWith('panel-demo-huesped-')).length, 6);
      const staff = await call(second, '/api/auth/staff', { headers: bearer(login.body.token) });
      assert.equal(staff.body.employees.filter(row => row.email.startsWith('panel-demo-personal-')).length, 6);
      const panelHistory = await call(second, `/api/booking/operations/history?from=${today()}&to=${today()}`, { headers: bearer(login.body.token) });
      assert.ok(panelHistory.body.rows.filter(row => row.item === 'DEMO').length >= 18);
      assert.deepEqual(await seedDemoPanel(seedPool), { created: 0, existing: 6 });
      assert.deepEqual(await counts(), panelCounts);
      const demoStay = panel.active.find(row => panel.rooms.some(room => room.id === row.room_id && room.number.startsWith('DEMO-ESTANCIA-')));
      const demoFolio = await call(second, `/api/booking/pms/stays/${demoStay.id}`, { headers: bearer(login.body.token) });
      assert.equal(demoFolio.body.data.balance, 4500);
      assert.match(demoFolio.body.data.charges[0].description, /DEMO/);
      const demoArrival = panel.reservations.find(row => row.request_key === 'panel-demo-01-llegada');
      const demoRoom = panel.rooms.find(row => row.number === 'DEMO-LLEGADA-01');
      assert.equal((await send('/pms/check-in', { reservationId: demoArrival.id, roomId: demoRoom.id })).status, 201);
    } finally {
      await seedPool.end();
    }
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
  await t.test('crea cinco usuarios ficticios inactivos sin modificar cuentas existentes', async () => {
    const pool = new pg.Pool({ connectionString: url.toString() });
    try {
      const first = await seedDemoUsers(pool);
      assert.equal(first.created.length, 5);
      assert.equal(first.existing, 0);
      const saved = await client.query("SELECT email,active,role,password_hash FROM users WHERE email LIKE 'demo-huesped-%@example.invalid' ORDER BY email");
      assert.equal(saved.rowCount, 5);
      for (const row of saved.rows) {
        assert.equal(row.active, false);
        assert.equal(row.role, 'guest');
        assert.match(row.password_hash, /^scrypt-v1:/);
      }
      const second = await seedDemoUsers(pool);
      assert.equal(second.created.length, 0);
      assert.equal(second.existing, 5);
      assert.deepEqual((await client.query("SELECT email,active,role,password_hash FROM users WHERE email LIKE 'demo-huesped-%@example.invalid' ORDER BY email")).rows, saved.rows);
    } finally {
      await pool.end();
    }
  });
});

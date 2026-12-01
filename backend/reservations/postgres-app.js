import { api, body, json } from '../shared/http.js';
import { ApplicationError } from '../shared/application-error.js';
import { tokens } from '../shared/token.js';
import { booking, formatReservation, stayDates, today } from './domain/rooms.js';
import { postgresBookingDatabase, bookingTransaction } from './infrastructure/postgres-schema.js';
import { catalogUpdate } from './infrastructure/resort-catalog.js';
import { postgresOperations } from './application/postgres-operations.js';
import { postgresPms } from './application/postgres-pms.js';
import { operationsRoutes } from './presentation/operations-routes.js';
import { pmsRoutes } from './presentation/pms-routes.js';
import { RoomBookingDto, ResortCatalogDto } from './presentation/dto.js';
import { historyPdf } from './infrastructure/report-pdf.js';
import { historyExcel } from './infrastructure/report-excel.js';
import { spec } from './presentation/spec.js';

const fail = (status, message) => { throw new ApplicationError(status, message); };
const one = async (db, sql, args = []) => (await db.query(sql, args)).rows[0];
const all = async (db, sql, args = []) => (await db.query(sql, args)).rows;

function catalogFor(pool) {
  const list = async kind => (await all(pool, 'SELECT definition FROM resort_catalog WHERE kind=$1 ORDER BY seq', [kind])).map(row => row.definition);
  const find = async (kind, id) => (await one(pool, 'SELECT definition FROM resort_catalog WHERE kind=$1 AND id=$2', [kind, id]))?.definition;
  return {
    rooms: async () => (await list('room')).filter(item => item.enabled),
    room: id => find('room', id),
    experiences: async () => (await list('experience')).filter(item => item.enabled),
    experience: id => find('experience', id),
    async manage(actor) {
      if (!['admin', 'manager'].includes(actor.role)) fail(403, 'Acceso reservado a administración.');
      return { rooms: await list('room'), experiences: await list('experience') };
    },
    async save(actor, kind, input) {
      return bookingTransaction(pool, async db => {
        const previous = (await one(db, 'SELECT definition FROM resort_catalog WHERE kind=$1 AND id=$2', [kind, input.id]))?.definition;
        const row = catalogUpdate(actor, kind, input, previous);
        await db.query(`INSERT INTO resort_catalog(kind,id,definition) VALUES($1,$2,$3)
          ON CONFLICT(kind,id) DO UPDATE SET definition=EXCLUDED.definition`, [kind, row.id, JSON.stringify(row)]);
        return row;
      });
    },
  };
}

function occupancy(rows, start, end) {
  const counts = new Map();
  for (const row of rows) {
    const from = row.check_in < start ? start : row.check_in;
    const until = end && row.check_out > end ? end : row.check_out;
    for (const date of stayDates(from, until)) counts.set(date, (counts.get(date) || 0) + 1);
  }
  return counts;
}

export async function postgresReservationsService({ connectionString, secret }) {
  const jwt = tokens(secret);
  const pool = await postgresBookingDatabase(connectionString);
  const catalog = catalogFor(pool);
  const pmsApi = pmsRoutes(postgresPms(pool), jwt);
  const extra = operationsRoutes(postgresOperations(pool, catalog), jwt, historyPdf, historyExcel);
  const format = async row => {
    const reservation = formatReservation(row);
    const room = await catalog.room(row.room);
    const payment = await one(pool, "SELECT status FROM payments WHERE kind='habitacion' AND booking_id=$1", [row.id]);
    return { ...reservation, roomName: room?.name || reservation.roomName,
      bookingState: row.status === 'cancelada' ? 'cancelada' : payment?.status === 'cobrada' ? 'confirmada' : 'pendiente_pago' };
  };
  const expire = () => bookingTransaction(pool, async db => {
    for (const [table, kind] of [['reservations', 'habitacion'], ['experience_bookings', 'experiencia']]) {
      await db.query(`UPDATE ${table} SET status='cancelada' WHERE status='confirmada'
        AND EXISTS(SELECT 1 FROM payments p WHERE p.kind=$1 AND p.booking_id=${table}.id AND p.status='pendiente'
        AND NOT EXISTS(SELECT 1 FROM pms_proofs q WHERE q.payment_id=p.id AND q.status='pendiente'))
        AND created_at < CURRENT_TIMESTAMP - INTERVAL '48 hours'`, [kind]);
    }
  });
  const route = async (req, res, path) => {
    const { method } = req;
    const match = /^\/(?:reservations|experience-bookings|operations\/payments|pms\/(?:stays|proofs|stay-proofs|tasks))\/(\d+)(?:\/|$)/.exec(path);
    if (match) {
      const id = Number(match[1]);
      if (!Number.isSafeInteger(id) || id < 1 || id > 2147483647) fail(404, 'Recurso no encontrado.');
    }
    await expire();
    if (path === '/pms/resort-catalog' && method === 'GET') {
      json(res, 200, { success: true, data: await catalog.manage(jwt.identity(req)) }); return true;
    }
    if (path === '/pms/resort-catalog' && method === 'PUT') {
      const input = ResortCatalogDto.parse(await body(req));
      json(res, 200, { success: true, data: await catalog.save(jwt.identity(req), input.kind, input) }); return true;
    }
    if (method === 'GET' && path === '/rooms') {
      json(res, 200, { success: true, rooms: await catalog.rooms() }); return true;
    }
    if (method === 'GET' && path.startsWith('/availability/')) {
      const room = await catalog.room(path.slice('/availability/'.length));
      if (!room) fail(404, 'Habitación no encontrada.');
      const first = today();
      const rows = await all(pool, "SELECT check_in,check_out FROM reservations WHERE room=$1 AND status='confirmada' AND check_out>$2", [room.id, first]);
      const fullDates = [...occupancy(rows, first)].filter(([, count]) => count >= room.stock).map(([date]) => date).sort();
      json(res, 200, { success: true, fullDates }); return true;
    }
    if (method === 'GET' && path === '/reservations') {
      const rows = await all(pool, 'SELECT * FROM reservations WHERE user_id=$1 ORDER BY id DESC', [jwt.owner(req)]);
      json(res, 200, { success: true, reservations: await Promise.all(rows.map(format)) }); return true;
    }
    if (method === 'POST' && path === '/reservations') {
      const owner = jwt.owner(req);
      const input = RoomBookingDto.parse(await body(req));
      const result = await bookingTransaction(pool, async db => {
        const room = (await one(db, "SELECT definition FROM resort_catalog WHERE kind='room' AND id=$1", [input.room]))?.definition;
        const data = booking(input, req.headers['idempotency-key'], () => room);
        const previous = data.requestKey && await one(db, 'SELECT * FROM reservations WHERE user_id=$1 AND request_key=$2', [owner, data.requestKey]);
        if (previous) {
          if (previous.room !== data.room || previous.check_in !== data.checkIn || previous.check_out !== data.checkOut ||
              previous.guests !== data.guests || previous.payment_method !== data.paymentMethod) fail(409, 'Esa solicitud ya corresponde a otra reserva.');
          return { row: previous, replay: true };
        }
        if (data.checkIn < today()) fail(400, 'Elige fechas a partir de hoy, según la hora de Bolivia.');
        const rows = await all(db, "SELECT check_in,check_out FROM reservations WHERE room=$1 AND status='confirmada' AND check_out>$2 AND check_in<$3", [data.room, data.checkIn, data.checkOut]);
        const counts = occupancy(rows, data.checkIn, data.checkOut);
        for (const date of stayDates(data.checkIn, data.checkOut)) {
          if ((counts.get(date) || 0) >= data.stock) fail(409, 'Las fechas ya no están disponibles. Elige otras.');
        }
        const row = await one(db, `INSERT INTO reservations(user_id,room,check_in,check_out,guests,nights,total,payment_method,request_key)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8,$9) RETURNING *`, [owner, data.room, data.checkIn, data.checkOut, data.guests, data.nights, data.total, data.paymentMethod, data.requestKey ?? null]);
        return { row, replay: false };
      });
      json(res, result.replay ? 200 : 201, { success: true, reservation: await format(result.row) }); return true;
    }
    if (method === 'DELETE' && /^\/reservations\/\d+$/.test(path)) {
      const owner = jwt.owner(req), id = Number(path.split('/').pop());
      await bookingTransaction(pool, async db => {
        if (await one(db, 'SELECT id FROM pms_stays WHERE reservation_id=$1', [id])) fail(409, 'La reserva ya tiene una estancia. Consulta a recepción.');
        const row = await one(db, 'SELECT check_in,status FROM reservations WHERE id=$1 AND user_id=$2', [id, owner]);
        if (!row) fail(404, 'Reserva no encontrada.');
        if (row.status === 'cancelada') return;
        if (row.check_in < today()) fail(409, 'La estadía ya comenzó. Consulta a recepción.');
        await db.query("UPDATE reservations SET status='cancelada' WHERE id=$1 AND user_id=$2", [id, owner]);
      });
      json(res, 200, { success: true, message: 'Reserva cancelada.' }); return true;
    }
    if (await pmsApi(req, res, path)) return true;
    return extra(req, res, path);
  };
  return api({ db: pool, route, spec, prefix: '/api/booking' });
}

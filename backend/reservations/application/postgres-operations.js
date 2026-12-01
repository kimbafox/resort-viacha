import { ApplicationError } from '../../shared/application-error.js';
import { bookingCode, date, forDate } from './operations.js';
import { nextPayment } from '../domain/experiences.js';
import { today } from '../domain/rooms.js';
import { bookingTransaction } from '../infrastructure/postgres-schema.js';

const fail = (status, message) => { throw new ApplicationError(status, message); };
const one = async (db, sql, args = []) => (await db.query(sql, args)).rows[0];
const all = async (db, sql, args = []) => (await db.query(sql, args)).rows;

export function postgresOperations(pool, catalog) {
  const remaining = async (db, service, day, slot) => {
    const row = await one(db, "SELECT COALESCE(SUM(guests),0) AS used FROM experience_bookings WHERE service=$1 AND day=$2 AND slot=$3 AND status='confirmada'", [service.id, day, slot]);
    return service.capacity - row.used;
  };
  const mapExperience = async row => {
    const item = await catalog.experience(row.service);
    const payment = await one(pool, "SELECT status FROM payments WHERE kind='experiencia' AND booking_id=$1", [row.id]);
    return { ...row, code: bookingCode('experiencia', row.id), name: item?.name ?? row.service,
      bookingState: row.status === 'cancelada' ? 'cancelada' : payment?.status === 'cobrada' ? 'confirmada' : 'pendiente_pago' };
  };
  return {
    catalog: () => catalog.experiences(),
    async slots(id, day) {
      const service = await catalog.experience(id);
      if (!service || service.enabled === false) fail(404, 'Experiencia no encontrada.');
      date(day);
      const open = forDate(day);
      return Promise.all(service.slots.map(async time => ({ time, remaining: open(time) ? await remaining(pool, service, day, time) : 0 })));
    },
    async create(owner, input, key) {
      const day = date(input.day);
      const { slot, guests, method } = input;
      const result = await bookingTransaction(pool, async db => {
        const service = (await one(db, "SELECT definition FROM resort_catalog WHERE kind='experience' AND id=$1", [input.service]))?.definition;
        if (!service || service.enabled === false) fail(400, 'Selecciona una experiencia válida.');
        if (!service.slots.includes(slot) || !Number.isInteger(guests) || guests < 1 || guests > 6) fail(400, 'Elige un horario y entre 1 y 6 personas.');
        if (!['qr', 'efectivo'].includes(method)) fail(400, 'Elige una forma de pago.');
        if (key !== undefined && !/^[\w-]{8,100}$/.test(key)) fail(400, 'Clave de solicitud inválida.');
        const previous = key && await one(db, 'SELECT * FROM experience_bookings WHERE user_id=$1 AND request_key=$2', [owner, key]);
        if (previous) {
          if (previous.service !== service.id || previous.day !== day || previous.slot !== slot || previous.guests !== guests || previous.payment_method !== method) {
            fail(409, 'La solicitud ya corresponde a otra reserva.');
          }
          return { row: previous, replay: true };
        }
        if (!forDate(day)(slot)) fail(400, 'El horario seleccionado ya pasó.');
        if (await remaining(db, service, day, slot) < guests) fail(409, 'Ya no hay cupo para ese turno. Elige otro horario.');
        const row = await one(db, `INSERT INTO experience_bookings(user_id,service,day,slot,guests,total,payment_method,request_key)
          VALUES($1,$2,$3,$4,$5,$6,$7,$8) RETURNING *`, [owner, service.id, day, slot, guests, service.price * guests, method, key ?? null]);
        return { row, replay: false };
      });
      return { reservation: await mapExperience(result.row), replay: result.replay };
    },
    async bookings(id) {
      return Promise.all((await all(pool, 'SELECT * FROM experience_bookings WHERE user_id=$1 ORDER BY id DESC', [id])).map(mapExperience));
    },
    async cancel(owner, id) {
      if (!Number.isSafeInteger(id) || id <= 0) fail(404, 'Reserva no encontrada.');
      await bookingTransaction(pool, async db => {
        const row = await one(db, 'SELECT day,slot,status FROM experience_bookings WHERE user_id=$1 AND id=$2', [owner, id]);
        if (!row) fail(404, 'Reserva no encontrada.');
        if (row.status === 'cancelada') return;
        if (!forDate(row.day)(row.slot)) fail(409, 'La actividad ya comenzó. Consulta a recepción.');
        await db.query("UPDATE experience_bookings SET status='cancelada' WHERE user_id=$1 AND id=$2", [owner, id]);
      });
    },
    async payments(id) {
      return (await all(pool, 'SELECT * FROM payments WHERE user_id=$1 ORDER BY id DESC', [id])).map(p => ({ ...p, code: bookingCode(p.kind, p.booking_id) }));
    },
    async history(from, to) {
      from = date(from ?? today().slice(0, 7) + '-01');
      to = date(to ?? today());
      if (from > to || Date.parse(to) - Date.parse(from) > 366 * 86400000) fail(400, 'Elige un rango de hasta 367 días.');
      const results = await all(pool, `SELECT p.*,COALESCE(r.room,e.service) AS item,COALESCE(r.check_in,e.day) AS day,
        COALESCE(r.status,e.status) AS booking_status FROM payments p
        LEFT JOIN reservations r ON p.kind='habitacion' AND p.booking_id=r.id
        LEFT JOIN experience_bookings e ON p.kind='experiencia' AND p.booking_id=e.id
        WHERE COALESCE(r.check_in,e.day) BETWEEN $1 AND $2 ORDER BY day DESC,p.id DESC`, [from, to]);
      const rows = await Promise.all(results.map(async p => ({
        ...p, code: bookingCode(p.kind, p.booking_id),
        item: (await (p.kind === 'habitacion' ? catalog.room(p.item) : catalog.experience(p.item)))?.name ?? p.item,
      })));
      const summary = { count: rows.length, confirmed: 0, cancelled: 0, received: 0, pending: 0, refunded: 0, pendingRefund: 0 };
      for (const row of rows) {
        summary[row.booking_status === 'confirmada' ? 'confirmed' : 'cancelled']++;
        if (['cobrada', 'reembolsada', 'reembolso_pendiente'].includes(row.status)) summary.received += row.amount;
        if (row.status === 'pendiente') summary.pending += row.amount;
        if (row.status === 'reembolsada') summary.refunded += row.amount;
        if (row.status === 'reembolso_pendiente') summary.pendingRefund += row.amount;
      }
      return { from, to, rows, summary };
    },
    async settle(id, actor, { action, reference }) {
      if (!['cobrar', 'reembolsar'].includes(action) || typeof reference !== 'string' || !/^[\p{L}\p{N} ./_-]{3,60}$/u.test(reference.trim())) {
        fail(400, 'Indica una referencia de comprobante de 3 a 60 caracteres.');
      }
      return bookingTransaction(pool, async db => {
        const current = await one(db, 'SELECT * FROM payments WHERE id=$1', [id]);
        if (!current) fail(404, 'Transacción no encontrada.');
        const status = nextPayment[current.status]?.[action];
        if (!status) fail(409, 'La operación ya se registró o el estado cambió.');
        if (await one(db, 'SELECT id FROM payment_events WHERE lower(reference)=lower($1)', [reference.trim()])) fail(409, 'Esa referencia ya fue registrada.');
        await db.query('INSERT INTO payment_events(payment_id,actor_id,status,reference) VALUES($1,$2,$3,$4)', [id, actor, status, reference.trim()]);
        return one(db, 'UPDATE payments SET status=$1 WHERE id=$2 RETURNING *', [status, id]);
      });
    },
    async events(id) {
      if (!await one(pool, 'SELECT id FROM payments WHERE id=$1', [id])) fail(404, 'Transacción no encontrada.');
      return all(pool, 'SELECT id,actor_id,status,reference,created_at FROM payment_events WHERE payment_id=$1 ORDER BY id', [id]);
    },
  };
}

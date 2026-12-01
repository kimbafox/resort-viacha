import { ApplicationError } from '../../shared/application-error.js';
import { bookingTransaction } from '../infrastructure/postgres-schema.js';
import { today } from '../domain/rooms.js';

const fail = (status, message) => { throw new ApplicationError(status, message); };
const reception = ['admin', 'staff', 'manager'];
const finance = [...reception, 'finance'];
const ops = [...reception, 'housekeeping', 'maintenance', 'services', 'finance'];
const requireRole = (actor, allowed) => { if (!allowed.includes(actor.role)) fail(403, 'No tienes permiso para esta operación.'); };
const number = (value, min, max) => { if (!Number.isSafeInteger(value) || value < min || value > max) fail(400, 'Cantidad fuera del rango permitido.'); return value; };
const text = (value, max = 100) => { if (typeof value !== 'string' || !value.trim() || value.trim().length > max) fail(400, 'Completa un texto válido.'); return value.trim(); };
const get = async (db, sql, args = []) => (await db.query(sql, args)).rows[0];
const all = async (db, sql, args = []) => (await db.query(sql, args)).rows;
const audit = (db, actor, action, id) => db.query('INSERT INTO pms_audit(actor_id,action,object_id) VALUES($1,$2,$3)', [actor.id, action, id]);

async function stay(db, id) {
  const row = await get(db, `SELECT s.*,r.user_id,r.check_in,r.check_out,r.status AS reservation_status
    FROM pms_stays s JOIN reservations r ON r.id=s.reservation_id WHERE s.id=$1`, [id]);
  if (!row) fail(404, 'Estancia no encontrada.');
  return row;
}

async function folio(db, id) {
  const row = await stay(db, id);
  const charges = await all(db, 'SELECT * FROM pms_charges WHERE stay_id=$1 ORDER BY id', [id]);
  const settlements = await all(db, 'SELECT * FROM pms_settlements WHERE stay_id=$1 ORDER BY id', [id]);
  const lodging = await get(db, "SELECT * FROM payments WHERE kind='habitacion' AND booking_id=$1", [row.reservation_id]);
  const extras = charges.reduce((sum, item) => sum + item.amount_cents, 0);
  const paid = settlements.reduce((sum, item) => sum + item.amount_cents, 0);
  return { stay: row, lodging, charges, settlements, extras, paid, balance: extras - paid,
    lodgingBalance: lodging?.status === 'cobrada' ? 0 : lodging?.amount * 100 };
}

export function postgresPms(pool) {
  return {
    settings: () => get(pool, 'SELECT beneficiary,instructions,qr_image FROM pms_payment_settings WHERE id=1'),
    async configurePayment(actor, input) {
      requireRole(actor, ['admin']);
      const beneficiary = text(input.beneficiary, 100), instructions = text(input.instructions, 500);
      const image = input.qrImage || '';
      if (typeof image !== 'string' || image.length > 260000 || (image && !/^data:image\/(png|jpeg|webp);base64,[A-Za-z0-9+/]+={0,2}$/.test(image))) fail(400, 'Utiliza una imagen PNG, JPG o WebP del QR bancario.');
      return bookingTransaction(pool, async db => {
        await db.query('UPDATE pms_payment_settings SET beneficiary=$1,instructions=$2,qr_image=$3 WHERE id=1', [beneficiary, instructions, image]);
        await audit(db, actor, 'payment_settings', 1);
        return get(db, 'SELECT beneficiary,instructions,qr_image FROM pms_payment_settings WHERE id=1');
      });
    },
    async dashboard(actor) {
      requireRole(actor, ops);
      const rooms = await all(pool, "SELECT r.*,s.id AS stay_id FROM pms_rooms r LEFT JOIN pms_stays s ON s.room_id=r.id AND s.status='alojado' ORDER BY r.number");
      const tasks = await all(pool, "SELECT t.*,r.number FROM pms_tasks t JOIN pms_rooms r ON r.id=t.room_id WHERE t.status!='finalizada' ORDER BY t.id");
      if (['housekeeping', 'maintenance'].includes(actor.role)) return { rooms, tasks: tasks.filter(t => t.kind === (actor.role === 'housekeeping' ? 'limpieza' : 'mantenimiento')) };
      const active = await all(pool, "SELECT * FROM pms_stays WHERE status='alojado' ORDER BY id");
      if (actor.role === 'services') return { active, catalog: await all(pool, 'SELECT * FROM pms_catalog WHERE enabled=1 ORDER BY category,name') };
      return { rooms, tasks, active, catalog: await all(pool, 'SELECT * FROM pms_catalog ORDER BY category,name'),
        reservations: await all(pool, `SELECT r.*,s.id AS stay_id,s.status AS stay_status FROM reservations r LEFT JOIN pms_stays s ON s.reservation_id=r.id
          WHERE r.check_out>=$1 OR s.status='alojado' ORDER BY r.check_in LIMIT 500`, [today()]),
        proofs: await all(pool, "SELECT q.*,p.amount,p.kind,p.booking_id FROM pms_proofs q JOIN payments p ON p.id=q.payment_id WHERE q.status='pendiente' ORDER BY q.id"),
        stayProofs: await all(pool, "SELECT * FROM pms_stay_proofs WHERE status='pendiente' ORDER BY id") };
    },
    async mine(actor) {
      const stays = await all(pool, 'SELECT s.id FROM pms_stays s JOIN reservations r ON r.id=s.reservation_id WHERE r.user_id=$1 ORDER BY s.id DESC', [actor.id]);
      return { stays: await Promise.all(stays.map(s => folio(pool, s.id))),
        proofs: await all(pool, 'SELECT id,payment_id,reference,status,created_at FROM pms_proofs WHERE user_id=$1 ORDER BY id DESC', [actor.id]),
        stayProofs: await all(pool, 'SELECT * FROM pms_stay_proofs WHERE user_id=$1 ORDER BY id DESC', [actor.id]) };
    },
    async checkIn(actor, input) {
      requireRole(actor, reception);
      return bookingTransaction(pool, async db => {
        const r = await get(db, 'SELECT * FROM reservations WHERE id=$1', [number(input.reservationId, 1, 2147483647)]);
        if (!r || r.status !== 'confirmada' || r.check_in > today() || r.check_out <= today()) fail(409, 'La reserva no se puede registrar como llegada hoy.');
        if ((await get(db, "SELECT status FROM payments WHERE kind='habitacion' AND booking_id=$1", [r.id]))?.status !== 'cobrada') fail(409, 'Primero verifica el pago del alojamiento.');
        if (await get(db, 'SELECT id FROM pms_stays WHERE reservation_id=$1', [r.id])) fail(409, 'La reserva ya tiene una estancia.');
        const room = await get(db, "SELECT * FROM pms_rooms WHERE id=$1 AND condition='lista' AND category=$2", [number(input.roomId, 1, 2147483647), r.room]);
        if (!room || await get(db, "SELECT id FROM pms_stays WHERE room_id=$1 AND status='alojado'", [room.id])) fail(409, 'Habitación no disponible para esta categoría.');
        const result = await get(db, "INSERT INTO pms_stays(reservation_id,room_id,status,actor_id) VALUES($1,$2,'alojado',$3) RETURNING id", [r.id, room.id, actor.id]);
        await audit(db, actor, 'check_in', result.id);
        return folio(db, result.id);
      });
    },
    async folio(actor, id) {
      const result = await folio(pool, id);
      if (result.stay.user_id !== actor.id) requireRole(actor, finance);
      return result;
    },
    async charge(actor, id, input) {
      requireRole(actor, [...reception, 'services']);
      return bookingTransaction(pool, async db => {
        if ((await stay(db, id)).status !== 'alojado') fail(409, 'La estancia está cerrada.');
        const product = await get(db, 'SELECT * FROM pms_catalog WHERE id=$1 AND enabled=1', [number(input.productId, 1, 2147483647)]);
        if (!product) fail(404, 'Servicio no disponible.');
        const qty = number(input.quantity, 1, 50);
        const row = await get(db, 'INSERT INTO pms_charges(stay_id,product_id,description,quantity,amount_cents,actor_id) VALUES($1,$2,$3,$4,$5,$6) RETURNING id', [id, product.id, product.name, qty, qty * product.price_cents, actor.id]);
        await audit(db, actor, 'charge', row.id);
        return { id: row.id };
      });
    },
    async settle(actor, id, input) {
      requireRole(actor, finance);
      return bookingTransaction(pool, async db => {
        const data = await folio(db, id);
        if (data.stay.status !== 'alojado') fail(409, 'La estancia está cerrada.');
        const amount = number(input.amountCents, 1, data.balance);
        if (!['qr', 'tarjeta', 'efectivo'].includes(input.method)) fail(400, 'Método de pago inválido.');
        const reference = text(input.reference, 60);
        if (await get(db, 'SELECT id FROM pms_settlements WHERE lower(reference)=lower($1)', [reference]) || await get(db, 'SELECT id FROM payment_events WHERE lower(reference)=lower($1)', [reference])) fail(409, 'Comprobante ya registrado.');
        const row = await get(db, 'INSERT INTO pms_settlements(stay_id,amount_cents,method,reference,actor_id) VALUES($1,$2,$3,$4,$5) RETURNING id', [id, amount, input.method, reference, actor.id]);
        await audit(db, actor, 'settlement', row.id);
        return folio(db, id);
      });
    },
    async checkOut(actor, id) {
      requireRole(actor, reception);
      return bookingTransaction(pool, async db => {
        const data = await folio(db, id);
        if (data.stay.status !== 'alojado' || data.balance !== 0 || data.lodging?.status !== 'cobrada') fail(409, 'La estancia tiene cargos pendientes o requiere revisar el pago del alojamiento.');
        await db.query("UPDATE pms_stays SET status='finalizado',check_out_at=CURRENT_TIMESTAMP WHERE id=$1", [id]);
        await db.query("UPDATE pms_rooms SET condition='limpieza' WHERE id=$1", [data.stay.room_id]);
        await db.query("INSERT INTO pms_tasks(room_id,kind,description,actor_id) VALUES($1,'limpieza','Preparar habitación tras salida',$2)", [data.stay.room_id, actor.id]);
        await audit(db, actor, 'check_out', id);
        return folio(db, id);
      });
    },
    async proof(actor, input) {
      return bookingTransaction(pool, async db => {
        const payment = await get(db, "SELECT * FROM payments WHERE id=$1 AND user_id=$2 AND status='pendiente' AND method='qr'", [number(input.paymentId, 1, 2147483647), actor.id]);
        if (!payment) fail(409, 'No hay un pago QR pendiente para esta cuenta.');
        const reference = text(input.reference, 60);
        if (await get(db, "SELECT id FROM pms_proofs WHERE lower(reference)=lower($1) OR (payment_id=$2 AND status='pendiente')", [reference, payment.id]) ||
            await get(db, 'SELECT id FROM payment_events WHERE lower(reference)=lower($1)', [reference])) fail(409, 'Ya existe un comprobante para revisar.');
        return get(db, 'INSERT INTO pms_proofs(payment_id,user_id,reference) VALUES($1,$2,$3) RETURNING id,status', [payment.id, actor.id, reference]);
      });
    },
    async stayProof(actor, id, input) {
      return bookingTransaction(pool, async db => {
        const data = await folio(db, id);
        if (data.stay.user_id !== actor.id) fail(404, 'Estancia no encontrada.');
        if (data.stay.status !== 'alojado' || data.balance <= 0) fail(409, 'No hay saldo pendiente.');
        const reference = text(input.reference, 60);
        if (await get(db, "SELECT id FROM pms_stay_proofs WHERE lower(reference)=lower($1) OR (stay_id=$2 AND status='pendiente')", [reference, id]) ||
            await get(db, 'SELECT id FROM pms_settlements WHERE lower(reference)=lower($1)', [reference]) ||
            await get(db, 'SELECT id FROM payment_events WHERE lower(reference)=lower($1)', [reference]) ||
            await get(db, 'SELECT id FROM pms_proofs WHERE lower(reference)=lower($1)', [reference])) fail(409, 'Ya existe un comprobante o referencia registrada.');
        return get(db, 'INSERT INTO pms_stay_proofs(stay_id,user_id,amount_cents,reference) VALUES($1,$2,$3,$4) RETURNING *', [id, actor.id, data.balance, reference]);
      });
    },
    async reviewStayProof(actor, id, input) {
      requireRole(actor, finance);
      if (typeof input.approve !== 'boolean') fail(400, 'Indica aprobación o rechazo.');
      return bookingTransaction(pool, async db => {
        const proof = await get(db, "SELECT * FROM pms_stay_proofs WHERE id=$1 AND status='pendiente'", [id]);
        if (!proof) fail(404, 'Comprobante no pendiente.');
        if (input.approve) {
          const data = await folio(db, proof.stay_id);
          if (data.stay.status !== 'alojado' || proof.amount_cents > data.balance ||
              await get(db, 'SELECT id FROM pms_settlements WHERE lower(reference)=lower($1)', [proof.reference]) ||
              await get(db, 'SELECT id FROM payment_events WHERE lower(reference)=lower($1)', [proof.reference])) fail(409, 'El saldo cambió o la referencia ya se utilizó.');
          await db.query("INSERT INTO pms_settlements(stay_id,amount_cents,method,reference,actor_id) VALUES($1,$2,'qr',$3,$4)", [proof.stay_id, proof.amount_cents, proof.reference, actor.id]);
        }
        await db.query('UPDATE pms_stay_proofs SET status=$1,reviewed_by=$2 WHERE id=$3', [input.approve ? 'aceptado' : 'rechazado', actor.id, id]);
        await audit(db, actor, 'stay_proof_review', id);
        return { id, status: input.approve ? 'aceptado' : 'rechazado' };
      });
    },
    async review(actor, id, input) {
      requireRole(actor, finance);
      if (typeof input.approve !== 'boolean') fail(400, 'Indica aprobación o rechazo.');
      return bookingTransaction(pool, async db => {
        const proof = await get(db, "SELECT * FROM pms_proofs WHERE id=$1 AND status='pendiente'", [id]);
        if (!proof) fail(404, 'Comprobante no pendiente.');
        if (input.approve) {
          const payment = await get(db, "SELECT * FROM payments WHERE id=$1 AND status='pendiente'", [proof.payment_id]);
          if (!payment || await get(db, 'SELECT id FROM payment_events WHERE lower(reference)=lower($1)', [proof.reference]) ||
              await get(db, 'SELECT id FROM pms_settlements WHERE lower(reference)=lower($1)', [proof.reference])) fail(409, 'Pago ya procesado o referencia duplicada.');
          await db.query("INSERT INTO payment_events(payment_id,actor_id,status,reference) VALUES($1,$2,'cobrada',$3)", [payment.id, actor.id, proof.reference]);
          await db.query("UPDATE payments SET status='cobrada' WHERE id=$1", [payment.id]);
        }
        await db.query('UPDATE pms_proofs SET status=$1,reviewed_by=$2,reviewed_at=CURRENT_TIMESTAMP WHERE id=$3', [input.approve ? 'aceptado' : 'rechazado', actor.id, id]);
        await audit(db, actor, 'proof_review', id);
        return { id, status: input.approve ? 'aceptado' : 'rechazado' };
      });
    },
    async task(actor, id, input) {
      requireRole(actor, [...reception, 'housekeeping', 'maintenance']);
      return bookingTransaction(pool, async db => {
        const task = await get(db, 'SELECT * FROM pms_tasks WHERE id=$1', [id]);
        if (!task) fail(404, 'Tarea no encontrada.');
        if (actor.role === 'housekeeping' && task.kind !== 'limpieza' || actor.role === 'maintenance' && task.kind !== 'mantenimiento') fail(403, 'Tarea de otra área.');
        const next = { pendiente: 'en_proceso', en_proceso: 'finalizada' }[task.status];
        if (!next || input.status !== next) fail(409, 'Transición no permitida.');
        await db.query('UPDATE pms_tasks SET status=$1 WHERE id=$2', [next, id]);
        if (next === 'finalizada') await db.query("UPDATE pms_rooms SET condition='lista' WHERE id=$1 AND condition=$2", [task.room_id, task.kind]);
        await audit(db, actor, 'task_update', id);
        return { id, status: next };
      });
    },
    async product(actor, input) {
      requireRole(actor, ['admin', 'manager']);
      const name = text(input.name, 80), category = text(input.category, 50), price = number(input.priceCents, 1, 100000000);
      return bookingTransaction(pool, async db => {
        if (await get(db, 'SELECT id FROM pms_catalog WHERE name=$1', [name])) fail(409, 'Servicio ya existe.');
        return get(db, 'INSERT INTO pms_catalog(name,category,price_cents) VALUES($1,$2,$3) RETURNING *', [name, category, price]);
      });
    },
  };
}

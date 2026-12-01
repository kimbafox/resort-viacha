import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { hashPassword } from '../backend/auth/infrastructure/passwords.js';
import { today, dateText } from '../backend/reservations/domain/rooms.js';

const seed = 'resort-demo-panel-v1';
const one = async (client, sql, args = []) => (await client.query(sql, args)).rows[0];

export async function seedDemoPanel(pool) {
  const hashes = await Promise.all(Array.from({ length: 12 }, () => hashPassword(randomBytes(32).toString('base64url'))));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('resort-viacha-demo-panel'))");
    await client.query("SELECT pg_advisory_xact_lock(hashtext('resort-viacha-booking-write'))");
    const tables = await one(client, `SELECT to_regclass('public.users') AS users,
      to_regclass('public.operations') AS operations, to_regclass('public.staff_audit') AS staff_audit,
      to_regclass('resort_booking.reservations') AS bookings`);
    if (!tables.users || !tables.operations || !tables.staff_audit || !tables.bookings) {
      throw new Error('Primero inicia la aplicación para crear las tablas PostgreSQL.');
    }
    const marker = await one(client, "SELECT COUNT(*)::int AS count FROM public.operations WHERE details->>'seed'=$1", [seed]);
    if (marker.count === 6) {
      await client.query('COMMIT');
      return { created: 0, existing: 6 };
    }
    if (marker.count !== 0) throw new Error('Hay datos de prueba incompletos; no se modificó ninguna fila.');
    await client.query('SET LOCAL search_path TO resort_booking, public');
    const start = today();
    const end = dateText(Date.parse(start + 'T00:00:00Z') + 30 * 86400000);

    for (let index = 1; index <= 6; index++) {
      const number = String(index).padStart(2, '0');
      const emails = [`panel-demo-huesped-${number}@example.invalid`, `panel-demo-personal-${number}@example.invalid`];
      const people = [];
      for (const [offset, role] of ['guest', 'staff'].entries()) {
        const person = await one(client, `INSERT INTO public.users(email,password_hash,name,role,active,department)
          VALUES($1,$2,$3,$4,false,$5) ON CONFLICT DO NOTHING RETURNING id`,
        [emails[offset], hashes[(index - 1) * 2 + offset], `${role === 'guest' ? 'Huésped' : 'Personal'} DEMO ${number}`, role, role === 'staff' ? 'DEMO' : '']);
        if (!person) throw new Error(`El correo ficticio ${emails[offset]} ya existe; no se modificó ninguna fila.`);
        people.push(person.id);
      }
      const [guest, staff] = people;
      const code = `panel-demo-${number}`;
      const publicCatalog = await one(client, `INSERT INTO public.catalog(kind,code,name,details,active)
        VALUES('demo',$1,$2,$3::jsonb,false) RETURNING id`, [code, `Catálogo DEMO ${number}`, JSON.stringify({ seed, number })]);
      const publicReservation = await one(client, `INSERT INTO public.reservations
        (user_id,catalog_id,kind,start_date,end_date,guests,total_cents,status,request_key,details)
        VALUES($1,$2,'demo',$3,$4,2,12000,'confirmada',$5,$6::jsonb) RETURNING id`,
      [guest, publicCatalog.id, start, end, code, JSON.stringify({ seed, number })]);
      const publicPayment = await one(client, `INSERT INTO public.payments(reservation_id,user_id,amount_cents,method,status)
        VALUES($1,$2,12000,'qr','pendiente') RETURNING id`, [publicReservation.id, guest]);
      await client.query(`INSERT INTO public.operations(kind,actor_id,user_id,reservation_id,payment_id,catalog_id,details)
        VALUES('demo',$1,$2,$3,$4,$5,$6::jsonb)`,
      [staff, guest, publicReservation.id, publicPayment.id, publicCatalog.id, JSON.stringify({ seed, number })]);
      await client.query('INSERT INTO public.staff_audit(actor_id,user_id,action) VALUES($1,$1,$2)', [staff, code]);

      const definition = { id: code, name: `Actividad DEMO ${number}`, category: 'DEMO',
        description: 'Actividad ficticia, no disponible para reservas.', image: '/assets/piscina.jpg',
        price: 65, capacity: 6, slots: ['10:00'], enabled: false };
      await client.query('INSERT INTO resort_catalog(kind,id,definition) VALUES($1,$2,$3::jsonb)', ['experience', code, JSON.stringify(definition)]);
      await client.query(`INSERT INTO experience_bookings(user_id,service,day,slot,guests,total,payment_method,request_key)
        VALUES($1,$2,$3,'10:00',1,65,'qr',$4)`, [guest, code, start, code]);

      const reservations = [];
      for (const kind of ['llegada', 'estancia', 'comprobante']) {
        reservations.push(await one(client, `INSERT INTO reservations
          (user_id,room,check_in,check_out,guests,nights,total,payment_method,request_key)
          VALUES($1,'DEMO',$2,$3,2,30,120,'qr',$4) RETURNING id`, [guest, start, end, `${code}-${kind}`]));
      }
      for (const reservation of reservations.slice(0, 2)) {
        const payment = await one(client, "UPDATE payments SET status='cobrada' WHERE kind='habitacion' AND booking_id=$1 RETURNING id", [reservation.id]);
        await client.query("INSERT INTO payment_events(payment_id,actor_id,status,reference) VALUES($1,$2,'cobrada',$3)",
          [payment.id, staff, `${code}-cobro-${reservation.id}`]);
      }
      const pendingPayment = await one(client, "SELECT id FROM payments WHERE kind='habitacion' AND booking_id=$1", [reservations[2].id]);
      await client.query("INSERT INTO pms_proofs(payment_id,user_id,reference) VALUES($1,$2,$3)",
        [pendingPayment.id, guest, `${code}-comprobante`]);

      await client.query("INSERT INTO pms_rooms(number,category,condition) VALUES($1,'DEMO','lista')", [`DEMO-LLEGADA-${number}`]);
      const room = await one(client, "INSERT INTO pms_rooms(number,category,condition) VALUES($1,'DEMO','lista') RETURNING id", [`DEMO-ESTANCIA-${number}`]);
      const product = await one(client, "INSERT INTO pms_catalog(name,category,price_cents) VALUES($1,'DEMO',4500) RETURNING id", [`Consumo DEMO ${number}`]);
      const stay = await one(client, "INSERT INTO pms_stays(reservation_id,room_id,status,actor_id) VALUES($1,$2,'alojado',$3) RETURNING id",
        [reservations[1].id, room.id, staff]);
      await client.query(`INSERT INTO pms_charges(stay_id,product_id,description,quantity,amount_cents,actor_id)
        VALUES($1,$2,$3,2,9000,$4)`, [stay.id, product.id, `Consumo ficticio DEMO ${number}`, staff]);
      await client.query(`INSERT INTO pms_settlements(stay_id,amount_cents,method,reference,actor_id)
        VALUES($1,4500,'qr',$2,$3)`, [stay.id, `${code}-abono`, staff]);
      await client.query(`INSERT INTO pms_stay_proofs(stay_id,user_id,amount_cents,reference)
        VALUES($1,$2,4500,$3)`, [stay.id, guest, `${code}-saldo`]);
      await client.query(`INSERT INTO pms_tasks(room_id,kind,description,actor_id)
        VALUES($1,'mantenimiento',$2,$3)`, [room.id, `Tarea ficticia DEMO ${number}`, staff]);
      await client.query('INSERT INTO pms_audit(actor_id,action,object_id) VALUES($1,$2,$3)', [staff, code, stay.id]);
    }
    await client.query('COMMIT');
    return { created: 6, existing: 0 };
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
    const result = await seedDemoPanel(pool);
    console.log(result.created ? 'Se crearon 6 conjuntos de datos DEMO para el panel.' : 'Los 6 conjuntos DEMO ya se habían creado; no se modificaron.');
    console.log('Los datos son ficticios, aparecen en operaciones y reportes y no representan cobros reales.');
    console.log('Las reservas de ejemplo aparecen durante 30 días. No se modificó la configuración bancaria.');
  } finally {
    await pool.end();
  }
}

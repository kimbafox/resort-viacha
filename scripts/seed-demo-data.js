import { randomBytes } from 'node:crypto';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import pg from 'pg';
import { hashPassword } from '../backend/auth/infrastructure/passwords.js';
import { today, dateText } from '../backend/reservations/domain/rooms.js';

const seed = 'resort-demo-data-v1';
const one = async (client, sql, args = []) => (await client.query(sql, args)).rows[0];
const dayAt = offset => dateText(Date.parse(today() + 'T00:00:00Z') + offset * 86400000);

export async function seedDemoData(pool) {
  const hashes = [];
  for (let index = 0; index < 10; index++) hashes.push(await hashPassword(randomBytes(32).toString('base64url')));
  const client = await pool.connect();
  try {
    await client.query('BEGIN');
    await client.query("SELECT pg_advisory_xact_lock(hashtext('resort-viacha-demo-data'))");
    const tables = await one(client, `SELECT to_regclass('public.users') AS users,
      to_regclass('public.operations') AS operations, to_regclass('public.staff_audit') AS staff_audit,
      to_regclass('resort_booking.reservations') AS bookings`);
    if (!tables.users || !tables.operations || !tables.staff_audit || !tables.bookings) {
      throw new Error('Primero inicia la aplicación para crear las tablas PostgreSQL.');
    }
    const marker = await one(client, "SELECT COUNT(*)::int AS count FROM public.operations WHERE details->>'seed'=$1", [seed]);
    if (marker.count === 5) {
      await client.query('COMMIT');
      return { created: 0, existing: 5 };
    }
    if (marker.count !== 0) throw new Error('Hay datos de prueba incompletos; no se modificó ninguna fila.');
    await client.query('SET LOCAL search_path TO resort_booking, public');

    for (let index = 1; index <= 5; index++) {
      const number = String(index).padStart(2, '0');
      const guestEmail = `demo-huesped-${number}@example.invalid`;
      const staffEmail = `demo-personal-${number}@example.invalid`;
      for (const [email, name, role, hash] of [
        [guestEmail, `Huésped de prueba ${number}`, 'guest', hashes[index - 1]],
        [staffEmail, `Personal de prueba ${number}`, 'staff', hashes[index + 4]],
      ]) {
        await client.query(`INSERT INTO public.users(email,password_hash,name,role,active,department)
          VALUES($1,$2,$3,$4,false,$5) ON CONFLICT DO NOTHING`,
        [email, hash, name, role, role === 'staff' ? 'DEMO' : '']);
      }
      const guest = await one(client, 'SELECT id,role,active FROM public.users WHERE lower(btrim(email))=$1', [guestEmail]);
      const staff = await one(client, 'SELECT id,role,active FROM public.users WHERE lower(btrim(email))=$1', [staffEmail]);
      if (!guest || guest.active || guest.role !== 'guest' || !staff || staff.active || staff.role !== 'staff') {
        throw new Error(`Las cuentas de prueba ${number} ya existen con un estado o rol diferente; no se modificaron.`);
      }

      const start = dayAt(-40 - index * 2);
      const end = dayAt(-39 - index * 2);
      const timestamp = `${start}T12:00:00Z`;
      const endTimestamp = `${end}T12:00:00Z`;
      const roomRef = `DEMO-HAB-${number}`;
      const experienceRef = `DEMO-EXP-${number}`;
      const stayRef = `DEMO-ESTANCIA-${number}`;
      const code = `demo-publico-${number}`;
      const experienceCode = `demo-experiencia-${number}`;

      const publicCatalog = await one(client, `INSERT INTO public.catalog(kind,code,name,details,active)
        VALUES('demo',$1,$2,$3::jsonb,false) RETURNING id`, [code, `Catálogo de prueba ${number}`, JSON.stringify({ seed, number })]);
      const publicReservation = await one(client, `INSERT INTO public.reservations
        (user_id,catalog_id,kind,start_date,end_date,guests,total_cents,status,request_key,details,created_at)
        VALUES($1,$2,'demo',$3,$4,2,12000,'confirmada',$5,$6::jsonb,$7) RETURNING id`,
      [guest.id, publicCatalog.id, start, end, `demo-publico-${number}`, JSON.stringify({ seed, number }), timestamp]);
      const publicPayment = await one(client, `INSERT INTO public.payments(reservation_id,user_id,amount_cents,method,status,created_at)
        VALUES($1,$2,12000,'qr','cobrada',$3) RETURNING id`, [publicReservation.id, guest.id, timestamp]);

      const definition = { id: experienceCode, name: `Experiencia de prueba ${number}`, category: 'DEMO',
        description: 'Dato ficticio de demostración.', image: '/assets/piscina.jpg', price: 65,
        capacity: 6, slots: ['10:00'], enabled: false };
      await client.query('INSERT INTO resort_catalog(kind,id,definition) VALUES($1,$2,$3::jsonb)',
        ['experience', experienceCode, JSON.stringify(definition)]);
      const reservation = await one(client, `INSERT INTO resort_booking.reservations
        (user_id,room,check_in,check_out,guests,nights,total,payment_method,request_key,created_at)
        VALUES($1,'estandar',$2,$3,2,1,120,'qr',$4,$5) RETURNING id`,
      [guest.id, start, end, `demo-reserva-${number}`, timestamp]);
      const experience = await one(client, `INSERT INTO experience_bookings
        (user_id,service,day,slot,guests,total,payment_method,request_key,created_at)
        VALUES($1,$2,$3,'10:00',1,65,'qr',$4,$5) RETURNING id`,
      [guest.id, experienceCode, start, `demo-experiencia-${number}`, timestamp]);
      const roomPayment = await one(client, "UPDATE resort_booking.payments SET status='cobrada' WHERE kind='habitacion' AND booking_id=$1 RETURNING id", [reservation.id]);
      const experiencePayment = await one(client, "UPDATE resort_booking.payments SET status='cobrada' WHERE kind='experiencia' AND booking_id=$1 RETURNING id", [experience.id]);
      await client.query("UPDATE payment_events SET created_at=$1 WHERE payment_id IN ($2,$3) AND status='pendiente'", [timestamp, roomPayment.id, experiencePayment.id]);
      await client.query(`INSERT INTO payment_events(payment_id,actor_id,status,reference,created_at)
        VALUES($1,$2,'cobrada',$3,$4),($5,$2,'cobrada',$6,$4)`,
      [roomPayment.id, staff.id, roomRef, timestamp, experiencePayment.id, experienceRef]);
      await client.query(`INSERT INTO pms_proofs(payment_id,user_id,reference,status,created_at,reviewed_by,reviewed_at)
        VALUES($1,$2,$3,'aceptado',$4,$5,$4)`, [roomPayment.id, guest.id, roomRef, timestamp, staff.id]);

      const room = await one(client, "INSERT INTO pms_rooms(number,category,condition) VALUES($1,'estandar','mantenimiento') RETURNING id", [`DEMO-${number}`]);
      const product = await one(client, "INSERT INTO pms_catalog(name,category,price_cents,enabled) VALUES($1,'DEMO',4500,0) RETURNING id", [`Servicio de prueba ${number}`]);
      const stay = await one(client, `INSERT INTO pms_stays(reservation_id,room_id,status,check_in_at,check_out_at,actor_id)
        VALUES($1,$2,'finalizado',$3,$4,$5) RETURNING id`, [reservation.id, room.id, timestamp, endTimestamp, staff.id]);
      await client.query(`INSERT INTO pms_charges(stay_id,product_id,description,quantity,amount_cents,actor_id,created_at)
        VALUES($1,$2,$3,1,4500,$4,$5)`, [stay.id, product.id, `DEMO consumo ${number}`, staff.id, timestamp]);
      await client.query(`INSERT INTO pms_settlements(stay_id,amount_cents,method,reference,actor_id,created_at)
        VALUES($1,4500,'qr',$2,$3,$4)`, [stay.id, stayRef, staff.id, timestamp]);
      await client.query(`INSERT INTO pms_stay_proofs(stay_id,user_id,amount_cents,reference,status,created_at,reviewed_by)
        VALUES($1,$2,4500,$3,'aceptado',$4,$5)`, [stay.id, guest.id, stayRef, timestamp, staff.id]);
      await client.query(`INSERT INTO pms_tasks(room_id,kind,description,status,actor_id,created_at)
        VALUES($1,'mantenimiento',$2,'finalizada',$3,$4)`, [room.id, `DEMO tarea ${number}`, staff.id, timestamp]);
      await client.query('INSERT INTO pms_audit(actor_id,action,object_id,created_at) VALUES($1,$2,$3,$4)',
        [staff.id, `demo-estancia-${number}`, stay.id, timestamp]);
      await client.query('INSERT INTO public.staff_audit(actor_id,user_id,action,created_at) VALUES($1,$2,$3,$4)',
        [staff.id, staff.id, `demo-personal-${number}`, timestamp]);
      await client.query(`INSERT INTO public.operations(kind,actor_id,user_id,reservation_id,payment_id,catalog_id,details,created_at)
        VALUES('demo',$1,$2,$3,$4,$5,$6::jsonb,$7)`,
      [staff.id, guest.id, publicReservation.id, publicPayment.id, publicCatalog.id, JSON.stringify({ seed, number }), timestamp]);
    }
    await client.query('COMMIT');
    return { created: 5, existing: 0 };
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
    const result = await seedDemoData(pool);
    if (result.created) console.log('Se crearon 5 conjuntos de datos ficticios en las tablas operativas.');
    else console.log('Los datos ficticios ya existen; no se modificaron.');
    console.log('No se modificaron las claves ni la configuración única de pagos.');
  } finally {
    await pool.end();
  }
}

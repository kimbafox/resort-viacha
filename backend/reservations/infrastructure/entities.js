import { sqliteTable, integer, text, unique } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const reservations = sqliteTable('reservations', {
  id:integer('id').primaryKey({autoIncrement:true}),user_id:integer('user_id').notNull(),
  room:text('room').notNull(),check_in:text('check_in').notNull(),check_out:text('check_out').notNull(),
  guests:integer('guests').notNull(),nights:integer('nights').notNull(),total:integer('total').notNull(),
  payment_method:text('payment_method').notNull(),status:text('status').notNull().default('confirmada'),
  created_at:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),request_key:text('request_key'),
},t=>[unique().on(t.user_id,t.request_key)]);

export const payments = sqliteTable('payments', {
  id:integer('id').primaryKey({autoIncrement:true}),kind:text('kind').notNull(),booking_id:integer('booking_id').notNull(),
  user_id:integer('user_id').notNull(),amount:integer('amount').notNull(),method:text('method').notNull(),status:text('status').notNull(),
},t=>[unique().on(t.kind,t.booking_id)]);

export const experienceBookings=sqliteTable('experience_bookings',{
  id:integer('id').primaryKey({autoIncrement:true}),user_id:integer('user_id').notNull(),
  service:text('service').notNull(),day:text('day').notNull(),slot:text('slot').notNull(),
  guests:integer('guests').notNull(),total:integer('total').notNull(),payment_method:text('payment_method').notNull(),
  status:text('status').notNull().default('confirmada'),created_at:text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
  request_key:text('request_key'),
},t=>[unique().on(t.user_id,t.request_key)]);

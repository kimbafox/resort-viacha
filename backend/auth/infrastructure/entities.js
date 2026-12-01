import { sqliteTable, integer, text } from 'drizzle-orm/sqlite-core';
import { sql } from 'drizzle-orm';

export const users = sqliteTable('users', {
  id: integer('id').primaryKey({autoIncrement:true}),
  email: text('email').notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  name: text('name').notNull().default(''),
  description: text('description').notNull().default(''),
  profileImage: text('profile_image').notNull().default('/assets/logo.png'),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});
export const userFields = {id:users.id,email:users.email,name:users.name,description:users.description,profileImage:users.profileImage,createdAt:users.createdAt};
export const staffMembers = sqliteTable('staff_members', {
  userId: integer('user_id').primaryKey().references(()=>users.id),
  role: text('role').notNull(),
  active: integer('active').notNull().default(1),
  department: text('department').notNull().default(''),
  createdAt: text('created_at').notNull().default(sql`CURRENT_TIMESTAMP`),
});

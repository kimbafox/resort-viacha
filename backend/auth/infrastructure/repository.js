import { drizzle } from 'drizzle-orm/better-sqlite3';
import { eq } from 'drizzle-orm';
import { users, userFields } from './entities.js';

export function userRepository(db) {
  const orm = drizzle(db);
  return {
    find: id => orm.select(userFields).from(users).where(eq(users.id,id)).get(),
    byEmail: email => orm.select({...userFields,passwordHash:users.passwordHash}).from(users).where(eq(users.email,email)).get(),
    create(email,passwordHash) {
      return orm.insert(users).values({email,passwordHash}).onConflictDoNothing({target:users.email}).returning(userFields).get() ?? null;
    },
    update(id,fields) {
      return orm.update(users).set(fields).where(eq(users.id,id)).returning(userFields).get();
    },
  };
}

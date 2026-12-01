# Modelo de datos e integridad

## Cuentas

~~~mermaid
erDiagram
 USERS ||--o| STAFF_MEMBERS : "asigna rol"
 USERS ||--o{ STAFF_AUDIT : "referencia lógica"
 USERS {
   int id PK
   text email UK
   text password_hash
   text name
 }
 STAFF_MEMBERS {
   int user_id PK,FK
   text role
   int active
   text department
 }
 STAFF_AUDIT {
   int id PK
   int actor_id
   int user_id
   text action
 }
~~~

## Reservas y PMS

~~~mermaid
erDiagram
 RESERVATIONS ||--o| PMS_STAYS : "genera estancia"
 PMS_ROOMS ||--o{ PMS_STAYS : "asigna habitación"
 PMS_STAYS ||--o{ PMS_CHARGES : "acumula"
 PMS_CATALOG ||--o{ PMS_CHARGES : "producto"
 PMS_STAYS ||--o{ PMS_SETTLEMENTS : "cobra"
 PMS_STAYS ||--o{ PMS_STAY_PROOFS : "referencia QR"
 PMS_ROOMS ||--o{ PMS_TASKS : "requiere"
 PAYMENTS ||--o{ PAYMENT_EVENTS : "registra"
 PAYMENTS ||--o{ PMS_PROOFS : "comprueba"
 RESERVATIONS ||--o| PAYMENTS : "relación lógica por kind"
 EXPERIENCE_BOOKINGS ||--o| PAYMENTS : "relación lógica por kind"
~~~

Tablas auxiliares: resort_catalog (definiciones públicas), pms_payment_settings (datos de QR), pms_audit, schema_migrations de ambos servicios.

## Demostrar con datos sintéticos

Ejecutar npm run db:demo. El script registra un huésped y una reserva mediante HTTP real, crea archivos independientes dentro de data/demo/ y muestra tablas, conteos, claves foráneas e integridad. Exporta el DDL en los archivos .sqlite.sql; nunca utiliza la base de producción. Abrir los .sqlite con DB Browser for SQLite o cualquier visor SQLite y revisar el esquema. No mostrar datos personales o hashes reales durante la defensa.

## Migraciones

- backend/migrate.js: migra el respaldo original de una base a dos, preserva IDs y hashes.
- backend/reservations/infrastructure/room-migration.js: actualiza categorías antiguas.
- operations-schema.js y pms-schema.js: DDL aditivo, índices, triggers y DML de inicialización.
- backend/auth/application/staff.js: incorpora roles y auditoría sin cambiar cuentas existentes.
- backend/shared/database.js: registra la versión aplicada en schema_migrations.
- test/api.test.js y test/pms.test.js: verifican migración sobre copia, datos preservados y restricciones.

Antes de producción: detener escrituras, usar una copia SQLite consistente (por ejemplo VACUUM INTO desde la conexión autorizada), comprobar la copia y migrar en un entorno separado. Mantener el respaldo para recuperación. No borrar volúmenes existentes.

## Esquema PostgreSQL preparado

`db.js` define cinco tablas con IDs numéricos: usuarios, catálogo, reservas, pagos y operaciones. La tabla de operaciones contiene datos JSON para los distintos movimientos del PMS; las reservas y pagos usan claves foráneas. El correo se restringe mediante un índice único normalizado. Los importes se expresan en centavos.

`npm run db:sync` y `connectDatabase()` crean o amplían el esquema en una transacción. Los tipos incompatibles, datos que incumplan restricciones o cambios que no se puedan aplicar cancelan la sincronización. No se eliminan registros ni tablas adicionales. Las pruebas PostgreSQL se pueden ejecutar con `PG_TEST_DATABASE_URL` apuntando a un servidor de pruebas: crean y eliminan una base temporal, por lo que la cuenta necesita permiso `CREATEDB`.

El esquema es preparatorio: los servicios existentes siguen leyendo y escribiendo SQLite. No existe todavía una migración de sus datos a estas cinco tablas ni adaptación de sus repositorios para PostgreSQL.

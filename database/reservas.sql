PRAGMA foreign_keys=ON;

CREATE TABLE experience_bookings (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL CHECK (user_id > 0),
    service TEXT NOT NULL,
    day TEXT NOT NULL,
    slot TEXT NOT NULL,
    guests INTEGER NOT NULL CHECK (guests BETWEEN 1 AND 6),
    total INTEGER NOT NULL CHECK (total > 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('qr', 'efectivo')),
    status TEXT NOT NULL DEFAULT 'confirmada' CHECK (status IN ('confirmada', 'cancelada')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    request_key TEXT,
    UNIQUE (user_id, request_key)
  );

CREATE TABLE payment_events (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    payment_id INTEGER NOT NULL REFERENCES payments(id),
    actor_id INTEGER NOT NULL,
    status TEXT NOT NULL,
    reference TEXT,
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
  );

CREATE TABLE payments (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    kind TEXT NOT NULL CHECK (kind IN ('habitacion', 'experiencia')),
    booking_id INTEGER NOT NULL,
    user_id INTEGER NOT NULL,
    amount INTEGER NOT NULL CHECK (amount >= 0),
    method TEXT NOT NULL,
    status TEXT NOT NULL CHECK (status IN ('pendiente', 'cobrada', 'anulada', 'reembolso_pendiente', 'reembolsada', 'historica')),
    UNIQUE (kind, booking_id)
  );

CREATE TABLE pms_audit(
        id INTEGER PRIMARY KEY, actor_id INTEGER NOT NULL, action TEXT NOT NULL, object_id INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

CREATE TABLE pms_catalog(
        id INTEGER PRIMARY KEY, name TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
        price_cents INTEGER NOT NULL CHECK(price_cents>0), enabled INTEGER NOT NULL DEFAULT 1 CHECK(enabled IN(0,1))
      );

CREATE TABLE pms_charges(
        id INTEGER PRIMARY KEY, stay_id INTEGER NOT NULL REFERENCES pms_stays(id),
        product_id INTEGER NOT NULL REFERENCES pms_catalog(id), description TEXT NOT NULL,
        quantity INTEGER NOT NULL CHECK(quantity>0), amount_cents INTEGER NOT NULL CHECK(amount_cents>0),
        actor_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

CREATE TABLE pms_payment_settings(
        id INTEGER PRIMARY KEY CHECK(id=1), beneficiary TEXT NOT NULL DEFAULT '',
        instructions TEXT NOT NULL DEFAULT '', qr_image TEXT NOT NULL DEFAULT ''
      );

CREATE TABLE pms_proofs(
        id INTEGER PRIMARY KEY, payment_id INTEGER NOT NULL REFERENCES payments(id),
        user_id INTEGER NOT NULL, reference TEXT NOT NULL COLLATE NOCASE UNIQUE,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN('pendiente','aceptado','rechazado')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_by INTEGER, reviewed_at TEXT
      );

CREATE TABLE pms_rooms(
        id INTEGER PRIMARY KEY, number TEXT NOT NULL UNIQUE, category TEXT NOT NULL,
        condition TEXT NOT NULL DEFAULT 'lista' CHECK(condition IN ('lista','limpieza','mantenimiento'))
      );

CREATE TABLE pms_settlements(
        id INTEGER PRIMARY KEY, stay_id INTEGER NOT NULL REFERENCES pms_stays(id),
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0), method TEXT NOT NULL CHECK(method IN('efectivo','qr','tarjeta')),
        reference TEXT NOT NULL COLLATE NOCASE UNIQUE, actor_id INTEGER NOT NULL,
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

CREATE TABLE pms_stay_proofs(
        id INTEGER PRIMARY KEY, stay_id INTEGER NOT NULL REFERENCES pms_stays(id), user_id INTEGER NOT NULL,
        amount_cents INTEGER NOT NULL CHECK(amount_cents>0), reference TEXT NOT NULL COLLATE NOCASE UNIQUE,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN('pendiente','aceptado','rechazado')),
        created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, reviewed_by INTEGER
      );

CREATE TABLE pms_stays(
        id INTEGER PRIMARY KEY, reservation_id INTEGER NOT NULL UNIQUE REFERENCES reservations(id),
        room_id INTEGER NOT NULL REFERENCES pms_rooms(id), status TEXT NOT NULL CHECK(status IN ('alojado','finalizado')),
        check_in_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP, check_out_at TEXT, actor_id INTEGER NOT NULL
      );

CREATE TABLE pms_tasks(
        id INTEGER PRIMARY KEY, room_id INTEGER NOT NULL REFERENCES pms_rooms(id),
        kind TEXT NOT NULL CHECK(kind IN('limpieza','mantenimiento')), description TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'pendiente' CHECK(status IN('pendiente','en_proceso','finalizada')),
        actor_id INTEGER NOT NULL, created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP
      );

CREATE TABLE reservations (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    user_id INTEGER NOT NULL CHECK (user_id > 0),
    room TEXT NOT NULL,
    check_in TEXT NOT NULL,
    check_out TEXT NOT NULL CHECK (check_out > check_in),
    guests INTEGER NOT NULL CHECK (guests BETWEEN 1 AND 6),
    nights INTEGER NOT NULL CHECK (nights BETWEEN 1 AND 30),
    total INTEGER NOT NULL CHECK (total >= 0),
    payment_method TEXT NOT NULL CHECK (payment_method IN ('tarjeta', 'qr', 'efectivo')),
    status TEXT NOT NULL DEFAULT 'confirmada' CHECK (status IN ('confirmada', 'cancelada')),
    created_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP,
    request_key TEXT,
    UNIQUE (user_id, request_key)
  );

CREATE TABLE resort_catalog(kind TEXT NOT NULL,id TEXT NOT NULL,definition TEXT NOT NULL,PRIMARY KEY(kind,id));

CREATE TABLE schema_migrations(version TEXT PRIMARY KEY, description TEXT NOT NULL, applied_at TEXT NOT NULL DEFAULT CURRENT_TIMESTAMP);

CREATE INDEX experience_capacity ON experience_bookings(service, day, slot, status);

CREATE INDEX experience_owner ON experience_bookings(user_id, id);

CREATE UNIQUE INDEX payment_reference ON payment_events(lower(reference)) WHERE reference IS NOT NULL;

CREATE INDEX payments_owner ON payments(user_id, id);

CREATE UNIQUE INDEX pms_active_room ON pms_stays(room_id) WHERE status='alojado';

CREATE UNIQUE INDEX pms_one_proof ON pms_proofs(payment_id) WHERE status='pendiente';

CREATE UNIQUE INDEX pms_stay_proof_pending ON pms_stay_proofs(stay_id) WHERE status='pendiente';

CREATE INDEX reservations_owner ON reservations(user_id, id);

CREATE INDEX reservations_stock ON reservations(room, status, check_out, check_in);

CREATE TRIGGER cancel_experience_bookings AFTER UPDATE OF status ON experience_bookings
      WHEN OLD.status = 'confirmada' AND NEW.status = 'cancelada' BEGIN
        INSERT INTO payment_events(payment_id, actor_id, status)
          SELECT id, NEW.user_id, CASE status WHEN 'cobrada' THEN 'reembolso_pendiente' ELSE 'anulada' END
          FROM payments WHERE kind = 'experiencia' AND booking_id = NEW.id AND status IN ('pendiente','cobrada');
        UPDATE payments SET status = CASE status WHEN 'cobrada' THEN 'reembolso_pendiente' ELSE 'anulada' END
          WHERE kind = 'experiencia' AND booking_id = NEW.id AND status IN ('pendiente','cobrada');
      END;

CREATE TRIGGER cancel_reservations AFTER UPDATE OF status ON reservations
      WHEN OLD.status = 'confirmada' AND NEW.status = 'cancelada' BEGIN
        INSERT INTO payment_events(payment_id, actor_id, status)
          SELECT id, NEW.user_id, CASE status WHEN 'cobrada' THEN 'reembolso_pendiente' ELSE 'anulada' END
          FROM payments WHERE kind = 'habitacion' AND booking_id = NEW.id AND status IN ('pendiente','cobrada');
        UPDATE payments SET status = CASE status WHEN 'cobrada' THEN 'reembolso_pendiente' ELSE 'anulada' END
          WHERE kind = 'habitacion' AND booking_id = NEW.id AND status IN ('pendiente','cobrada');
      END;

CREATE TRIGGER new_experience_payment AFTER INSERT ON experience_bookings BEGIN
    INSERT INTO payments(kind, booking_id, user_id, amount, method, status)
      VALUES ('experiencia', NEW.id, NEW.user_id, NEW.total, NEW.payment_method, 'pendiente');
    INSERT INTO payment_events(payment_id, actor_id, status) VALUES (last_insert_rowid(), NEW.user_id, 'pendiente');
  END;

CREATE TRIGGER new_room_payment AFTER INSERT ON reservations BEGIN
    INSERT INTO payments(kind, booking_id, user_id, amount, method, status)
      VALUES ('habitacion', NEW.id, NEW.user_id, NEW.total, NEW.payment_method, 'pendiente');
    INSERT INTO payment_events(payment_id, actor_id, status) VALUES (last_insert_rowid(), NEW.user_id, 'pendiente');
  END;

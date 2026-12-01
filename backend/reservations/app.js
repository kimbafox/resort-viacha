import { openDatabase, recordMigration } from '../shared/database.js';
import { api } from '../shared/http.js';
import {reservationsController} from './presentation/controller.js';
import { tokens } from '../shared/token.js';
import { roomBookings } from './application/room-bookings.js';
import { reservationRepository } from './infrastructure/room-repository.js';
import { reservationsSchema } from './infrastructure/schema.js';
import { spec } from './presentation/spec.js';
import { operations } from './application/operations.js';
import { operationsRepository } from './infrastructure/operations-repository.js';
import { expandRooms } from './infrastructure/room-migration.js';
import { installOperations } from './infrastructure/operations-schema.js';
import { historyPdf } from './infrastructure/report-pdf.js';
import { historyExcel } from './infrastructure/report-excel.js';
import { operationsRoutes } from './presentation/operations-routes.js';
import { installPms } from './infrastructure/pms-schema.js';
import { pms } from './application/pms.js';
import { pmsRoutes } from './presentation/pms-routes.js';
import { resortCatalog } from './infrastructure/resort-catalog.js';

export function reservationsService({ path, secret }) {
  const jwt = tokens(secret);
  const db = openDatabase(path, reservationsSchema);
  expandRooms(db);
  installOperations(db);
  installPms(db);
  const catalog = resortCatalog(db);
  recordMigration(db,'booking-004','Reservas, pagos, catálogo y PMS');
  const pmsApi = pmsRoutes(pms(db), jwt);
  const service = roomBookings(reservationRepository(db),catalog);
  const extra = operationsRoutes(operations(operationsRepository(db),catalog), jwt, historyPdf, historyExcel);
  return api({ db, route:reservationsController({db,jwt,catalog,service,pmsApi,extra}), spec, prefix: '/api/booking' });
}


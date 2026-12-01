-- Datos de demostración únicamente. Ejecutar sobre una BD de reservas nueva,
-- después de inicializar catálogo y esquema por el servicio.
INSERT OR IGNORE INTO pms_catalog(name,category,price_cents)
VALUES ('Actividad de demostración','Experiencia',5000);
-- Las cuentas y reservas de ejemplo se generan con npm run db:demo,
-- pasando por el flujo real de registro y reserva.

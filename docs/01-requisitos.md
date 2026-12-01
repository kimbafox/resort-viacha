# Requerimientos y criterios de aceptación

## Diagnóstico

| ID | Problema / causa | Consecuencia | Corrección y evidencia |
|---|---|---|---|
| D1 | Reservas manuales o cupo sin consistencia | Doble reserva | Transacción SQLite y prueba de concurrencia |
| D2 | Cobro manual sin estado verificable | Confusión del huésped | Estado pendiente, comprobante, revisión y confirmación |
| D3 | Contratos HTTP implícitos | Errores y difícil defensa | DTO, Express, OpenAPI y Problem Details |
| D4 | Persistencia dispersa | Difícil demostrar integridad | ORM en repositorios, DDL, ER, migraciones e inspección |
| D5 | Evidencia técnica incompleta | Cobertura no demostrada | Pruebas unitarias, HTTP real, cobertura y CI |
| D6 | Documentación de procesos insuficiente | Operaciones ambiguas | C4, requisitos, roles y guion de demostración |

## Ishikawa: causas de gestión difícil

~~~mermaid
flowchart LR
 A["Métodos: reservas y cobros manuales"] --> P["Gestión del resort difícil de verificar"]
 B["Personas: roles y permisos poco claros"] --> P
 C["Datos: duplicación e integridad"] --> P
 D["Tecnología: contratos y persistencia"] --> P
 E["Medición: cobertura y latencia"] --> P
 F["Documentación: procesos y despliegue"] --> P
~~~

## Requerimientos funcionales y trazabilidad

| RF | Historia de usuario | Aceptación / evidencia |
|---|---|---|
| RF01 | Como huésped quiero crear cuenta e iniciar sesión | HU01; api.test y unit.test |
| RF02 | Como huésped quiero reservar con disponibilidad y tarifa real | HU02; api.test |
| RF03 | Como huésped quiero contratar una experiencia por turno | HU03; api.test |
| RF04 | Como huésped quiero registrar referencia QR y saber si fue verificada | HU04; pms.test y api.test |
| RF05 | Como recepcionista quiero registrar llegada y asignar cuarto | HU05; pms.test y api.test |
| RF06 | Como personal de servicios quiero cargar consumos al folio | HU06; pms.test y api.test |
| RF07 | Como recepción quiero cobrar el saldo y cerrar estancia | HU07; pms.test y api.test |
| RF08 | Como limpieza quiero actualizar tareas y liberar cuarto | HU08; pms.test y api.test |
| RF09 | Como administrador quiero gestionar empleados y roles | HU09; api.test y pms.test |
| RF10 | Como gerente quiero consultar historial y PDF | HU10; api.test |
| RF11 | Como administrador quiero cambiar tarifas y experiencias | HU11; api.test |
| RF12 | Como huésped quiero consultar mis reservas, pagos y cancelaciones | HU12; api.test |

## Requerimientos no funcionales

| RNF | Criterio cuantitativo | Método |
|---|---|---|
| RNF01 Rendimiento | p95 <200 ms para consultas representativas de catálogo, disponibilidad, experiencias y salud con 10 concurrentes | npm run benchmark; entorno local controlado, no extrapolar a Internet |
| RNF02 Concurrencia | 4 solicitudes para 3 habitaciones disponibles: 3 aceptadas y una rechazada; reintento idempotente | api.test.js |
| RNF03 Calidad | >70 % líneas, ramas y funciones de backend | npm run test:coverage; falla si no alcanza 71 % |
| RNF04 Seguridad | JWT HS256, identidad validada, roles, propiedad, límites de cuerpo y tasa de autenticación | token.js; accounts.js; pruebas |
| RNF05 Integridad | SQLite foreign_key_check sin incidencias e integrity_check ok | npm run db:demo |
| RNF06 Despliegue | Tres servicios, red bridge, healthchecks, persistencia y compilación reproducible | docker compose up --build -d; CI |
| RNF07 Mantenibilidad | Controladores, DTO, servicios y repositorios separados; CI obligatoria para revisión | C4, estructura y PR |
| RNF08 Usabilidad | Interfaz responsive; cada rol tiene tareas y textos comprensibles | Demo funcional, revisión visual |
| RNF09 Recuperación | Respaldo consistente antes de producción; migración sobre copia y conservación de IDs | migrate.js y pms.test.js |

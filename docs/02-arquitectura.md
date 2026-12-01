# Arquitectura C4 y SOLID

## Nivel 1: Contexto

~~~mermaid
flowchart TB
 H["Huésped"] --> S["Paradise Resort Viacha · Sistema PMS"]
 R["Recepción, servicios, limpieza y mantenimiento"] --> S
 A["Administración, gerencia y finanzas"] --> S
 S --> M["OpenStreetMap / OSRM · cartografía"]
 S --> Q["Banco externo · transferencia manual"]
~~~

El sistema registra referencias y verificaciones manuales: no realiza transacciones bancarias ni almacena números de tarjeta. La cartografía es externa.

## Nivel 2: Contenedores

~~~mermaid
flowchart TB
 U["Navegador · React"] --> F["faithful-heart · Node / frontend"]
 F --> A["valiant-presence · Express API cuentas"]
 F --> R["pretty-wonder · Express API reservas"]
 A --> DA[("SQLite · auth.sqlite")]
 R --> DR[("SQLite · reservas.sqlite")]
 A -. "JWT firmado · mismo emisor y audiencia" .-> R
~~~

HTTPS termina en Railway. El frontend sirve la SPA y hace proxy de API en el mismo origen. Los servicios de cuentas y reservas tienen almacenamiento e instalación de tablas propios.

## Capas

~~~mermaid
flowchart TB
 P["Presentación · controllers, DTO, OpenAPI"] --> S["Aplicación · servicios y casos de uso"]
 S --> D["Dominio · reglas de reservas / credenciales"]
 S --> I["Infraestructura · repositorios, mapas ORM, PDF"]
 I --> DB[("SQLite")]
~~~

Ejemplos de principios:

| Principio | Código de evidencia |
|---|---|
| SRP | accountsController valida solicitudes; accounts gestiona casos de uso; userRepository persiste |
| DIP | accounts(users,passwords) recibe dependencias; roomBookings(repository,catalog) no crea la BD |
| OCP | El catálogo se configura sin modificar el controlador de reservas |
| ISP | Los servicios de aplicación exponen operaciones específicas por ámbito |

Las pruebas unitarias sustituyen las dependencias de cuentas y reservas. El código no usa NestJS: Express es el framework HTTP elegido.

## Decisión de persistencia

SQLite por servicio, con el driver better-sqlite3 y Drizzle ORM para las entidades y operaciones fundamentales de usuarios, habitaciones, experiencias y pagos. SQL parametrizado se conserva en joins, agregaciones, migraciones, triggers y operaciones transaccionales PMS. No hay un FK físico entre las dos bases: el identificador de huésped llega desde un JWT validado. Las relaciones locales sí se aplican con PRAGMA foreign_keys=ON.

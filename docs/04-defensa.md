# Defensa de Ingeniería · Paradise Resort Viacha

## Matriz de la rúbrica UCB

| Categoría | Evidencia |
|---|---|
| 1. Requerimientos (10) | 01-requisitos.md, requisitos.feature, benchmark |
| 2. Arquitectura y C4 (15) | 02-arquitectura.md, SRP y DIP en servicios y unit.test |
| 3. Backend (20) | Express, presentation/controller.js, presentation/dto.js, shared/dto.js, shared/problem.js, OpenAPI |
| 4. Persistencia (15) | Drizzle ORM, infrastructure/entities.js y repositorios, 03-datos.md, migraciones, SQL y db:demo |
| 5. Contenedores y nube (15) | Dockerfile y Dockerfile.backend multi stage, Compose bridge y salud; Railway existente (verificar con docente si exige AWS/Render específicamente) |
| 6. Seguridad, SQA y CI/CD (15) | JWT, roles/propiedad, límites, CORS, hash, pruebas y cobertura; workflow |
| 7. Documentación y Git Flow (10) | Repo público, README, OpenAPI, rama feature y revisión; video de demostración de 5:40 entregado por separado |

## Guion de demostración de 8 minutos

1. 0:00–0:50: enseñar web y problema del resort; requisitos y Gherkin.
2. 0:50–1:40: C4 y capas; mostrar accountsController, accounts y userRepository.
3. 1:40–2:40: abrir Swagger de cuentas, registrar huésped de prueba, iniciar sesión; explicar emisión y vencimiento del JWT sin mostrar claves de producción.
4. 2:40–3:40: abrir Swagger de reservas, consultar catálogo y reservar; mostrar comprobante pendiente, aprobación desde panel de recepción.
5. 3:40–4:40: ejecutar npm run db:demo; abrir SQLite de demostración y explicar ER, PK/FK, migración y ORM.
6. 4:40–5:40: mostrar folio, cargo por servicio, saldo y salida; personal de limpieza.
7. 5:40–6:40: ejecutar npm run test:unit y npm run test:coverage; mostrar resultados.
8. 6:40–7:30: ejecutar npm run benchmark y docker compose ps; mostrar health y red bridge.
9. 7:30–8:00: mostrar GitHub Actions, PR y los archivos de entrega.

Se entregó aparte Paradise_Resort_Demostracion_Tecnica.mp4 (5:40, 17 escenas). Capturas del sistema local funcionando y subtítulos; sin narración de voz. El guion sirve además para una defensa oral en vivo.

## Seguridad (explicación para exposición)

El JWT se firma y valida con jsonwebtoken, HS256, emisor, audiencia y duración máxima de 2 horas. La clave proviene de variables de entorno. El backend verifica la propiedad de reservas y folios y restringe operaciones por rol; las contraseñas usan hash scrypt con sal y compatibilidad bcrypt. Se controla el ritmo de autenticación, el contenido JSON, los DTO y la lista de orígenes CORS. La API publica errores application/problem+json. Las consultas ORM y SQL usan parámetros. La revocación interservicio inmediata y MFA son mejoras pendientes: los JWT de reservas tienen vigencia limitada, y los permisos de cuentas verifican el estado actual en su propio servicio.

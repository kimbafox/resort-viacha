# Evidencia de validación · 30 de noviembre de 2026

Revisión: commit 2d8f4bf2c35d8bb1ec8aa3e2386a40041e5c25fb.

- [Pull Request de entrega](https://github.com/Fernandoflo14/resort-viacha-react/pull/1)
- [Ejecución exitosa de GitHub Actions](https://github.com/Fernandoflo14/resort-viacha-react/actions/runs/46430194603)

## Resultados medidos localmente

| Medición | Resultado |
|---|---:|
| Pruebas unitarias | 10 aprobadas |
| Pruebas de integración y PMS | 14 aprobadas |
| Total | 24 aprobadas, 0 fallidas, 0 omitidas |
| Cobertura de líneas, backend cargado | 96,54 % |
| Cobertura de ramas | 82,67 % |
| Cobertura de funciones | 93,73 % |
| Latencia p95 en benchmark local de consultas | 9,84 ms |
| Solicitudes y concurrencia de la medición | 50, tandas de 10 |
| Integridad SQLite sintética | ok en ambas bases |
| Incidencias de FK | 0 en ambas bases |

El benchmark mide consultas representativas en un entorno aislado, no rendimiento de producción. La cobertura se calcula con el ejecutor de pruebas de Node sobre módulos backend cargados; no representa cobertura del navegador ni afirma que cada módulo tenga 70%.

## Pipeline

GitHub Actions completó instalación npm ci, pruebas unitarias, cobertura de backend, build React, benchmark, validación de Compose, construcción y puesta en marcha de los tres contenedores, solicitud de salud al frontend y limpieza del entorno aislado.

## Video

Archivo entregado por separado: Paradise_Resort_Demostracion_Tecnica.mp4, 5:40. Recorrido de 17 escenas con capturas reales del sistema local, subtítulos y resultados de una nueva ejecución de pruebas. Incluye reserva, pago, recepción, estancia, consumos, salida, limpieza, Swagger, JWT, base de datos y arquitectura. No contiene credenciales reales ni datos de producción.

## Pendiente de producción

Se preservó la rama main y el despliegue activo. La rama feature/entrega-ingenieria-ucb debe revisarse, realizar respaldo consistente de producción y desplegar con autorización. Railway es el proveedor existente; se debe confirmar con el docente si exige específicamente AWS o Render.

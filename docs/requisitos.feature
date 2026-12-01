# language: es
Característica: Operación del resort
  Escenario: HU01 Crear cuenta e iniciar sesión
    Dado un correo nuevo y contraseña válida
    Cuando el huésped se registra e inicia sesión
    Entonces obtiene una sesión de huésped y su perfil

  Escenario: HU02 Reserva sin sobreocupación
    Dado un tipo de habitación con tres plazas disponibles
    Cuando cuatro solicitudes válidas llegan para las mismas fechas
    Entonces se aceptan tres y la cuarta obtiene conflicto

  Escenario: HU03 Reservar experiencia
    Dado un horario con capacidad limitada
    Cuando un huésped elige un turno disponible
    Entonces se reserva el cupo y se calcula la tarifa en el servidor

  Escenario: HU04 Verificar un pago
    Dado una reserva pendiente y transferencia de demostración
    Cuando recepción verifica la referencia bancaria
    Entonces la reserva aparece confirmada

  Escenario: HU05 Registrar llegada
    Dado una reserva pagada de hoy y cuarto preparado
    Cuando recepción registra el check-in
    Entonces existe una estancia activa con una habitación asignada

  Escenario: HU06 Cargar consumo
    Dado una estancia activa y un servicio del catálogo
    Cuando el personal registra dos unidades
    Entonces el folio muestra el cargo y el saldo

  Escenario: HU07 Finalizar estancia
    Dado una estancia con saldo pendiente
    Cuando recepción cobra el saldo y finaliza
    Entonces la estancia queda cerrada

  Escenario: HU08 Preparar habitación
    Dado una estancia cerrada con tarea de limpieza
    Cuando limpieza inicia y termina la tarea
    Entonces la habitación vuelve a estado lista

  Escenario: HU09 Administrar empleados
    Dado una cuenta de administración
    Cuando crea un empleado y actualiza su rol
    Entonces el directorio refleja el nuevo puesto

  Escenario: HU10 Consultar informes
    Dado un gerente autorizado y un rango de fechas
    Cuando consulta el historial
    Entonces puede solicitar un reporte PDF

  Escenario: HU11 Cambiar tarifa
    Dado una categoría publicada y un administrador
    Cuando actualiza su precio
    Entonces las solicitudes futuras usan la nueva tarifa

  Escenario: HU12 Gestionar mis reservas
    Dado una cuenta con una reserva futura
    Cuando consulta sus reservas y solicita cancelar
    Entonces el estado de su reserva se actualiza

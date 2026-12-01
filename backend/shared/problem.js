import { ApplicationError } from './application-error.js';
const titles = {400:'Solicitud invalida',401:'Autenticacion requerida',403:'Acceso denegado',404:'No encontrado',409:'Conflicto',413:'Contenido demasiado grande',415:'Formato no admitido',429:'Demasiadas solicitudes',500:'Error interno'};
export function problemDetails(error, path) {
  const status = error instanceof ApplicationError ? error.status : 500;
  const detail = status === 500 ? 'No se pudo completar la operación.' : error.message;
  return {type:'about:blank', title:titles[status] || 'Error', status, detail, instance:path, success:false, message:detail};
}

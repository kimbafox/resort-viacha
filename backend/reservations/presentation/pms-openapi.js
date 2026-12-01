import {object,ok,operation,integer,string,array,pathParam} from '../../shared/openapi.js';
const id=pathParam('id',integer({minimum:1}));
const ref=string({minLength:1,maxLength:60});
const positive=integer({minimum:1});
const review=object({approve:{type:'boolean'}});
const paymentSettings=object({beneficiary:string({maxLength:100}),instructions:string({maxLength:500}),qrImage:string({maxLength:260000})},['beneficiary','instructions']);
const offer=object({kind:string({enum:['room','experience']}),id:string(),name:string(),price:positive,enabled:{type:'boolean'},capacity:positive,slots:array(string()),image:string(),description:string(),category:string(),stock:positive},['kind','id','name','price','enabled']);
const op=(summary,input,parameters,status=200)=>operation(summary,{auth:true,input,parameters,status,output:ok({data:{type:'object',additionalProperties:true}}),errors:[[400,'Datos inválidos'],[404,'No encontrado'],[409,'Conflicto']]});
export const pmsPaths={
 '/pms/payment-settings':{get:op('Consultar datos de pago'),put:op('Configurar datos de pago',paymentSettings)},
 '/pms/dashboard':{get:op('Panel de trabajo según rol')},
 '/pms/mine':{get:op('Mis estancias y comprobantes')},
 '/pms/check-in':{post:op('Registrar llegada',object({reservationId:positive,roomId:positive}),undefined,201)},
 '/pms/proofs':{post:op('Enviar comprobante de reserva',object({paymentId:positive,reference:ref}),undefined,201)},
 '/pms/catalog':{post:op('Crear consumo',object({name:string(),category:string(),priceCents:positive}),undefined,201)},
 '/pms/resort-catalog':{get:op('Administrar ofertas'),put:op('Guardar oferta',offer)},
 '/pms/stays/{id}':{get:op('Consultar folio',undefined,[id])},
 '/pms/stays/{id}/charges':{post:op('Añadir consumo',object({productId:positive,quantity:positive}),[id])},
 '/pms/stays/{id}/payments':{post:op('Registrar pago de consumos',object({amountCents:positive,method:string({enum:['qr','tarjeta','efectivo']}),reference:ref}),[id])},
 '/pms/stays/{id}/check-out':{post:op('Finalizar estancia',undefined,[id])},
 '/pms/stays/{id}/proof':{post:op('Enviar comprobante de consumos',object({reference:ref}),[id])},
 '/pms/proofs/{id}/review':{post:op('Revisar comprobante de reserva',review,[id])},
 '/pms/stay-proofs/{id}/review':{post:op('Revisar comprobante de consumos',review,[id])},
 '/pms/tasks/{id}':{put:op('Actualizar tarea de habitación',object({status:string({enum:['en_proceso','finalizada']})}),[id])},
};

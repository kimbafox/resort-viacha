import { ApplicationError } from './application-error.js';

export const rules = {
  string: value => typeof value === 'string',
  integer: value => Number.isSafeInteger(value),
  boolean: value => typeof value === 'boolean',
  strings: value => Array.isArray(value) && value.every(item=>typeof item==='string'),
};
export const required = type => ({type,required:true});
export const optional = type => ({type,required:false});

export class RequestDto {
  static parse(data) {
    if (!data || typeof data!=='object' || Array.isArray(data)) throw new ApplicationError(400,'Se requiere un objeto JSON.');
    const shape=this.fields;
    if (Object.keys(data).some(key=>!Object.hasOwn(shape,key))) throw new ApplicationError(400,'La solicitud contiene campos no admitidos.');
    const result={};
    for (const [key,rule] of Object.entries(shape)) {
      if (!Object.hasOwn(data,key)) {
        if (rule.required) throw new ApplicationError(400,'Falta el campo '+key+'.');
        continue;
      }
      if (!rules[rule.type](data[key])) throw new ApplicationError(400,'Tipo de dato incorrecto en '+key+'.');
      result[key]=data[key];
    }
    return result;
  }
}

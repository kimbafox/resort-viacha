import { array, document, integer, object, ok, operation, pathParam, ref, string } from '../../shared/openapi.js';

const input = object({ email: string({ format: 'email' }), password: string({ format: 'password', maxLength: 1024 }) });
const user = object({
  id: integer(), email: string({ format: 'email' }), name: string({ maxLength: 60 }),
  description: string({ maxLength: 300 }), profileImage: string(), createdAt: string(),
  role: string({ enum: ['guest', 'staff', 'admin','manager','housekeeping','maintenance','services','finance'] }),
});
const staffRole=string({enum:['staff','admin','manager','housekeeping','maintenance','services','finance']});
const employeeFields={name:string({maxLength:60}),department:string({maxLength:80}),role:staffRole};
const employee=object({id:integer(),email:string({format:'email'}),...employeeFields,active:integer({enum:[0,1]})});
const auth = ok({ token: string(), user: ref('User') });
const errors = [[400, 'Datos inválidos'], [413, 'Datos demasiado grandes'], [415, 'Se requiere JSON']];
const credentialsErrors = [...errors, [429, 'Demasiados intentos']];
export const spec = document('Resort Viacha · Cuentas', {
  '/register': { post: operation('Crear una cuenta', { input: object({ ...input.properties, password: string({ format: 'password', minLength: 8, maxLength: 128 }) }), status: 201, output: auth, errors: [...credentialsErrors, [409, 'Correo registrado']] }) },
  '/login': { post: operation('Iniciar sesión', { input, output: auth, errors: [...credentialsErrors, [401, 'Credenciales incorrectas']] }) },
  '/profile': {
    get: operation('Leer el perfil', { auth: true, output: ok({ user: ref('User') }), errors: [[404, 'Cuenta no encontrada']] }),
    put: operation('Actualizar los campos enviados', { auth: true, input: { ...object({ name: user.properties.name, description: user.properties.description, profileImage: string({ maxLength: 400000 }) }, []), minProperties: 1 }, output: ok({ user: ref('User') }), errors: [...errors, [404, 'Cuenta no encontrada']] }),
  },
  '/staff': {
    get:operation('Listar empleados (administración)',{auth:true,output:ok({employees:array(employee)})}),
    post:operation('Crear empleado (administración)',{auth:true,status:201,input:object({...employeeFields,email:input.properties.email,password:string({format:'password',minLength:8,maxLength:128})}),output:ok({employee}),errors:[[400,'Datos inválidos'],[409,'Correo registrado']]}),
  },
  '/staff/{id}': {put:operation('Actualizar empleado (administración)',{auth:true,parameters:[pathParam('id',integer({minimum:1}))],input:object({...employeeFields,active:{type:'boolean'}}),output:ok({employee}),errors:[[400,'Datos inválidos'],[404,'No encontrado'],[409,'Conflicto']]})},
  '/customers': {get:operation('Consultar directorio de huéspedes (personal)',{auth:true,output:ok({customers:array(object({id:integer(),name:string(),email:string()}))})})},
}, { User: user });


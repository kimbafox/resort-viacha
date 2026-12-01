import { test } from 'node:test';
import assert from 'node:assert/strict';
import { credentials, profile, legacyEmail } from '../backend/auth/domain/validation.js';
import { CredentialsDto, ProfileDto, CreateEmployeeDto, UpdateEmployeeDto } from '../backend/auth/presentation/dto.js';
import { RoomBookingDto, ExperienceBookingDto, ReviewDto, ChargeDto, SettlementDto, ResortCatalogDto } from '../backend/reservations/presentation/dto.js';
import { booking, stayDates, formatReservation, roomFor } from '../backend/reservations/domain/rooms.js';
import { categoryFor, nextPayment } from '../backend/reservations/domain/experiences.js';
import { accounts } from '../backend/auth/application/accounts.js';
import { roomBookings } from '../backend/reservations/application/room-bookings.js';
import { tokens } from '../backend/shared/token.js';
import { problemDetails } from '../backend/shared/problem.js';
import { ApplicationError } from '../backend/shared/application-error.js';
import { hashPassword, checkPassword } from '../backend/auth/infrastructure/passwords.js';

const input={email:'  test@example.test ',password:'demoPassword123'};
const room={room:'estandar',checkIn:'2030-02-01',checkOut:'2030-02-04',guests:2,paymentMethod:'qr'};
test('DTO de cuenta: campos obligatorios, tipos y contrato estricto',()=>{
  assert.deepEqual(CredentialsDto.parse(input),input);
  assert.throws(()=>CredentialsDto.parse({email:input.email}),ApplicationError);
  assert.throws(()=>CredentialsDto.parse({email:12,password:input.password}),ApplicationError);
  assert.throws(()=>CredentialsDto.parse({...input,notes:'extra'}),ApplicationError);
  assert.deepEqual(ProfileDto.parse({name:'Ana'}),{name:'Ana'});
  assert.deepEqual(UpdateEmployeeDto.parse({name:'Ana',department:'Recepción',role:'staff',active:true}).active,true);
  assert.equal(CreateEmployeeDto.parse({...input,name:'Ana',department:'Recepción',role:'staff'}).role,'staff');
});
test('Validación de dominio de cuentas y normalización',()=>{
  assert.deepEqual(credentials(input,true),{email:'test@example.test',password:input.password});
  assert.throws(()=>credentials({email:'invalid',password:'12345678'}),ApplicationError);
  assert.throws(()=>credentials({email:'test@example.test',password:'123'},true),ApplicationError);
  assert.throws(()=>credentials({email:'test@example.test',password:''}),ApplicationError);
  assert.deepEqual(profile({name:' Ana ',description:' Hola '}),{name:'Ana',description:'Hola'});
  assert.throws(()=>profile({}),ApplicationError);
  assert.throws(()=>profile({name:12}),ApplicationError);
  assert.equal(legacyEmail('a.b+tag@gmail.com'),'ab@gmail.com');
});
test('DTO de reserva, actividades, pagos y operaciones',()=>{
  assert.deepEqual(RoomBookingDto.parse(room),room);
  assert.throws(()=>RoomBookingDto.parse({...room,guests:1.5}),ApplicationError);
  assert.equal(ExperienceBookingDto.parse({service:'spa',day:'2030-02-01',slot:'10:00',guests:1,method:'qr'}).guests,1);
  assert.equal(ReviewDto.parse({approve:false}).approve,false);
  assert.throws(()=>ReviewDto.parse({approve:'false'}),ApplicationError);
  assert.equal(ChargeDto.parse({productId:1,quantity:2}).quantity,2);
  assert.equal(SettlementDto.parse({amountCents:100,method:'qr',reference:'demo'}).amountCents,100);
  assert.equal(ResortCatalogDto.parse({kind:'room',id:'estandar',name:'Suite',price:120,enabled:true}).price,120);
});
test('Dominio: noches, tarifa, huéspedes, rango de fechas y estado de pagos',()=>{
  const result=booking(room,'demo-key-01');
  assert.equal(result.nights,3);assert.equal(result.total,360);
  assert.deepEqual([...stayDates(room.checkIn,room.checkOut)],['2030-02-01','2030-02-02','2030-02-03']);
  assert.throws(()=>booking({...room,checkOut:room.checkIn}),ApplicationError);
  assert.throws(()=>booking({...room,checkIn:'2030-02-30'}),ApplicationError);
  assert.throws(()=>booking({...room,guests:7}),ApplicationError);
  assert.throws(()=>booking({...room,paymentMethod:'otro'}),ApplicationError);
  assert.equal(roomFor('deluxe').price,250);
  assert.equal(categoryFor('piscina').capacity,16);
  assert.equal(nextPayment.pendiente.cobrar,'cobrada');
  assert.equal(formatReservation({id:12,room:'estandar'}).code,'PR-00012');
});
test('SRP y DIP: servicio de cuentas con repositorio y hash simulados',async()=>{
  const record={id:7,email:'test@example.test',passwordHash:'hash'};
  const repo={create:(email,hash)=>({id:7,email}),byEmail:()=>record,find:()=>({id:7}),update:(id,fields)=>({id,...fields})};
  const service=accounts(repo,{hashPassword:async()=> 'hash',checkPassword:async()=>true});
  assert.equal((await service.authenticate(input,true)).id,7);
  assert.equal((await service.authenticate(input,false)).passwordHash,undefined);
  assert.equal((await service.profile(7,{name:'Ana'})).name,'Ana');
});
test('SRP y DIP: reservas con repositorio simulado y cálculo real',()=>{
  const repo={fullDates:()=>['2030-02-02'],list:()=>[],create:(id,data)=>({row:{id:1,room:data.room,total:data.total}}),cancel:()=> 'ok'};
  const service=roomBookings(repo);
  assert.deepEqual(service.fullDates('estandar'),['2030-02-02']);
  assert.equal(service.create(1,room).reservation.total,360);
  assert.deepEqual(service.list(1),[]);
  assert.doesNotThrow(()=>service.cancel(1,1));
});
test('JWT: emisión y validación de identidad, rol y vencimiento configurado',()=>{
  const auth=tokens('clave-sintetica-de-prueba-de-mas-de-32-bytes');
  const token=auth.issue(42,'staff');
  const req={headers:{authorization:'Bearer '+token}};
  assert.deepEqual(auth.identity(req),{id:42,role:'staff'});
  assert.equal(auth.owner(req),42);
  const claims=JSON.parse(Buffer.from(token.split('.')[1],'base64url'));
  assert.equal(claims.exp-claims.iat,7200);
  assert.equal(claims.iss,'resort-viacha-auth');assert.equal(claims.aud,'resort-viacha');
  assert.throws(()=>auth.identity({headers:{}}),ApplicationError);
  assert.throws(()=>tokens('corta'),Error);
});
test('Contraseñas: hash con sal y verificación',async()=>{
  const first=await hashPassword(input.password), second=await hashPassword(input.password);
  assert.notEqual(first,second);assert.equal(await checkPassword(input.password,first),true);
  assert.equal(await checkPassword('otra contraseña',first),false);
});
test('RFC 7807: errores de negocio y mensaje interno genérico',()=>{
  const result=problemDetails(new ApplicationError(409,'No hay cupo'),'/reservations');
  assert.equal(result.status,409);assert.equal(result.detail,'No hay cupo');assert.equal(result.type,'about:blank');
  assert.equal(problemDetails(new Error('detalle interno'),'/reservations').status,500);
  assert.notEqual(problemDetails(new Error('detalle interno'),'/reservations').detail,'detalle interno');
});

test('Límite de autenticación por cuenta',async()=>{
 const service=accounts({byEmail:()=>null},{hashPassword:async()=> 'hash',checkPassword:async()=>false});
 for(let i=0;i<12;i++) await assert.rejects(service.authenticate(input,false),{status:401});
 await assert.rejects(service.authenticate(input,false),{status:429});
});

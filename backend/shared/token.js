import jwt from 'jsonwebtoken';
import { ApplicationError } from './application-error.js';

const issuer='resort-viacha-auth', audience='resort-viacha';
const roles=['guest','admin','staff','manager','housekeeping','maintenance','services','finance'];
const ttl=7200;
export function tokens(secret) {
  if (!secret || Buffer.byteLength(secret)<32) throw new Error('Configura JWT_SECRET con una clave aleatoria de al menos 32 bytes.');
  return {
    issue(id,role='guest') {
      if (!Number.isSafeInteger(id)||id<1||!roles.includes(role)) throw new Error('Identidad no válida.');
      return jwt.sign({role},secret,{algorithm:'HS256',issuer,audience,subject:String(id),expiresIn:ttl});
    },
    identity(req) {
      const match=/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/i.exec(req.headers.authorization||'');
      const denied=new ApplicationError(401,'Inicia sesión o vuelve a ingresar si tu sesión expiró.');
      if(!match||match[1].length>2048)throw denied;
      try {
        const claims=jwt.verify(match[1],secret,{algorithms:['HS256'],issuer,audience,maxAge:ttl});
        const id=Number(claims?.sub),now=Math.floor(Date.now()/1000);
        if(!Number.isSafeInteger(id)||id<1||claims.sub!==String(id)||!roles.includes(claims.role)||
          !Number.isSafeInteger(claims.iat)||claims.iat>now||!Number.isSafeInteger(claims.exp)||claims.exp-claims.iat>ttl)throw denied;
        return {id,role:claims.role};
      }catch{throw denied;}
    },
    owner(req){return this.identity(req).id;},
  };
}

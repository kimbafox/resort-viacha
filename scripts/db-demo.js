import { DatabaseSync } from 'node:sqlite';
import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { resolve,join } from 'node:path';
import { once } from 'node:events';
import { authService } from '../backend/auth/app.js';
import { reservationsService } from '../backend/reservations/app.js';
import { today,dateText } from '../backend/reservations/domain/rooms.js';

const base=resolve('data','demo');
mkdirSync(base,{recursive:true});
const dir=mkdtempSync(join(base,'resort-'));
const authPath=join(dir,'auth.sqlite'),bookingPath=join(dir,'reservas.sqlite');
const secret='synthetic-demo-only-key-not-production-2026';
const auth=authService({path:authPath,secret,adminIds:'',staffIds:''}),booking=reservationsService({path:bookingPath,secret});
const start=async server=>{server.listen(0,'127.0.0.1');await once(server,'listening');return 'http://127.0.0.1:'+server.address().port};
const post=async(url,data,token)=>{
 const response=await fetch(url,{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:'Bearer '+token}:{})},body:JSON.stringify(data)});
 const result=await response.json();if(!response.ok)throw new Error(result.message);return result;
};
try {
 const [a,b]=await Promise.all([start(auth),start(booking)]);
 const guest=await post(a+'/register',{email:'huesped@example.test',password:'demo-guest-1234'});
 const day=offset=>dateText(Date.parse(today()+'T00:00:00Z')+offset*86400000);
 await post(b+'/reservations',{room:'estandar',checkIn:day(1),checkOut:day(3),guests:2,paymentMethod:'qr'},guest.token);
}finally{
 await Promise.all([auth,booking].map(server=>new Promise(resolve=>server.close(resolve))));
}
for(const file of [authPath,bookingPath]){
 const db=new DatabaseSync(file,{readOnly:true});
 const tables=db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT LIKE 'sqlite_%' ORDER BY name").all();
 const rows=tables.map(({name})=>({table:name,rows:db.prepare('SELECT COUNT(*) AS n FROM "'+name+'"').get().n,fks:db.prepare('PRAGMA foreign_key_list("'+name+'")').all().map(fk=>fk.table+'.'+fk.to)}));
 console.log(file);console.table(rows);console.log('Integrity:',db.prepare('PRAGMA integrity_check').get(),'FK:',db.prepare('PRAGMA foreign_key_check').all());
 const ddl=db.prepare("SELECT sql FROM sqlite_schema WHERE sql IS NOT NULL AND name NOT LIKE 'sqlite_%' ORDER BY CASE type WHEN 'table' THEN 0 WHEN 'index' THEN 1 ELSE 2 END,name").all().map(r=>r.sql+';').join('\n\n');
 writeFileSync(file+'.sql',ddl+'\n');db.close();
}
console.log('Datos sintéticos en '+dir);

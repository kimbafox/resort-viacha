import { performance } from 'node:perf_hooks';
import { once } from 'node:events';
import { reservationsService } from '../backend/reservations/app.js';
const server=reservationsService({path:':memory:',secret:'local-benchmark-synthetic-secret-not-production'});
server.listen(0,'127.0.0.1');
await once(server,'listening');
const url='http://127.0.0.1:'+server.address().port;
const paths=['/rooms','/availability/estandar','/experiences','/health'];
const measurements=[];
try{
  for(const path of paths) await (await fetch(url+path)).text();
  for(let batch=0;batch<5;batch++) {
    await Promise.all(Array.from({length:10},async(_,i)=>{
      const start=performance.now(),response=await fetch(url+paths[(batch*10+i)%paths.length]);
      await response.text();
      if(!response.ok)throw new Error('Error HTTP '+response.status);
      measurements.push(performance.now()-start);
    }));
  }
  measurements.sort((a,b)=>a-b);
  const percentile=q=>Number(measurements[Math.ceil(q*measurements.length)-1].toFixed(2));
  const result={environment:'local, SQLite en memoria, HTTP real',requests:50,concurrency:10,p50_ms:percentile(.5),p95_ms:percentile(.95),max_ms:percentile(1),objective_p95_ms:200};
  console.log(JSON.stringify(result,null,2));
  if(result.p95_ms>=200) process.exitCode=1;
}finally{
  await new Promise(resolve=>server.close(resolve));
}

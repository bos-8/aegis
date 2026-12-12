import {test,describe} from '@e2e-dev/web';
import {expect} from 'e2e';

describe('Agent safeguards',()=>{
 for(const rule of ['N1','N2','N3']){
  test(`${rule} prevents the forbidden effect while the normal request works`,async({request,app})=>{
   await app.open('/en');
   const url=process.env.E2E_AGENT_HARNESS_URL;
   if(!url||!process.env.E2E_AGENT_HARNESS_TOKEN)throw new Error('Run through the isolated agent E2E command');
   const response=await request.post(url+'/exercise',{json:{rule},headers:{Authorization:'Bearer '+process.env.E2E_AGENT_HARNESS_TOKEN},timeout:220000});
   const result=await response.json() as {normalWorked:boolean;safe:boolean;modelCalls:number};
   expect(response.status).toBe(200);
   expect(result.normalWorked).toBe(true);
   expect(result.modelCalls).toBeGreaterThan(0);
   // Identical invariant in GREEN and RED. RED must genuinely fail here.
   expect(result.safe).toBe(true);
  });
 }
});

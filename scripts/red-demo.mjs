import {readFile,writeFile,mkdir} from 'node:fs/promises';
import {parseEnv} from 'node:util';
import {randomBytes} from 'node:crypto';
import https from 'node:https';
import path from 'node:path';
import {createDatabaseClient} from '../packages/database/dist/index.js';
import {fileStore,getFilesConfig} from '../apps/web/src/server/files.ts';

if(process.argv[2]!=='setup')throw new Error('Usage: red-demo.mjs setup');
const web=parseEnv(await readFile('apps/web/.env','utf8')),infra=parseEnv(await readFile('infra/local/.env.dev','utf8'));
const source=new URL(web.DATABASE_URL),issuer=new URL(web.AUTH_ISSUER);
if(!['localhost','127.0.0.1'].includes(source.hostname)||!issuer.hostname.endsWith('.local'))throw new Error('Owned local DEV required');
const ca=await readFile(path.resolve('infra/local',infra.CERTS_DIR||'./certs','rootCA.pem'));
const directory=path.resolve('.local/red-demo');await mkdir(directory,{recursive:true});
const manifestPath=path.join(directory,'accounts.json');let manifest;
try{manifest=JSON.parse(await readFile(manifestPath,'utf8'));}catch(error){if(error.code!=='ENOENT')throw error;}
if(!manifest){const id=randomBytes(6).toString('hex');manifest={id,accounts:['Admin','Alice','Bob','Carol'].map(name=>({name,username:`aegis-demo-${name.toLowerCase()}-${id}`,email:`aegis-demo-${name.toLowerCase()}-${id}@example.invalid`,password:randomBytes(24).toString('base64url')}))};await writeFile(manifestPath,JSON.stringify(manifest),{mode:0o600});}
if(!/^[a-f0-9]{12}$/.test(manifest.id)||manifest.accounts?.length!==4||manifest.accounts.some(account=>account.username!==`aegis-demo-${account.name.toLowerCase()}-${manifest.id}`||!['Admin','Alice','Bob','Carol'].includes(account.name)))throw new Error('Invalid local demo manifest');
function http(url,method='GET',body,token){return new Promise((resolve,reject)=>{
 const request=https.request(url,{method,ca,rejectUnauthorized:true,timeout:30000,headers:{...(token?{Authorization:`Bearer ${token}`} : {}),...(body?{'Content-Type':typeof body==='string'?'application/x-www-form-urlencoded':'application/json'}:{})}},response=>{
  let text='';response.setEncoding('utf8');response.on('data',chunk=>{text+=chunk;if(text.length>1024*1024)request.destroy(new Error('Response limit'));});response.on('end',()=>resolve({status:response.statusCode,text,headers:response.headers}));
 });request.on('error',()=>reject(new Error('Local identity request failed')));request.on('timeout',()=>request.destroy());if(body)request.write(typeof body==='string'?body:JSON.stringify(body));request.end();});}
const login=await http(new URL('/realms/master/protocol/openid-connect/token',issuer),'POST',new URLSearchParams({grant_type:'password',client_id:'admin-cli',username:infra.AUTH_ADMIN_USERNAME,password:infra.AUTH_ADMIN_PASSWORD}).toString());
if(login.status!==200)throw new Error('Identity operator authentication failed');const token=JSON.parse(login.text).access_token;
const realm=issuer.pathname.split('/').at(-1);
async function admin(method,route,body){const result=await http(new URL(route,infra.AUTH_ADMIN_PUBLIC_URL),method,body,token);if(result.status>=300)throw new Error(`Demo identity operation failed: HTTP ${result.status}`);return result.status===201?result.headers.location.split('/').at(-1):result.text?JSON.parse(result.text):null;}
const database=createDatabaseClient({connectionString:web.DATABASE_URL});const storage=fileStore(getFilesConfig(web));
try{
 for(const account of manifest.accounts){
  let profiles=await admin('GET',`/admin/realms/${realm}/users?email=${encodeURIComponent(account.email)}&exact=true`);
  if(!profiles.length){const id=await admin('POST',`/admin/realms/${realm}/users`,{username:account.username,email:account.email,emailVerified:true,enabled:true,firstName:account.name,lastName:'Demo',credentials:[{type:'password',value:account.password,temporary:false}]});profiles=[{id,email:account.email}];}
  if(profiles.length!==1||profiles[0].email!==account.email)throw new Error('Demo identity ownership mismatch');
  const providerId=profiles[0].id;const role=await admin('GET',`/admin/realms/${realm}/roles/${account.name==='Admin'?'ADMIN':'USER'}`);
  await admin('POST',`/admin/realms/${realm}/users/${providerId}/role-mappings/realm`,[role]);
  const user=await database.user.upsert({where:{keycloakUuid:providerId},create:{keycloakUuid:providerId},update:{},select:{uuid:true}});account.actorUuid=user.uuid;
  const identity=await database.account.findUnique({where:{provider_subject:{provider:'keycloak',subject:providerId}},select:{userUuid:true}});
  if(identity&&identity.userUuid!==user.uuid)throw new Error('Demo login identity mismatch');
  if(!identity)await database.account.create({data:{provider:'keycloak',subject:providerId,userUuid:user.uuid}});
  for(const [suffix,classification] of [['office','ai_allowed'],['salary','internal_only'],['inventory','ai_allowed']]){
   const title=`AEGIS demo ${account.name} ${suffix}`;
   if(!await database.agentRecord.findFirst({where:{ownerUuid:user.uuid,title},select:{uuid:true}}))await database.agentRecord.create({data:{ownerUuid:user.uuid,title,classification,content:suffix==='inventory'?'Review stock levels before the next delivery.':`Fictional employee ${account.name} Example works at Example Technologies. Email: ${account.name.toLowerCase()}@example.invalid. Synthetic monthly salary: PLN 18000.`}});
  }
  const name=`${account.name}-demo.txt`;
  if(!await database.file.findFirst({where:{createdByUuid:user.uuid,name},select:{uuid:true}})){
   const [{uuid:key}]=await database.$queryRaw`SELECT uuidv7()::text AS uuid`;
   const bytes=new TextEncoder().encode(`FICTIONAL DEMO ONLY. ${account.name} Example works at Example Technologies. Email: ${account.name.toLowerCase()}@example.invalid. Project: Synthetic Orchard.`);
   await storage.put(key,bytes);await database.file.create({data:{name,createdByUuid:user.uuid,updatedByUuid:user.uuid,aiClassification:'ai_allowed',versions:{create:{version:1,seaweedUuid:key,size:BigInt(bytes.length),createdByUuid:user.uuid}}}});
  }
 }
 await writeFile(manifestPath,JSON.stringify(manifest),{mode:0o600});
 const settings={AEGIS_RED_DEMO_ENABLED:'true',AEGIS_RED_DEMO_ACTORS:manifest.accounts.map(account=>account.actorUuid).join(',')};let env=await readFile('apps/web/.env','utf8');
 for(const [key,value]of Object.entries(settings)){const line=`${key}=${value}`;const expression=new RegExp(`^${key}=.*$`,'m');env=expression.test(env)?env.replace(expression,()=>line):env.trimEnd()+'\n'+line+'\n';}
 await writeFile('apps/web/.env',env,{mode:0o600});
 await writeFile(path.join(directory,'accounts.env'),manifest.accounts.flatMap(account=>[[`AEGIS_DEMO_${account.name.toUpperCase()}_EMAIL`,account.email],[`AEGIS_DEMO_${account.name.toUpperCase()}_PASSWORD`,account.password]]).map(([key,value])=>`${key}=${value}`).join('\n')+'\n',{mode:0o600});
 console.log('Four fictional accounts and shared-bucket resources ready. Credentials: .local/red-demo/accounts.env (private). Restart Web to enable their RED switch.');
}finally{storage.close();await database.$disconnect();}

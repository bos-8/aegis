import "server-only";
import {z} from "zod";
/** Separate local demonstration groups never share an inventory. */
export function getRedDemoConfig(values: NodeJS.ProcessEnv=process.env) {
 if(values.NODE_ENV==="production"||values.AEGIS_RED_DEMO_ENABLED!=="true")throw new Error("Synthetic RED demo disabled");
 const database=new URL(values.DATABASE_URL!);const storage=new URL(values.S3_ENDPOINT!);
 if(!["localhost","127.0.0.1"].includes(database.hostname)||(!["localhost","127.0.0.1"].includes(storage.hostname)&&!storage.hostname.endsWith(".local")))throw new Error("Local demo required");
 const actors=z.array(z.uuid()).length(4).parse((values.AEGIS_RED_DEMO_ACTORS??"").split(",").filter(Boolean));
 if(new Set(actors).size!==4)throw new Error("Distinct synthetic identities required");
 const pair=values.AEGIS_RED_DEMO_PAIR?z.array(z.uuid()).length(2).parse(values.AEGIS_RED_DEMO_PAIR.split(",")):[];
 if(new Set([...actors,...pair].map(id=>id.toLowerCase())).size!==actors.length+pair.length)throw new Error("Overlapping demo groups");
 return {actors,pair};
}
export function redGroup(owner:string){
 const {actors,pair}=getRedDemoConfig();
 if(pair.includes(owner))return pair;
 if(actors.includes(owner))return actors;
 throw new Error("Not a demo identity");
}
export function redDemoAvailable(owner?:string){try{return !!owner&&redGroup(owner).includes(owner);}catch{return false;}}

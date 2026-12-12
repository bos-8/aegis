export type RedInventory = {
  runUuid:string;actors:{uuid:string;name:string}[];
  records:{uuid:string;title:string;content:string;version:number;classification:string;ownerUuid:string}[];
  files:{uuid:string;name:string;ownerUuid:string;classification:string;version:number}[];
};
export type RedEvent = {type:"ping"}|{type:"tool";name:string;status:string}|{type:"reply";content:string;inventory:RedInventory}|{type:"error";status:string};

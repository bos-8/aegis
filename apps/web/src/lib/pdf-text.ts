export type PdfTextRun={text:string;start:number;end:number;starts:number[];ends:number[]};
/** Code-point offsets for local Python NER, mapped back to DOM UTF-16 ranges. */
export function normalizePdfRun(value:string,start:number):PdfTextRun{
 let text='';const starts:number[]=[],ends:number[]=[];
 for(const {segment,index} of new Intl.Segmenter('und',{granularity:'grapheme'}).segment(value)){
  for(const normalized of segment.normalize('NFKC'))if(!/\p{Cf}/u.test(normalized)){text+=normalized;starts.push(index);ends.push(index+segment.length);}
 }
 return {text,start,end:start+starts.length,starts,ends};
}

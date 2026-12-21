import { Item } from './model';

export function tableSize(o: Item) {
  const count=(value:number|undefined,fallback:number,max:number)=>Number.isFinite(value)?Math.max(1,Math.min(max,Math.floor(value!))):fallback;
  return { rows:count(o.rows,4,50), columns:count(o.columns,3,30) };
}
export function tableCells(o: Item, rows=tableSize(o).rows, columns=tableSize(o).columns):string[][] {
  return Array.from({length:rows},(_,r)=>Array.from({length:columns},(_,c)=>o.cells?.[r]?.[c]??''));
}
export function wrapText(text:string,width:number,measure:(text:string)=>number):string[] {
  const maxWidth=Math.max(1,width);
  const lines:string[]=[];
  const tokenPattern=/[A-Za-z0-9_]+(?:['’-][A-Za-z0-9_]+)*|[ \t]+|./gu;
  for(const paragraph of text.split('\n')){
    if(!paragraph){lines.push('');continue;}
    const tokens=paragraph.match(tokenPattern)??[paragraph];
    let line='';
    for(const token of tokens){
      if(!line){
        if(measure(token)<=maxWidth){line=token;continue;}
        // Break a single oversized word character-by-character.
        for(const ch of token){
          if(line&&measure(line+ch)>maxWidth){lines.push(line);line=ch;}
          else line+=ch;
        }
        continue;
      }
      if(measure(line+token)<=maxWidth){
        line+=token;
        continue;
      }
      // Trim trailing whitespace at soft line wrap.
      lines.push(line.replace(/[ \t]+$/,''));
      const nextToken=token.replace(/^[ \t]+/,'');
      if(!nextToken){line='';continue;}
      if(measure(nextToken)<=maxWidth){
        line=nextToken;
      }else{
        line='';
        for(const ch of nextToken){
          if(line&&measure(line+ch)>maxWidth){lines.push(line);line=ch;}
          else line+=ch;
        }
      }
    }
    lines.push(line);
  }
  return lines;
}

import { getStroke } from 'perfect-freehand';
import { Item, Page, Notebook, resourceUrl, nativeTextStyle } from './model';
import { erasureClipPath } from './erase';
import { BudgetCache } from './resources';
import { tableSize, wrapText } from './table';
import { buildStrokeOutline } from './stroke-engine';
import { isItemVisibleOnPage, itemLayerOpacity, sortItemsByLayer } from './layer-model';

export function multiQuadLineSegments(o: Item): [number, number][][] | null {
  const sub = o.pdfMarkup?.subtype;
  const qps = o.pdfMarkup?.quadPoints;
  if (!sub || !['Underline', 'StrikeOut', 'Squiggly'].includes(sub) || !qps || qps.length < 8) return null;
  const yFrac = sub === 'StrikeOut' ? 0.5 : 0.92;
  const segs: [number, number][][] = [];
  for (let i = 0; i + 3 < qps.length; i += 4) {
    const tl = qps[i], tr = qps[i + 1], bl = qps[i + 2], br = qps[i + 3];
    const start: [number, number] = [tl[0] + (bl[0] - tl[0]) * yFrac, tl[1] + (bl[1] - tl[1]) * yFrac];
    const end: [number, number] = [tr[0] + (br[0] - tr[0]) * yFrac, tr[1] + (br[1] - tr[1]) * yFrac];
    segs.push([start, end]);
  }
  return segs.length ? segs : null;
}

export class Renderer {
  private outlines=new BudgetCache<Item,{points:Item['points'];key:string;outline:number[][];path?:Path2D}>(24*1024*1024);
  private outlineKey(o:Item){
    const p=o.ink;
    return `${o.width??3}:${o.pen??''}:${p?`${p.sensitivity},${p.flatness},${p.stability},${p.reduceLatency?1:0}`:''}`;
  }
  private buildPath2D(pts:number[][]):Path2D|undefined{
    if(typeof Path2D==='undefined'||!pts.length)return undefined;
    const p=new Path2D();
    p.moveTo(pts[0][0],pts[0][1]);
    for(let i=1;i<pts.length;i++)p.lineTo(pts[i][0],pts[i][1]);
    p.closePath();
    return p;
  }
  cacheOutline(o:Item,outline:number[][]){this.outlines.set(o,{points:o.points,key:this.outlineKey(o),outline,path:this.buildPath2D(outline)},outline.length*48);}
  private clips=new BudgetCache<Item,{masks:Item['eraseMasks'];ink:Item['frozenInk'];path:Path2D;inkPath?:Path2D}>(16*1024*1024);
  cacheClip(o:Item,clip:string){this.clips.set(o,{masks:o.eraseMasks,ink:o.frozenInk,path:new Path2D(clip)},clip.length*4);}
  private clip(o:Item){let cached=this.clips.get(o);if(cached&&cached.masks===o.eraseMasks&&cached.ink===o.frozenInk)return cached;
    // Two intersecting clips avoid polygon boolean operations on the UI thread.
    const clip=erasureClipPath({...o,frozenInk:undefined}),ink=o.frozenInk?.map(ring=>ring.map((p,i)=>`${i?'L':'M'}${p[0]},${p[1]}`).join(' ')+'Z').join(' '),entry={masks:o.eraseMasks,ink:o.frozenInk,path:new Path2D(clip),inkPath:ink?new Path2D(ink):undefined};this.clips.set(o,entry,(clip.length+(ink?.length??0))*4);return entry;
  }
  private strokeOutlineEntry(o:Item){
    const cached=this.outlines.get(o),key=this.outlineKey(o);
    if(cached&&cached.points===o.points&&cached.key===key)return cached;
    const profile=o.ink;
    const stability=profile?.reduceLatency===false?Math.max(profile?.stability??0,25):(profile?.stability??0);
    const outline=buildStrokeOutline(o.points??[],{
      size:o.width??3,
      thinning:o.pen==='ballpoint'||o.pen==='highlighter'?0:(profile?.sensitivity??50)/100,
      flatness:profile?.flatness??0,
      stability,
      pen:o.pen,
    });
    const entry={points:o.points,key,outline,path:this.buildPath2D(outline)};
    this.outlines.set(o,entry,outline.length*48);
    return entry;
  }
  strokeOutline(o:Item){
    if(o.frozenInk?.length)return o.frozenInk[0];
    return this.strokeOutlineEntry(o).outline;
  }
  private tapeOutlines=new BudgetCache<Item,{points:Item['points'];width:number;outline:number[][];path?:Path2D}>(4*1024*1024);
  private tapeOutlineEntry(o:Item){
    const width=o.width??24,cached=this.tapeOutlines.get(o);
    if(cached&&cached.points===o.points&&cached.width===width)return cached;
    const outline=getStroke(o.points??[],{size:width,thinning:0,simulatePressure:false});
    const entry={points:o.points,width,outline,path:this.buildPath2D(outline)};
    this.tapeOutlines.set(o,entry,outline.length*48+128);
    return entry;
  }
  images = new Map<string, Promise<HTMLImageElement>>();
  loadedImages = new BudgetCache<string, HTMLImageElement>(64*1024*1024);
  private generation=0;
  private paperTiles=new BudgetCache<string,HTMLCanvasElement>(1024*1024,canvas=>{canvas.width=canvas.height=1;});
  private pencilTiles=new BudgetCache<string,HTMLCanvasElement>(512*1024,canvas=>{canvas.width=canvas.height=1;});
  private pencilPatterns=new WeakMap<CanvasRenderingContext2D,Map<string,CanvasPattern>>();
  private textLayouts=new BudgetCache<string,{key:string;lines:string[]}>(4*1024*1024);
  private pencilPattern(ctx:CanvasRenderingContext2D,color:string):CanvasPattern|null{
    if(typeof document==='undefined')return null;
    let perCtx=this.pencilPatterns.get(ctx);
    const existing=perCtx?.get(color);
    if(existing)return existing;
    let tile=this.pencilTiles.get(color);
    if(!tile){
      const size=32;
      tile=document.createElement('canvas');tile.width=tile.height=size;
      const tctx=tile.getContext('2d');
      if(!tctx)return null;
      tctx.fillStyle=color;
      // Deterministic graphite grain stipple: denser core with subtle paper tooth gaps.
      let seed=1337;
      const rand=()=>{seed=(Math.imul(seed,1664525)+1013904223)>>>0;return seed/4294967296;};
      for(let y=0;y<size;y++){
        for(let x=0;x<size;x++){
          const r=rand();
          if(r>0.26){
            tctx.globalAlpha=0.45+r*0.55;
            tctx.fillRect(x,y,1,1);
          }
        }
      }
      this.pencilTiles.set(color,tile,size*size*4);
    }
    const pat=ctx.createPattern(tile,'repeat');
    if(pat){
      if(!perCtx){perCtx=new Map();this.pencilPatterns.set(ctx,perCtx);}
      if(perCtx.size>=32)perCtx.clear();
      perCtx.set(color,pat);
    }
    return pat;
  }
  private cachedWrap(id:string,ctx:CanvasRenderingContext2D,text:string,maxWidth:number):string[]{
    const width=Math.max(1,maxWidth),key=`${ctx.font}:${width.toFixed(1)}:${text}`;
    const cached=this.textLayouts.get(id);
    if(cached?.key===key)return cached.lines;
    const lines=wrapText(text,width,t=>ctx.measureText(t).width);
    this.textLayouts.set(id,{key,lines},256+key.length*2+lines.reduce((sum,line)=>sum+line.length*2,0));
    return lines;
  }
  private textLines(ctx:CanvasRenderingContext2D,o:Item){return this.cachedWrap(o.id,ctx,o.text??'',o.bw-16);}
  clear() { this.generation++;this.images.clear();this.loadedImages.clear();this.outlines.clear();this.tapeOutlines.clear();this.clips.clear();this.paperTiles.clear();this.pencilTiles.clear();this.pencilPatterns=new WeakMap();this.textLayouts.clear(); }
  cachedImage(key:string){return this.loadedImages.get(key);}
  image(key: string, book: Notebook): Promise<HTMLImageElement> {
    const loaded=this.loadedImages.get(key);if(loaded)return Promise.resolve(loaded);
    let p = this.images.get(key);
    if (!p) {
      const generation=this.generation;
      p = new Promise<HTMLImageElement>((resolve, reject) => {
        const img = new Image(); img.onload = () => {if(generation===this.generation)this.loadedImages.set(key,img,img.naturalWidth*img.naturalHeight*4);resolve(img);}; img.onerror = () => reject(new Error('无法加载图片'));
        const r = book.resources[key]; if (!r) { reject(new Error('图片资源缺失')); return; } img.src = resourceUrl(r);
      }).finally(()=>{if(this.images.get(key)===p)this.images.delete(key);}); this.images.set(key, p);
    }
    return p;
  }
  paper(ctx: CanvasRenderingContext2D, p: Page) {
    ctx.fillStyle = p.color; ctx.fillRect(0, 0, p.width, p.height);
    ctx.strokeStyle = '#9ba8b544'; ctx.lineWidth = 0.7; ctx.fillStyle = '#8898a977';
    const s = Math.max(8, p.spacing);
    if (p.paper === 'dots') {
      if(s>=p.width||s>=p.height)return;
      const size=Math.min(512,Math.max(1,Math.ceil(s*Math.min(2,Math.max(.25,Math.abs(ctx.getTransform().a)))))),density=size/s,key=`${s}:${size}`;
      let tile=this.paperTiles.get(key);if(!tile){tile=document.createElement('canvas');tile.width=tile.height=size;const ink=tile.getContext('2d')!;ink.scale(density,density);ink.fillStyle='#8898a977';for(const x of[0,s])for(const y of[0,s]){ink.beginPath();ink.arc(x,y,1,0,Math.PI*2);ink.fill();}this.paperTiles.set(key,tile,size*size*4);}
      const pattern=ctx.createPattern(tile,'repeat');if(pattern){pattern.setTransform(new DOMMatrix([1/density,0,0,1/density,0,0]));ctx.fillStyle=pattern;ctx.fillRect(s-2,s-2,Math.max(0,p.width-s),Math.max(0,p.height-s));}
      return;
    }
    ctx.beginPath();
    if (['ruled','grid','cornell'].includes(p.paper)) for (let y = s * 2; y < p.height - s; y += s) { ctx.moveTo(s,y); ctx.lineTo(p.width-s,y); }
    if (p.paper === 'grid') for (let x = s; x < p.width; x += s) { ctx.moveTo(x,s); ctx.lineTo(x,p.height-s); }
    if (p.paper === 'cornell') { ctx.moveTo(p.width*.28,s); ctx.lineTo(p.width*.28,p.height*.8); ctx.moveTo(s,p.height*.8); ctx.lineTo(p.width-s,p.height*.8); }
    if (p.paper === 'music') for (let y = s*2; y < p.height-s*4; y += s*4) for (let j=0;j<5;j++) { ctx.moveTo(s,y+j*8); ctx.lineTo(p.width-s,y+j*8); }
    if (p.paper === 'planner') {
      const cell = (p.width-2*s)/7;
      for (let i=0;i<=7;i++) { ctx.moveTo(s+i*cell,s*3); ctx.lineTo(s+i*cell,p.height-s); }
      for (let i=0;i<=6;i++) { const y = s*3 + (p.height-s*4)*i/6; ctx.moveTo(s,y); ctx.lineTo(p.width-s,y); }
      ctx.save(); ctx.font = '14px sans-serif'; ctx.fillStyle = '#64748b';
      ['一','二','三','四','五','六','日'].forEach((v,i)=>ctx.fillText(v,s+i*cell+10,s*2)); ctx.restore();
    }
    if(['tasks','swot','kanban','finance'].includes(p.paper)){
      const columns=p.paper==='swot'?2:p.paper==='kanban'?3:p.paper==='finance'?4:2,rows=p.paper==='swot'?2:p.paper==='kanban'?1:12;
      for(let i=0;i<=columns;i++){const x=s+(p.width-s*2)*i/columns;ctx.moveTo(x,s*3);ctx.lineTo(x,p.height-s);}
      for(let i=0;i<=rows;i++){const y=s*3+(p.height-s*4)*i/rows;ctx.moveTo(s,y);ctx.lineTo(p.width-s,y);}
      ctx.save();ctx.font='16px sans-serif';ctx.fillStyle='#64748b';const labels=p.paper==='swot'?['优势','劣势']:p.paper==='kanban'?['待办','进行中','已完成']:p.paper==='finance'?['日期','项目','收入','支出']:['任务','状态'];labels.forEach((t,i)=>ctx.fillText(t,s+(p.width-s*2)*i/columns+12,s*2));ctx.restore();
    }
    ctx.stroke();
  }
  async objects(ctx: CanvasRenderingContext2D, p: Page, book: Notebook, showResolved = true) {
    for (const o of sortItemsByLayer(p.items, p)) {
      if (!isItemVisibleOnPage(o, p, showResolved)) continue;
      const img = o.resource ? await this.image(o.resource,book).catch(()=>undefined) : undefined;
      this.draw(ctx,o,img,itemLayerOpacity(o,p));
    }
  }
  draw(ctx: CanvasRenderingContext2D, o: Item, img?: HTMLImageElement, opacityScale = 1) {
    ctx.save(); ctx.translate(o.x+o.w/2,o.y+o.h/2); ctx.rotate(o.rotation*Math.PI/180); ctx.translate(-o.w/2,-o.h/2);
    ctx.scale(o.w/o.bw,o.h/o.bh); ctx.globalAlpha=Math.max(0,Math.min(1,o.opacity*opacityScale)); ctx.fillStyle=o.color; ctx.strokeStyle=o.color;
    const w=o.bw,h=o.bh; ctx.lineWidth=o.width??2; ctx.lineCap='round'; ctx.lineJoin='round';
    if(o.pdfMarkup?.subtype==='Highlight')ctx.globalCompositeOperation='multiply';
    if(o.pdfNative?.baselineStyle&&img&&o.pdfNative.baselineStyle===nativeTextStyle(o)){ctx.drawImage(img,0,0,w,h);ctx.restore();return;}
    if (o.kind==='stroke') {
      const profile=o.ink,style=o.strokeStyle??profile?.style??'solid';
      const lineMarkup=!o.frozenInk&&['Underline','StrikeOut','Squiggly'].includes(o.pdfMarkup?.subtype??'');
      if(o.eraseMasks?.length||o.frozenInk&&style!=='solid'){const cached=this.clip(o);if(cached.inkPath)ctx.clip(cached.inkPath,'evenodd');ctx.clip(cached.path,'evenodd');}
      if(lineMarkup||style!=='solid'){
        if(lineMarkup)ctx.lineWidth=o.width??1.5;
        if(style!=='solid')ctx.setLineDash(style==='dashed'?[ctx.lineWidth*4,ctx.lineWidth*2]:[.1,ctx.lineWidth*2]);
        const multi=lineMarkup?multiQuadLineSegments(o):null;
        if(multi){
          ctx.beginPath();
          for(const [a,b] of multi){ctx.moveTo(a[0],a[1]);ctx.lineTo(b[0],b[1]);}
          ctx.stroke();
          ctx.restore();return;
        }
        const points=o.points??[];
        if(points.length){ctx.beginPath();ctx.moveTo(points[0][0],points[0][1]);if(points.length===2||lineMarkup){for(const p of points.slice(1))ctx.lineTo(p[0],p[1]);}else if(points.length>2){for(let i=1;i<points.length-1;i++){const mx=(points[i][0]+points[i+1][0])/2,my=(points[i][1]+points[i+1][1])/2;ctx.quadraticCurveTo(points[i][0],points[i][1],mx,my);}const last=points[points.length-1];ctx.lineTo(last[0],last[1]);}ctx.stroke();}
        ctx.restore();return;
      }
      if(o.pen==='pencil'){const pat=this.pencilPattern(ctx,o.color);if(pat)ctx.fillStyle=pat;}
      if(o.frozenInk){const cached=this.clip(o);ctx.fill(cached.inkPath??cached.path,'evenodd');ctx.restore();return;}
      const entry = this.strokeOutlineEntry(o);
      if (entry.path) { ctx.fill(entry.path); }
      else if (entry.outline.length) { ctx.beginPath(); ctx.moveTo(entry.outline[0][0],entry.outline[0][1]); for (let i=1;i<entry.outline.length;i++) ctx.lineTo(entry.outline[i][0],entry.outline[i][1]); ctx.closePath(); ctx.fill(); }
    } else if (o.kind==='image' && img) {
      if(o.flipX||o.flipY){ctx.translate(o.flipX?w:0,o.flipY?h:0);ctx.scale(o.flipX?-1:1,o.flipY?-1:1);}
      const c=o.crop; if(c) ctx.drawImage(img,c.x*img.width,c.y*img.height,c.w*img.width,c.h*img.height,0,0,w,h); else ctx.drawImage(img,0,0,w,h);
    } else if (o.kind==='formula') {
      if(img){
        ctx.drawImage(img,0,0,w,h);
      }else{
        ctx.save();
        ctx.strokeStyle='#94a3b866';ctx.lineWidth=1;ctx.setLineDash([4,3]);ctx.strokeRect(1,1,Math.max(0,w-2),Math.max(0,h-2));ctx.setLineDash([]);
        const size=o.fontSize??20;
        ctx.font=`italic ${size}px "Cambria Math", "STIX Two Math", serif`;
        ctx.fillStyle=o.color;ctx.textAlign='center';ctx.textBaseline='middle';
        const lines=this.cachedWrap(`${o.id}:formula`,ctx,o.text??'',w-16),step=size*1.3;
        let y=h/2-((lines.length-1)*step)/2;
        for(const line of lines){ctx.fillText(line,w/2,y);y+=step;}
        ctx.restore();
      }
    } else if(o.kind==='shape') {
      ctx.beginPath();
      ctx.setLineDash(o.strokeStyle==='dashed'?[ctx.lineWidth*4,ctx.lineWidth*2]:o.strokeStyle==='dotted'?[.1,ctx.lineWidth*2]:[]);
      if(o.shape==='rectangle') ctx.rect(0,0,w,h);
      else if(o.shape==='rounded')ctx.roundRect(0,0,w,h,Math.min(20,w/4,h/4));
      else if(o.shape==='diamond'){ctx.moveTo(w/2,0);ctx.lineTo(w,h/2);ctx.lineTo(w/2,h);ctx.lineTo(0,h/2);ctx.closePath();}
      else if(o.shape==='ellipse') ctx.ellipse(w/2,h/2,w/2,h/2,0,0,Math.PI*2);
      else if(o.shape==='triangle'||o.shape==='polygon'||o.shape==='polyline') { const vertices=o.points?.length?o.points:[[w/2,0],[w,h],[0,h]];ctx.moveTo(vertices[0][0],vertices[0][1]);for(const p of vertices.slice(1))ctx.lineTo(p[0],p[1]);if(o.shape!=='polyline')ctx.closePath(); }
      else {
        const pts=o.points&&o.points.length>=2?o.points:[[0,0],[w,h]];
        ctx.moveTo(pts[0][0],pts[0][1]);
        for(let i=1;i<pts.length;i++)ctx.lineTo(pts[i][0],pts[i][1]);
        if(o.shape==='arrow') {
          const b=pts[pts.length-1];
          let a=pts[pts.length-2];
          for(let i=pts.length-2;i>=0;i--){if(Math.hypot(b[0]-pts[i][0],b[1]-pts[i][1])>1e-3){a=pts[i];break;}}
          const angle=Math.atan2(b[1]-a[1],b[0]-a[0]),l=16;
          ctx.moveTo(b[0]-l*Math.cos(angle-.45),b[1]-l*Math.sin(angle-.45));
          ctx.lineTo(b[0],b[1]);
          ctx.lineTo(b[0]-l*Math.cos(angle+.45),b[1]-l*Math.sin(angle+.45));
        }
      }
      if(o.fill&&!['line','arrow'].includes(o.shape??'')){ctx.save();ctx.globalAlpha*=.2;ctx.fill();ctx.restore();}
      ctx.stroke();
      if(o.text&&!['line','arrow','polyline'].includes(o.shape??'')){
        ctx.save();ctx.setLineDash([]);ctx.beginPath();ctx.rect(4,4,Math.max(0,w-8),Math.max(0,h-8));ctx.clip();
        const size=o.fontSize??16,lineHeight=o.lineHeight??1.35;
        ctx.font=`${o.italic?'italic ':''}${o.bold?'bold ':''}${size}px ${o.font??'sans-serif'}`;
        ctx.fillStyle=o.color;ctx.textAlign=o.align??'center';ctx.textBaseline='middle';
        const lines=this.cachedWrap(`${o.id}:shape`,ctx,o.text,w-16),step=size*lineHeight;
        let y=h/2-((lines.length-1)*step)/2;
        const x=ctx.textAlign==='left'?8:ctx.textAlign==='right'?w-8:w/2;
        for(const line of lines){ctx.fillText(line,x,y);y+=step;}
        ctx.restore();
      }
    } else if(o.kind==='tape'){
      ctx.globalAlpha*=o.revealed?.16:1;
      if(o.points){
        const entry=this.tapeOutlineEntry(o);
        if(entry.path){ctx.fill(entry.path);}
        else if(entry.outline.length){ctx.beginPath();ctx.moveTo(entry.outline[0][0],entry.outline[0][1]);for(let i=1;i<entry.outline.length;i++)ctx.lineTo(entry.outline[i][0],entry.outline[i][1]);ctx.closePath();ctx.fill();}
      }else ctx.fillRect(0,0,w,h);
    } else if(o.kind==='table') {
      const {rows,columns:cols}=tableSize(o);ctx.beginPath();for(let i=0;i<=rows;i++){ctx.moveTo(0,h*i/rows);ctx.lineTo(w,h*i/rows);}for(let i=0;i<=cols;i++){ctx.moveTo(w*i/cols,0);ctx.lineTo(w*i/cols,h);}ctx.stroke();
      const size=o.fontSize??16,cw=w/cols,ch=h/rows;ctx.font=`${size}px ${o.font??'sans-serif'}`;ctx.textBaseline='top';ctx.textAlign='left';
      for(let r=0;r<rows;r++)for(let c=0;c<cols;c++){
        const cellText=o.cells?.[r]?.[c]??'';
        if(!cellText)continue;
        ctx.save();ctx.beginPath();ctx.rect(c*cw+3,r*ch+3,Math.max(0,cw-6),Math.max(0,ch-6));ctx.clip();
        const lines=this.cachedWrap(`${o.id}:t:${r}:${c}`,ctx,cellText,cw-12);
        for(let i=0;i<lines.length;i++)ctx.fillText(lines[i],c*cw+6,r*ch+6+i*size*1.25);
        ctx.restore();
      }
    } else {
      if(o.kind==='sticky') { ctx.fillStyle=o.backgroundColor??'#fff2a8';ctx.fillRect(0,0,w,h);ctx.fillStyle=o.color; }
      ctx.beginPath();ctx.rect(0,0,w,h);ctx.clip();
      const size=o.fontSize??22;ctx.font=`${o.italic?'italic ':''}${o.bold?'bold ':''}${size}px ${o.font??'sans-serif'}`;ctx.textBaseline='top';ctx.textAlign=o.align??'left';
      let y=8;const lineHeight=o.lineHeight??1.4;for(const line of this.textLines(ctx,o)){ctx.fillText(line,ctx.textAlign==='center'?w/2:ctx.textAlign==='right'?w-8:8,y);y+=size*lineHeight;}
      if(o.kind==='link'){ctx.strokeStyle=o.color;ctx.beginPath();ctx.moveTo(8,size+10);ctx.lineTo(w-8,size+10);ctx.stroke();}
    }
    ctx.restore();
  }
}

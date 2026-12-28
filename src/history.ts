import { Item, Notebook, Page, clone } from './model';
export type Snapshot=Pick<Notebook,'pages'|'title'|'cover'|'tags'|'viewport'|'bookmarks'|'audioNotes'>;

function smallEqual(a:unknown,b:unknown):boolean{
  if(a===b)return true;
  if(typeof a!=='object'||typeof b!=='object'||a===null||b===null)return false;
  if(Array.isArray(a)){
    if(!Array.isArray(b)||a.length!==b.length)return false;
    for(let i=0;i<a.length;i++)if(!smallEqual(a[i],b[i]))return false;
    return true;
  }
  if(Array.isArray(b))return false;
  const ao=a as Record<string,unknown>,bo=b as Record<string,unknown>;
  const ak=Object.keys(ao),bk=Object.keys(bo);
  if(ak.length!==bk.length)return false;
  for(const k of ak)if(!(k in bo)||!smallEqual(ao[k],bo[k]))return false;
  return true;
}

function itemScalarEqual(a:Item,b:Item):boolean{
  const ao=a as unknown as Record<string,unknown>,bo=b as unknown as Record<string,unknown>;
  let aCount=0,bCount=0;
  for(const k in ao){
    if(k==='points'||k==='eraseMasks'||k==='frozenInk')continue;
    if(ao[k]===undefined)continue;
    aCount++;
    if(!smallEqual(ao[k],bo[k]))return false;
  }
  for(const k in bo){
    if(k==='points'||k==='eraseMasks'||k==='frozenInk')continue;
    if(bo[k]!==undefined)bCount++;
  }
  return aCount===bCount;
}

function pageMetaEqual(page:Page,meta:Omit<Page,'items'>):boolean{
  const po=page as unknown as Record<string,unknown>,mo=meta as unknown as Record<string,unknown>;
  let pCount=0,mCount=0;
  for(const k in po){
    if(k==='items'||po[k]===undefined)continue;
    pCount++;
    if(!smallEqual(po[k],mo[k]))return false;
  }
  for(const k in mo){
    if(k==='items'||mo[k]===undefined)continue;
    mCount++;
  }
  return pCount===mCount;
}

interface CachedItem{
  points:Item['points'];
  pointsLen:number;
  masks:Item['eraseMasks'];
  masksLen:number;
  ink:Item['frozenInk'];
  inkLen:number;
  copy:Item;
}

interface CachedPage{
  meta:Omit<Page,'items'>;
  itemsRef:Item[];
  itemsLen:number;
  snapshotItems:Item[];
  snapshotPage:Page;
}

/** Share unchanged immutable item and page-metadata copies between history entries without JSON.stringify churn. */
export class SnapshotStore{
  private items=new WeakMap<Item,CachedItem>();
  private pages=new WeakMap<Page,CachedPage>();

  private captureItem(item:Item):Item{
    const cached=this.items.get(item);
    const pointsLen=item.points?.length??0,masksLen=item.eraseMasks?.length??0,inkLen=item.frozenInk?.length??0;
    if(cached&&cached.points===item.points&&cached.pointsLen===pointsLen&&cached.masks===item.eraseMasks&&cached.masksLen===masksLen&&cached.ink===item.frozenInk&&cached.inkLen===inkLen&&itemScalarEqual(item,cached.copy)){
      return cached.copy;
    }
    const copy=clone(item);
    this.items.set(item,{points:item.points,pointsLen,masks:item.eraseMasks,masksLen,ink:item.frozenInk,inkLen,copy});
    return copy;
  }

  capture(book:Notebook):Snapshot{
    return{
      title:book.title,cover:book.cover,tags:[...book.tags],
      ...(book.viewport?{viewport:{...book.viewport}}:{}),
      ...(book.bookmarks?{bookmarks:book.bookmarks.map(bm=>({...bm}))}:{}),
      ...(book.audioNotes?.length?{audioNotes:book.audioNotes.map(a=>({...a}))}:{}),
      pages:book.pages.map(page=>{
        const cached=this.pages.get(page);
        const metaSame=Boolean(cached&&pageMetaEqual(page,cached.meta));
        const liveItems=page.items;
        let itemsSame=Boolean(metaSame&&cached&&cached.itemsRef===liveItems&&cached.itemsLen===liveItems.length);
        let items:Item[];
        if(itemsSame&&cached){
          items=cached.snapshotItems;
          for(let i=0;i<liveItems.length;i++){
            if(this.captureItem(liveItems[i])!==cached.snapshotItems[i]){
              itemsSame=false;
              break;
            }
          }
          if(itemsSame)return cached.snapshotPage;
        }
        items=liveItems.map(item=>this.captureItem(item));
        let meta:Omit<Page,'items'>;
        if(metaSame&&cached){
          meta=cached.meta;
        }else{
          const {items:ignored,...rest}=page;
          meta=clone(rest);
        }
        const snapshotPage:Page={...meta,items};
        this.pages.set(page,{meta,itemsRef:liveItems,itemsLen:liveItems.length,snapshotItems:items,snapshotPage});
        return snapshotPage;
      }),
    };
  }
  clear(){this.items=new WeakMap();this.pages=new WeakMap();}
}
/** Estimate unique retained data without serializing point arrays. */
export function historyWeight(snapshots:Snapshot[]){
  const seen=new Set<Item>();let bytes=0;
  for(const snapshot of snapshots){bytes+=snapshot.pages.length*256;for(const page of snapshot.pages)for(const item of page.items){if(seen.has(item))continue;seen.add(item);bytes+=512+(item.text?.length??0)*2+(item.points?.length??0)*32;for(const polygon of item.eraseMasks??[])for(const ring of polygon)bytes+=ring.length*24;for(const ring of item.frozenInk??[])bytes+=ring.length*24;}}
  return bytes;
}

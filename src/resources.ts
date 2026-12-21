/** Byte/weight bounded LRU. The newest entry is retained only if it fits. */
export class BudgetCache<K,V>{
  private entries=new Map<K,{value:V;weight:number}>();
  private used=0;
  constructor(public budget:number,private dispose?:(value:V)=>void){}
  setBudget(next:number){this.budget=Math.max(0,next);while(this.used>this.budget&&this.entries.size){const oldest=this.entries.keys().next().value!;this.delete(oldest);}}
  get size(){return this.entries.size;}
  get weight(){return this.used;}
  get(key:K){const entry=this.entries.get(key);if(!entry)return;this.entries.delete(key);this.entries.set(key,entry);return entry.value;}
  set(key:K,value:V,weight:number){this.delete(key);if(weight>this.budget)return false;this.entries.set(key,{value,weight});this.used+=weight;while(this.used>this.budget){const oldest=this.entries.keys().next().value!;this.delete(oldest);}return true;}
  delete(key:K){const entry=this.entries.get(key);if(!entry)return;this.entries.delete(key);this.used-=entry.weight;this.dispose?.(entry.value);}
  clear(){for(const key of this.entries.keys())this.delete(key);}
}

/** Limit concurrent raster jobs, and skip queued work whose view was discarded. */
export class RenderQueue{
  private running=0;
  private waiting:(()=>void)[]=[];
  constructor(private limit=2){}
  async run<T>(work:()=>Promise<T>,signal?:AbortSignal):Promise<T>{
    if(signal?.aborted)throw new DOMException('Cancelled','AbortError');
    if(this.running>=this.limit)await new Promise<void>((resolve,reject)=>{
      const ready=()=>{signal?.removeEventListener('abort',abort);resolve();};
      const abort=()=>{const i=this.waiting.indexOf(ready);if(i>=0)this.waiting.splice(i,1);reject(new DOMException('Cancelled','AbortError'));};
      this.waiting.push(ready);signal?.addEventListener('abort',abort,{once:true});
    });
    else this.running++;
    try{if(signal?.aborted)throw new DOMException('Cancelled','AbortError');return await work();}
    finally{const next=this.waiting.shift();if(next)next();else this.running--;}
  }
}

/** Collect all resource keys referenced by a page list. */
export function collectReferencedResources(
  pages: readonly { background?: { resource: string }; items: readonly { resource?: string; pdfNative?: { resource: string } }[] }[],
  into: Set<string>,
): void {
  for (const page of pages) {
    if (page.background?.resource) into.add(page.background.resource);
    for (const item of page.items) {
      if (item.resource) into.add(item.resource);
      if (item.pdfNative?.resource) into.add(item.pdfNative.resource);
    }
  }
}

/** Remove resources not referenced by current pages or retained undo/redo snapshots. */
export function pruneUnusedResources(
  book: { pages: readonly { background?: { resource: string }; items: readonly { resource?: string; pdfNative?: { resource: string } }[] }[]; resources: Record<string, { data?: string; size?: number }> },
  retainedSnapshots: readonly { pages: readonly { background?: { resource: string }; items: readonly { resource?: string; pdfNative?: { resource: string } }[] }[] }[] = [],
): { removed: number; freedBytes: number } {
  const keys = Object.keys(book.resources);
  if (!keys.length) return { removed: 0, freedBytes: 0 };
  const referenced = new Set<string>();
  collectReferencedResources(book.pages, referenced);
  for (const snap of retainedSnapshots) {
    collectReferencedResources(snap.pages, referenced);
  }
  let removed = 0;
  let freedBytes = 0;
  for (const key of keys) {
    if (referenced.has(key)) continue;
    const res = book.resources[key];
    freedBytes += res?.data ? res.data.length : (res?.size ?? 0);
    delete book.resources[key];
    removed++;
  }
  return { removed, freedBytes };
}

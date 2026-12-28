import { Notebook, Page, clone, uid } from './model';

export function copyPages(pages:Page[],source:Notebook,target:Notebook,pageUrl?:(id:string)=>string):Page[]{
  const ids=new Map(pages.map(p=>[p.id,uid()])),resources=new Map<string,string>(),groups=new Map<string,string>();
  const resource=(key:string)=>{
    if(resources.has(key))return resources.get(key)!;
    const value=source.resources[key];if(!value)throw new Error('页面资源缺失');
    const existing=Object.entries(target.resources).find(([,r])=>r===value||(r.type===value.type&&(value.vaultPath?r.vaultPath===value.vaultPath:Boolean(value.data)&&r.data===value.data)));
    const id=existing?.[0]??uid();if(!existing)target.resources[id]=clone(value);resources.set(key,id);return id;
  };
  const crossBook=source!==target;
  return pages.map(original=>{
    const p=clone(original);p.id=ids.get(original.id)!;
    const itemIds=new Map(original.items.map(o=>[o.id,uid()]));
    if(p.background)p.background.resource=resource(p.background.resource);
    for(const o of p.items){o.id=itemIds.get(o.id)!;delete o.pdfAnnotationId;if(crossBook)delete o.recordedAt;if(o.resource)o.resource=resource(o.resource);if(o.pdfNative)o.pdfNative.resource=resource(o.pdfNative.resource);if(o.group){if(!groups.has(o.group))groups.set(o.group,uid());o.group=groups.get(o.group);}}
    for(const o of p.items)for(const key of['startBinding','endBinding']as const){
      const binding=o[key];if(!binding)continue;
      const next=itemIds.get(binding.itemId);
      if(next)binding.itemId=next;else delete o[key];
    }
    for(const link of p.pdfLinks??[]){if(!link.page)continue;const id=ids.get(link.page);if(id)link.page=id;else if(!target.pages.some(p=>p.id===link.page)){if(pageUrl)link.url=pageUrl(link.page);delete link.page;}}
    return p;
  });
}

import { Item, Notebook, clone, uid } from './model';
export interface SelectionClipboard { items:Item[]; resources:Notebook['resources']; }
export function selectionClipboard(items:Item[],book:Notebook):SelectionClipboard {
  const resources:Notebook['resources']=Object.create(null);
  for(const o of items)for(const key of[o.resource,o.pdfNative?.resource])if(key&&book.resources[key])resources[key]=book.resources[key];
  return {items:clone(items),resources:{...resources}};
}
export function pasteItems(clipboard:SelectionClipboard,book:Notebook,offset=20):Item[] {
  const groups=new Map<string,string>(),resources=new Map<string,string>();
  for(const [key,resource]of Object.entries(clipboard.resources)){
    const existing=Object.entries(book.resources).find(([,r])=>r===resource||(r.type===resource.type&&(resource.vaultPath?r.vaultPath===resource.vaultPath:Boolean(resource.data)&&r.data===resource.data)));
    const target=existing?.[0]??uid();resources.set(key,target);if(!existing)book.resources[target]=clone(resource);
  }
  const itemIds=new Map(clipboard.items.map(o=>[o.id,uid()]));
  const pasted=clone(clipboard.items).map(o=>{
    o.id=itemIds.get(o.id)!;o.x+=offset;o.y+=offset;o.locked=false;delete o.pdfAnnotationId;delete o.recordedAt;
    if(o.resource)o.resource=resources.get(o.resource)??o.resource;
    if(o.pdfNative)o.pdfNative.resource=resources.get(o.pdfNative.resource)??o.pdfNative.resource;
    if(o.group){if(!groups.has(o.group))groups.set(o.group,uid());o.group=groups.get(o.group);}
    return o;
  });
  for(const o of pasted)for(const key of['startBinding','endBinding']as const){
    const binding=o[key];if(!binding)continue;
    const next=itemIds.get(binding.itemId);
    if(next)binding.itemId=next;else delete o[key];
  }
  return pasted;
}

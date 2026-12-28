/** Suppress native/Obsidian titles and show a single tooltip after deliberate hover. */
export function installTooltips(){
  const ROOT_SELECTOR='.pb-root,.pb-popover,.pb-notebook-modal';
  let labelId=0;
  const labels=new WeakMap<Element,HTMLElement>();
  const watchedRoots=new Map<Element,MutationObserver>();
  const watchedParents=new Map<Element,MutationObserver>();
  let labelHost:HTMLElement|undefined;
  const ensureLabelHost=()=>{if(!labelHost?.isConnected){labelHost=document.createElement('div');labelHost.hidden=true;labelHost.className='pb-sr-labels';document.body.appendChild(labelHost);}return labelHost;};
  let timer:number|undefined,tip:HTMLElement|undefined,target:HTMLElement|undefined;
  const clear=()=>{if(timer!==undefined)window.clearTimeout(timer);timer=undefined;tip?.remove();tip=undefined;target=undefined;};
  const release=(node:Node)=>{
    if(!(node instanceof Element))return;
    const own=labels.get(node);
    if(own){own.remove();labels.delete(node);}
    if(target&&(node===target||node.contains(target)))clear();
    if(node.childElementCount){
      node.querySelectorAll('[aria-labelledby^="pb-label-"]').forEach(el=>{
        const span=labels.get(el);
        if(span){span.remove();labels.delete(el);}
      });
    }
  };
  const convert=(el:Element)=>{if(!(el instanceof HTMLElement)||!el.closest(ROOT_SELECTOR))return;const aria=el.getAttribute('aria-label'),label=el.getAttribute('title')??aria;if(!label)return;const interactive=el.matches('button,input,select,[role=button]');if(interactive){el.dataset.pbTooltip=label;if(aria){if(!el.dataset.pbPopoverKey)el.dataset.pbPopoverKey=aria;let span=labels.get(el);if(!span?.isConnected){span=document.createElement('span');span.id=`pb-label-${++labelId}`;ensureLabelHost().appendChild(span);labels.set(el,span);}span.textContent=aria;el.setAttribute('aria-labelledby',span.id);}}else el.setAttribute('aria-description',label);el.removeAttribute('title');el.removeAttribute('aria-label');};
  const scanInside=(node:Node)=>{if(!(node instanceof Element))return;convert(node);if(node.childElementCount)node.querySelectorAll('[title],[aria-label]').forEach(convert);};
  const unwatchRoot=(root:Element)=>{
    const obs=watchedRoots.get(root);
    if(obs){obs.disconnect();watchedRoots.delete(root);}
    release(root);
  };
  const pruneDisconnected=()=>{
    for(const root of Array.from(watchedRoots.keys())){
      if(!root.isConnected)unwatchRoot(root);
    }
    for(const [parent,obs] of Array.from(watchedParents.entries())){
      if(!parent.isConnected||!parent.querySelector(ROOT_SELECTOR)){obs.disconnect();watchedParents.delete(parent);}
    }
  };
  const watchRoot=(root:Element)=>{
    if(watchedRoots.has(root))return;
    scanInside(root);
    const scoped=new MutationObserver(records=>{
      for(const r of records){
        if(r.type==='attributes')convert(r.target as Element);
        else{r.removedNodes.forEach(release);r.addedNodes.forEach(scanInside);}
      }
    });
    scoped.observe(root,{subtree:true,childList:true,attributes:true,attributeFilter:['title','aria-label']});
    watchedRoots.set(root,scoped);
    const parent=root.parentElement;
    if(parent&&parent!==document.body&&!watchedParents.has(parent)){
      const parentObs=new MutationObserver(records=>{
        for(const r of records){
          r.removedNodes.forEach(n=>{
            if(!(n instanceof Element))return;
            if(watchedRoots.has(n))unwatchRoot(n);
            else if(n.childElementCount)n.querySelectorAll(ROOT_SELECTOR).forEach(unwatchRoot);
          });
          r.addedNodes.forEach(n=>{
            if(!(n instanceof Element))return;
            if(n.matches(ROOT_SELECTOR))watchRoot(n);
            else if(n.childElementCount)n.querySelectorAll(ROOT_SELECTOR).forEach(watchRoot);
          });
        }
        pruneDisconnected();
      });
      parentObs.observe(parent,{childList:true,subtree:false});
      watchedParents.set(parent,parentObs);
    }
  };
  const inspectTopNode=(node:Node)=>{
    if(!(node instanceof Element))return;
    if(node.matches(ROOT_SELECTOR))watchRoot(node);
    else if(node.classList.contains('modal-container')||node.classList.contains('pb-view-content')){
      node.querySelectorAll(ROOT_SELECTOR).forEach(watchRoot);
    }
  };
  const bodyObserver=new MutationObserver(records=>{
    for(const r of records){
      r.removedNodes.forEach(n=>{
        if(!(n instanceof Element))return;
        if(watchedRoots.has(n))unwatchRoot(n);
        else if(n.childElementCount)n.querySelectorAll(ROOT_SELECTOR).forEach(unwatchRoot);
      });
      r.addedNodes.forEach(inspectTopNode);
    }
    pruneDisconnected();
  });
  bodyObserver.observe(document.body,{childList:true,subtree:false});
  document.querySelectorAll(ROOT_SELECTOR).forEach(watchRoot);
  const ensureFromEvent=(e:Event)=>{
    if(!(e.target instanceof Element))return;
    const container=e.target.closest(ROOT_SELECTOR);
    if(container&&!watchedRoots.has(container)){pruneDisconnected();watchRoot(container);}
  };
  const over=(e:PointerEvent)=>{
    ensureFromEvent(e);
    if(e.pointerType==='touch')return;
    const next=(e.target as Element).closest<HTMLElement>('[data-pb-tooltip]');
    if(next===target)return;
    clear();
    if(!next?.dataset.pbTooltip)return;
    target=next;
    timer=window.setTimeout(()=>{
      if(!next.isConnected)return;
      tip=document.createElement('div');
      tip.className='pb-tooltip';
      tip.role='tooltip';
      tip.textContent=next.dataset.pbTooltip??'';
      document.body.appendChild(tip);
      const b=next.getBoundingClientRect(),r=tip.getBoundingClientRect();
      tip.style.left=`${Math.max(8,Math.min(innerWidth-r.width-8,b.left+(b.width-r.width)/2))}px`;
      tip.style.top=`${b.bottom+r.height+12<innerHeight?b.bottom+8:Math.max(8,b.top-r.height-8)}px`;
    },650);
  };
  const out=(e:PointerEvent)=>{if(target&&!target.contains(e.relatedTarget as Node|null))clear();};
  const events=new AbortController();
  document.addEventListener('pointerover',over,{capture:true,signal:events.signal});
  document.addEventListener('focusin',ensureFromEvent,{capture:true,signal:events.signal});
  document.addEventListener('pointerout',out,{capture:true,signal:events.signal});
  for(const event of ['pointerdown','scroll','keydown'])document.addEventListener(event,clear,{capture:true,signal:events.signal});
  return ()=>{
    clear();
    events.abort();
    bodyObserver.disconnect();
    watchedRoots.forEach(obs=>obs.disconnect());
    watchedRoots.clear();
    watchedParents.forEach(obs=>obs.disconnect());
    watchedParents.clear();
    labelHost?.remove();
    labelHost=undefined;
  };
}

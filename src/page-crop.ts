import { Page, PageMargins } from './model';

export function pageContentRect(page: Page): { x: number; y: number; w: number; h: number } {
  const m = page.backgroundMargins;
  if (!m) return { x: 0, y: 0, w: page.width, h: page.height };
  const w = Math.max(10, page.width - m.left - m.right);
  const h = Math.max(10, page.height - m.top - m.bottom);
  return { x: m.left, y: m.top, w, h };
}

export function expandPageMargins(page: Page, add: Partial<PageMargins>): void {
  const left = Math.max(0, Math.min(2000, Number(add.left) || 0));
  const right = Math.max(0, Math.min(2000, Number(add.right) || 0));
  const top = Math.max(0, Math.min(2000, Number(add.top) || 0));
  const bottom = Math.max(0, Math.min(2000, Number(add.bottom) || 0));
  if (!left && !right && !top && !bottom) return;
  const prev = page.backgroundMargins ?? { left: 0, right: 0, top: 0, bottom: 0 };
  const nextMargins: PageMargins = {
    left: prev.left + left,
    right: prev.right + right,
    top: prev.top + top,
    bottom: prev.bottom + bottom,
  };
  if (nextMargins.left > 4000 || nextMargins.right > 4000 || nextMargins.top > 4000 || nextMargins.bottom > 4000) {
    throw new Error('单侧扩展留白不能超过 4000px。');
  }
  if (page.width + left + right > 10000 || page.height + top + bottom > 10000) {
    throw new Error('扩展后的页面尺寸超出最大限制（10000px）。');
  }
  page.backgroundMargins = nextMargins;
  for (const o of page.items) { o.x += left; o.y += top; }
  for (const link of page.pdfLinks ?? []) { link.x += left; link.y += top; }
  page.width += left + right;
  page.height += top + bottom;
}

export function resetPageMargins(page: Page): void {
  const m = page.backgroundMargins;
  if (!m) return;
  const nextW = Math.max(10, page.width - m.left - m.right);
  const nextH = Math.max(10, page.height - m.top - m.bottom);
  for (const o of page.items) { o.x -= m.left; o.y -= m.top; }
  for (const link of page.pdfLinks ?? []) { link.x -= m.left; link.y -= m.top; }
  page.width = nextW;
  page.height = nextH;
  delete page.backgroundMargins;
}

export function cropPage(page: Page, x: number, y: number, w: number, h: number) {
  if (![x, y, w, h].every(Number.isFinite) || x < 0 || y < 0 || w < 10 || h < 10 || x + w > page.width + 0.001 || y + h > page.height + 0.001) {
    throw new Error('裁切区域必须位于页面内，宽高至少为 10。');
  }
  const m = page.backgroundMargins;
  if (m) {
    const content = pageContentRect(page);
    const interLeft = Math.max(x, content.x);
    const interTop = Math.max(y, content.y);
    const interRight = Math.min(x + w, content.x + content.w);
    const interBottom = Math.min(y + h, content.y + content.h);
    const interW = interRight - interLeft;
    const interH = interBottom - interTop;
    if (interW < 10 || interH < 10) {
      throw new Error('裁切区域必须覆盖至少 10×10 的原始 PDF 内容区。');
    }
    const previous = page.backgroundCrop ?? { x: 0, y: 0, w: 1, h: 1 };
    const u0 = (interLeft - content.x) / content.w;
    const v0 = (interTop - content.y) / content.h;
    const uw = interW / content.w;
    const vh = interH / content.h;
    page.backgroundCrop = {
      x: Math.max(0, Math.min(1, previous.x + u0 * previous.w)),
      y: Math.max(0, Math.min(1, previous.y + v0 * previous.h)),
      w: Math.max(1e-4, Math.min(1 - (previous.x + u0 * previous.w), uw * previous.w)),
      h: Math.max(1e-4, Math.min(1 - (previous.y + v0 * previous.h), vh * previous.h)),
    };
    const nextMargins: PageMargins = {
      left: Math.max(0, interLeft - x),
      right: Math.max(0, (x + w) - interRight),
      top: Math.max(0, interTop - y),
      bottom: Math.max(0, (y + h) - interBottom),
    };
    if (nextMargins.left > 0 || nextMargins.right > 0 || nextMargins.top > 0 || nextMargins.bottom > 0) {
      page.backgroundMargins = nextMargins;
    } else {
      delete page.backgroundMargins;
    }
    for (const o of page.items) { o.x -= x; o.y -= y; }
    for (const link of page.pdfLinks ?? []) { link.x -= x; link.y -= y; }
    page.width = w;
    page.height = h;
    return;
  }
  const previous = page.backgroundCrop ?? { x: 0, y: 0, w: 1, h: 1 };
  page.backgroundCrop = {
    x: previous.x + (x / page.width) * previous.w,
    y: previous.y + (y / page.height) * previous.h,
    w: (w / page.width) * previous.w,
    h: (h / page.height) * previous.h,
  };
  for (const o of page.items) { o.x -= x; o.y -= y; }
  for (const link of page.pdfLinks ?? []) { link.x -= x; link.y -= y; }
  page.width = w;
  page.height = h;
}
export function rotateCrop(page:Page){
  const c=page.backgroundCrop;if(c)page.backgroundCrop={x:1-c.y-c.h,y:c.x,w:c.h,h:c.w};
  const m=page.backgroundMargins;if(m)page.backgroundMargins={left:m.bottom,top:m.left,right:m.top,bottom:m.right};
  for(const link of page.pdfLinks??[]){const x=link.x;link.x=page.height-link.y-link.h;link.y=x;[link.w,link.h]=[link.h,link.w];}
}

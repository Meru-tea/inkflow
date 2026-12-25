import { App, Notice, TFile, normalizePath } from 'obsidian';

export interface ExcerptRect {
  x: number;
  y: number;
  w: number;
  h: number;
}

export interface ExcerptFormatOptions {
  imagePath: string;
  bookTitle: string;
  pageNumber: number;
  pageUrl: string;
  caption?: string;
}

/** Build clean Obsidian Markdown snippet embedding an area excerpt image with a stable backlink. */
export function formatExcerptMarkdown(opts: ExcerptFormatOptions): string {
  const lines = [`![[${normalizePath(opts.imagePath)}]]`];
  const label = `${opts.bookTitle} · 第 ${opts.pageNumber} 页`;
  const note = opts.caption?.trim();
  if (note) {
    lines.push(`> ${note.replace(/\n/g, '\n> ')}`);
    lines.push(`> — [${label}](${opts.pageUrl})`);
  } else {
    lines.push(`> — 摘录自 [${label}](${opts.pageUrl})`);
  }
  return lines.join('\n');
}

/** Crop a rectangular region from a full-page rendered canvas into PNG bytes. */
export async function cropCanvasRegionToPng(
  sourceCanvas: HTMLCanvasElement,
  pageWidth: number,
  pageHeight: number,
  rect: ExcerptRect,
): Promise<Uint8Array> {
  const sx = Math.max(0, Math.round((rect.x / Math.max(1, pageWidth)) * sourceCanvas.width));
  const sy = Math.max(0, Math.round((rect.y / Math.max(1, pageHeight)) * sourceCanvas.height));
  const sw = Math.max(1, Math.min(sourceCanvas.width - sx, Math.round((rect.w / Math.max(1, pageWidth)) * sourceCanvas.width)));
  const sh = Math.max(1, Math.min(sourceCanvas.height - sy, Math.round((rect.h / Math.max(1, pageHeight)) * sourceCanvas.height)));

  const out = document.createElement('canvas');
  out.width = sw;
  out.height = sh;
  const ctx = out.getContext('2d')!;
  ctx.drawImage(sourceCanvas, sx, sy, sw, sh, 0, 0, sw, sh);

  try {
    const blob = await new Promise<Blob>((resolve, reject) => {
      out.toBlob(b => (b ? resolve(b) : reject(new Error('无法编码区域摘录图片'))), 'image/png');
    });
    return new Uint8Array(await blob.arrayBuffer());
  } finally {
    out.width = 1;
    out.height = 1;
  }
}

/** Append an excerpt markdown block into a target Markdown file in the vault. */
export async function appendExcerptToNote(app: App, noteFile: TFile, markdownBlock: string): Promise<void> {
  const existing = await app.vault.read(noteFile);
  const sep = existing.trim().length ? (existing.endsWith('\n\n') ? '' : existing.endsWith('\n') ? '\n' : '\n\n') : '';
  await app.vault.modify(noteFile, `${existing}${sep}${markdownBlock}\n`);
  new Notice(`已追加区域摘录到：${noteFile.path}`);
}

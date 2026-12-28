import { Item, Notebook, normalizeHexColor } from './model';
import { isItemVisibleOnPage } from './layer-model';

export type AnnotationGroupBy = 'page' | 'color' | 'outline';

export interface AnnotationExportOptions {
  filePath: string;
  vaultName: string;
  groupBy?: AnnotationGroupBy;
  includeText?: boolean;
  includeFormulas?: boolean;
  includeOcr?: boolean;
  showResolved?: boolean;
}

export interface CollectedAnnotation {
  pageIndex: number;
  pageId: string;
  pageTitle: string;
  chapter: string;
  itemId: string;
  kind: 'highlight' | 'underline' | 'strikeout' | 'squiggly' | 'sticky' | 'text' | 'formula' | 'ocr';
  color: string;
  text: string;
  comment?: string;
  pageUrl: string;
}

const COLOR_LABELS: Record<string, string> = {
  '#facc15': '黄色重点',
  '#fde047': '黄色重点',
  '#f59e0b': '橙色批注',
  '#fb923c': '橙色批注',
  '#f472b6': '粉色摘录',
  '#ef4444': '红色警示',
  '#dc2626': '红色警示',
  '#4ade80': '绿色要点',
  '#22c55e': '绿色要点',
  '#10b981': '绿色要点',
  '#60a5fa': '蓝色参考',
  '#3b82f6': '蓝色参考',
  '#2563eb': '蓝色参考',
  '#a855f7': '紫色思考',
  '#8b5cf6': '紫色思考',
};

export function colorGroupLabel(hex: string): string {
  const norm = normalizeHexColor(hex, '#facc15');
  return COLOR_LABELS[norm] ?? `批注 (${norm})`;
}

export function buildStablePageUrl(vaultName: string, filePath: string, pageId: string, pageNumber: number): string {
  const qs = `vault=${encodeURIComponent(vaultName)}&file=${encodeURIComponent(filePath)}&page=${encodeURIComponent(pageId)}&pageNum=${pageNumber}`;
  return `obsidian://inkflow?${qs}`;
}

function markupKindOf(o: Item): CollectedAnnotation['kind'] | null {
  if (o.pdfMarkup) {
    const sub = o.pdfMarkup.subtype;
    if (sub === 'Highlight') return 'highlight';
    if (sub === 'Underline') return 'underline';
    if (sub === 'StrikeOut') return 'strikeout';
    if (sub === 'Squiggly') return 'squiggly';
    if (sub === 'Text') return 'sticky';
  }
  if (o.kind === 'sticky') return 'sticky';
  if (o.kind === 'text') return 'text';
  if (o.kind === 'formula') return 'formula';
  return null;
}

function calloutTypeFor(kind: CollectedAnnotation['kind']): string {
  switch (kind) {
    case 'highlight': return 'quote';
    case 'underline': return 'info';
    case 'strikeout': return 'warning';
    case 'squiggly': return 'question';
    case 'sticky': return 'note';
    case 'formula': return 'abstract';
    case 'ocr': return 'summary';
    default: return 'tip';
  }
}

function kindTitleZh(kind: CollectedAnnotation['kind']): string {
  switch (kind) {
    case 'highlight': return '高亮摘录';
    case 'underline': return '下划线';
    case 'strikeout': return '删除线';
    case 'squiggly': return '波浪线';
    case 'sticky': return '便签批注';
    case 'formula': return '数学公式';
    case 'ocr': return '页面识别 / 摘要';
    default: return '文本框笔记';
  }
}

export function collectBookAnnotations(book: Notebook, opts: AnnotationExportOptions): CollectedAnnotation[] {
  const includeText = opts.includeText !== false;
  const includeFormulas = opts.includeFormulas !== false;
  const includeOcr = opts.includeOcr !== false;
  const showResolved = opts.showResolved ?? false;
  const out: CollectedAnnotation[] = [];
  let currentChapter = '未分章节';

  for (let i = 0; i < book.pages.length; i++) {
    const page = book.pages[i];
    const pageNumber = i + 1;
    const pageTitle = page.title.trim() || `第 ${pageNumber} 页`;
    const heading = page.pdfBookmarks?.[0]?.title?.trim() || page.outline?.trim();
    if (heading) currentChapter = heading;
    const chapter = currentChapter;
    const pageUrl = buildStablePageUrl(opts.vaultName, opts.filePath, page.id, pageNumber);

    for (const o of page.items ?? []) {
      if (!isItemVisibleOnPage(o, page, showResolved)) continue;
      const kind = markupKindOf(o);
      if (!kind) continue;
      if (kind === 'text' && !includeText) continue;
      if (kind === 'formula' && !includeFormulas) continue;
      const mainText = (o.text ?? '').trim();
      const comment = (o.pdfMarkup?.contents ?? '').trim();
      if (!mainText && !comment) continue;
      out.push({
        pageIndex: i,
        pageId: page.id,
        pageTitle,
        chapter,
        itemId: o.id,
        kind,
        color: normalizeHexColor(o.color, '#facc15'),
        text: mainText || comment,
        comment: mainText && comment && comment !== mainText ? comment : undefined,
        pageUrl,
      });
    }

    if (includeOcr && page.ocr?.trim()) {
      out.push({
        pageIndex: i,
        pageId: page.id,
        pageTitle,
        chapter,
        itemId: `${page.id}-ocr`,
        kind: 'ocr',
        color: '#64748b',
        text: page.ocr.trim(),
        pageUrl,
      });
    }
  }
  return out;
}

function renderAnnotationBlock(a: CollectedAnnotation): string {
  const callout = calloutTypeFor(a.kind);
  const title = `${kindTitleZh(a.kind)} · [P.${a.pageIndex + 1} ${a.pageTitle}](${a.pageUrl})`;
  const bodyLines: string[] = [];
  if (a.kind === 'formula') {
    bodyLines.push('$$', a.text, '$$');
  } else {
    bodyLines.push(...a.text.replace(/\r/g, '').split('\n'));
  }
  if (a.comment) {
    const commentLines = a.comment.replace(/\r/g, '').split('\n');
    bodyLines.push('', `**批注**：${commentLines[0]}`, ...commentLines.slice(1));
  }
  const quoted = bodyLines.map(line => (line ? `> ${line}` : '>')).join('\n');
  return `> [!${callout}] ${title}\n${quoted}`;
}

export function buildAnnotationMarkdown(book: Notebook, opts: AnnotationExportOptions): string {
  const items = collectBookAnnotations(book, opts);
  const groupBy = opts.groupBy ?? 'page';
  const lines: string[] = [
    `## ${book.title} · InkFlow 批注汇总`,
    '',
    `- 来源：\`${opts.filePath}\``,
    `- 批注条目：${items.length}`,
    '',
  ];

  if (!items.length) {
    lines.push('_当前文档暂无可汇总的文本高亮、便签、公式或页面摘要。_');
    return lines.join('\n');
  }

  const groups = new Map<string, CollectedAnnotation[]>();
  for (const item of items) {
    const key =
      groupBy === 'color'
        ? colorGroupLabel(item.color)
        : groupBy === 'outline'
          ? item.chapter
          : `第 ${item.pageIndex + 1} 页 · ${item.pageTitle}`;
    let bucket = groups.get(key);
    if (!bucket) {
      bucket = [];
      groups.set(key, bucket);
    }
    bucket.push(item);
  }

  for (const [heading, list] of groups) {
    lines.push(`### ${heading}`, '');
    for (const entry of list) {
      lines.push(renderAnnotationBlock(entry), '');
    }
  }

  return lines.join('\n').trimEnd();
}

export function sanitizeSyncId(filePath: string): string {
  return filePath.replace(/[^a-zA-Z0-9_\u4e00-\u9fa5./-]+/g, '_').slice(0, 120) || 'default';
}

/**
 * Incrementally merge generated Markdown into a note between dedicated sync markers,
 * preserving all manual user writing before and after the block.
 */
export function mergeSyncedSection(existingMarkdown: string, syncId: string, generatedBody: string): string {
  const id = sanitizeSyncId(syncId);
  const startMarker = `<!-- inkflow-sync:start:${id} -->`;
  const endMarker = `<!-- inkflow-sync:end:${id} -->`;
  const block = `${startMarker}\n${generatedBody.trim()}\n${endMarker}`;

  const startIdx = existingMarkdown.indexOf(startMarker);
  const endIdx = startIdx >= 0 ? existingMarkdown.indexOf(endMarker, startIdx + startMarker.length) : -1;
  if (startIdx >= 0 && endIdx >= startIdx + startMarker.length) {
    const before = existingMarkdown.slice(0, startIdx);
    const after = existingMarkdown.slice(endIdx + endMarker.length);
    return `${before}${block}${after}`;
  }

  const trimmed = existingMarkdown.trimEnd();
  if (!trimmed) return `${block}\n`;
  return `${trimmed}\n\n${block}\n`;
}

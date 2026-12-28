import { Item, Notebook, Page } from './model';
import { buildStablePageUrl } from './annotation-export';

const ANSWER_LAYER_RE = /答案|遮罩|解答|解析|answer|mask|solution|spoiler/i;

export interface ReviewSnapshot {
  tapeRevealed: Map<string, boolean>;
  layerVisible: Map<string, boolean>;
}

/**
 * Pure state manager for Active Recall / Flashcard Review Mode.
 * Temporarily hides all mask tapes and answer/mask layers without mutating undo history,
 * and restores the exact original state when exiting review mode.
 */
export class ReviewModeSession {
  active = false;
  autoRehideMs = 0;
  private snapshots = new Map<string, ReviewSnapshot>();
  private rehideTimers = new Map<string, number>();

  enter(pages: readonly Page[]): { tapesCovered: number; layersHidden: number } {
    let tapesCovered = 0;
    let layersHidden = 0;
    this.clearTimers();
    this.snapshots.clear();
    for (const page of pages) {
      const snap: ReviewSnapshot = {
        tapeRevealed: new Map(),
        layerVisible: new Map(),
      };
      for (const item of page.items ?? []) {
        if (item.kind === 'tape') {
          snap.tapeRevealed.set(item.id, Boolean(item.revealed));
          if (item.revealed) item.revealed = false;
          tapesCovered++;
        }
      }
      for (const layer of page.layers ?? []) {
        snap.layerVisible.set(layer.id, layer.visible !== false);
        if (ANSWER_LAYER_RE.test(layer.name) && layer.visible !== false) {
          layer.visible = false;
          layersHidden++;
        }
      }
      this.snapshots.set(page.id, snap);
    }
    this.active = true;
    return { tapesCovered, layersHidden };
  }

  exit(pages: readonly Page[]): void {
    this.clearTimers();
    this.restoreOriginal(pages);
    this.snapshots.clear();
    this.active = false;
  }

  private restoreOriginal(pages: readonly Page[]): void {
    for (const page of pages) {
      const snap = this.snapshots.get(page.id);
      if (!snap) continue;
      for (const item of page.items ?? []) {
        if (item.kind === 'tape' && snap.tapeRevealed.has(item.id)) {
          item.revealed = snap.tapeRevealed.get(item.id)!;
        }
      }
      for (const layer of page.layers ?? []) {
        if (snap.layerVisible.has(layer.id)) {
          layer.visible = snap.layerVisible.get(layer.id)!;
        }
      }
    }
  }

  /**
   * Run a synchronous read (e.g. serialization or undo snapshot) against the canonical
   * un-reviewed tape/layer state, then immediately restore the user's live review progress.
   */
  withoutReviewMutations<T>(pages: readonly Page[], fn: () => T): T {
    if (!this.active) return fn();
    const live = new Map<string, ReviewSnapshot>();
    for (const page of pages) {
      const snap = this.snapshots.get(page.id);
      if (!snap) continue;
      const cur: ReviewSnapshot = { tapeRevealed: new Map(), layerVisible: new Map() };
      for (const item of page.items ?? []) {
        if (item.kind === 'tape' && snap.tapeRevealed.has(item.id)) {
          cur.tapeRevealed.set(item.id, Boolean(item.revealed));
        }
      }
      for (const layer of page.layers ?? []) {
        if (snap.layerVisible.has(layer.id)) {
          cur.layerVisible.set(layer.id, layer.visible !== false);
        }
      }
      live.set(page.id, cur);
    }
    this.restoreOriginal(pages);
    try {
      return fn();
    } finally {
      for (const page of pages) {
        const cur = live.get(page.id);
        if (!cur) continue;
        for (const item of page.items ?? []) {
          if (item.kind === 'tape' && cur.tapeRevealed.has(item.id)) {
            item.revealed = cur.tapeRevealed.get(item.id)!;
          }
        }
        for (const layer of page.layers ?? []) {
          if (cur.layerVisible.has(layer.id)) {
            layer.visible = cur.layerVisible.get(layer.id)!;
          }
        }
      }
    }
  }

  /** Re-apply active review masking after Undo/Redo replaces Page object instances. */
  reapplyAfterHistory(pages: readonly Page[]): void {
    if (!this.active) return;
    for (const page of pages) {
      let snap = this.snapshots.get(page.id);
      if (!snap) {
        snap = { tapeRevealed: new Map(), layerVisible: new Map() };
        this.snapshots.set(page.id, snap);
      }
      for (const item of page.items ?? []) {
        if (item.kind === 'tape') {
          if (!snap.tapeRevealed.has(item.id)) snap.tapeRevealed.set(item.id, Boolean(item.revealed));
          item.revealed = false;
        }
      }
      for (const layer of page.layers ?? []) {
        if (!snap.layerVisible.has(layer.id)) snap.layerVisible.set(layer.id, layer.visible !== false);
        if (ANSWER_LAYER_RE.test(layer.name)) layer.visible = false;
      }
    }
  }

  /** Reveal the next still-covered tape on the given page (sorted top-to-bottom, left-to-right). */
  revealNextTape(page: Page, onAutoRehide?: () => void): Item | null {
    const covered = (page.items ?? [])
      .filter(o => o.kind === 'tape' && !o.revealed)
      .sort((a, b) => (Math.abs(a.y - b.y) > 20 ? a.y - b.y : a.x - b.x));
    const next = covered[0];
    if (!next) return null;
    next.revealed = true;
    this.scheduleAutoRehide(next, onAutoRehide);
    return next;
  }

  /** Re-cover all tapes on the given page. */
  coverAllTapes(page: Page): number {
    this.clearTimers();
    let count = 0;
    for (const o of page.items ?? []) {
      if (o.kind === 'tape') {
        o.revealed = false;
        count++;
      }
    }
    return count;
  }

  /** Toggle answer/mask layers visibility during review to peek at answers. */
  toggleAnswerLayers(page: Page): boolean {
    const answerLayers = (page.layers ?? []).filter(l => ANSWER_LAYER_RE.test(l.name));
    if (!answerLayers.length) return false;
    const anyHidden = answerLayers.some(l => !l.visible);
    for (const l of answerLayers) l.visible = anyHidden;
    return anyHidden;
  }

  scheduleAutoRehide(tape: Item, onAutoRehide?: () => void): void {
    const prev = this.rehideTimers.get(tape.id);
    if (prev !== undefined) {
      clearTimeout(prev);
      this.rehideTimers.delete(tape.id);
    }
    if (!this.active || this.autoRehideMs <= 0 || !tape.revealed) return;
    const id = setTimeout(() => {
      this.rehideTimers.delete(tape.id);
      if (!this.active) return;
      tape.revealed = false;
      onAutoRehide?.();
    }, this.autoRehideMs) as unknown as number;
    this.rehideTimers.set(tape.id, id);
  }

  progress(page: Page): { revealed: number; total: number; answerLayerCount: number } {
    let total = 0;
    let revealed = 0;
    for (const o of page.items ?? []) {
      if (o.kind === 'tape') {
        total++;
        if (o.revealed) revealed++;
      }
    }
    const answerLayerCount = (page.layers ?? []).filter(l => ANSWER_LAYER_RE.test(l.name)).length;
    return { revealed, total, answerLayerCount };
  }

  clearTimers(): void {
    for (const id of this.rehideTimers.values()) clearTimeout(id);
    this.rehideTimers.clear();
  }
}

export interface SpacedRepetitionExportOptions {
  filePath: string;
  vaultName: string;
  deckTag?: string;
}

/**
 * Generate Obsidian Spaced Repetition compatible flashcards (`Q :: A` / multiline `?`)
 * from tables, stickies, masked pages, formulas, and page summaries with stable backlinks.
 */
export function buildSpacedRepetitionCards(book: Notebook, opts: SpacedRepetitionExportOptions): {
  markdown: string;
  cardCount: number;
} {
  const deckTag = (opts.deckTag || '#flashcards/inkflow').trim();
  const cards: string[] = [];

  for (let i = 0; i < book.pages.length; i++) {
    const page = book.pages[i];
    const pageNum = i + 1;
    const pageTitle = page.title.trim() || `第 ${pageNum} 页`;
    const url = buildStablePageUrl(opts.vaultName, opts.filePath, page.id, pageNum);
    const ref = `[${book.title} · P.${pageNum}](${url})`;

    // 1. Two-column tables: col 0 = Question, col 1..N = Answer
    for (const o of page.items ?? []) {
      if (o.kind === 'table' && o.cells?.length) {
        for (const row of o.cells) {
          const q = (row[0] ?? '').trim();
          const a = row.slice(1).map(c => c.trim()).filter(Boolean).join(' / ');
          if (q && a) {
            cards.push(`${q} (${ref})\n?\n${a}`);
          }
        }
      }
      // 2. Sticky notes with first line as prompt and remaining lines as answer
      if (o.kind === 'sticky' && o.text?.trim()) {
        const lines = o.text.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean);
        if (lines.length >= 2) {
          cards.push(`${lines[0]} (${ref})\n?\n${lines.slice(1).join('\n')}`);
        } else if (lines.length === 1) {
          cards.push(`${pageTitle}：便签要点 (${ref})\n?\n${lines[0]}`);
        }
      }
      // 3. Formulas
      if (o.kind === 'formula' && o.text?.trim()) {
        cards.push(`${pageTitle}：写出关键公式 (${ref})\n?\n$$\n${o.text.trim()}\n$$`);
      }
    }

    // 4. Pages with mask tapes -> self-test card linking straight to that page
    const tapeCount = (page.items ?? []).filter(o => o.kind === 'tape').length;
    if (tapeCount > 0) {
      const hint = page.ocr?.trim() || page.outline?.trim() || `本页含 ${tapeCount} 处遮罩胶带，点击链接进入复习模式核对答案。`;
      cards.push(`复习回忆：${book.title} · ${pageTitle} (${tapeCount} 处遮罩)\n?\n${hint}\n\n来源：${ref}`);
    }
  }

  const lines = [
    deckTag,
    '',
    `# ${book.title} · 闪卡复习`,
    '',
    cards.length ? cards.join('\n\n') : '_当前笔记本没有可用于生成闪卡的表格、便签、公式或遮罩页。_',
    '',
  ];
  return { markdown: lines.join('\n'), cardCount: cards.length };
}

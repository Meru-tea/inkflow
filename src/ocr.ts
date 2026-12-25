import { App, Modal, Notice, Platform } from 'obsidian';

/**
 * Split a local CLI command template into executable + args without invoking a shell,
 * preventing shell injection while supporting quoted arguments.
 */
export function parseCommandTokens(command: string, inputPath: string): { file: string; args: string[] } | null {
  const tokens: string[] = [];
  let current = '';
  let quote: '"' | "'" | null = null;
  for (let i = 0; i < command.length; i++) {
    const ch = command[i];
    if (quote) {
      if (ch === quote) quote = null;
      else current += ch;
    } else if (ch === '"' || ch === "'") {
      quote = ch;
    } else if (/\s/.test(ch)) {
      if (current) {
        tokens.push(current);
        current = '';
      }
    } else {
      current += ch;
    }
  }
  if (current) tokens.push(current);
  if (!tokens.length) return null;

  let replaced = false;
  const resolved = tokens.map(t => {
    if (t.includes('{input}')) {
      replaced = true;
      return t.replace(/\{input\}/g, inputPath);
    }
    return t;
  });
  if (!replaced) resolved.push(inputPath);
  return { file: resolved[0], args: resolved.slice(1) };
}

/**
 * Run a user-configured local desktop CLI OCR tool (e.g. `tesseract {input} stdout -l chi_sim+eng`)
 * on a rendered page PNG completely offline. Returns recognized plain text.
 */
export async function runLocalCliOcr(commandTemplate: string, pngBytes: Uint8Array): Promise<string> {
  if (Platform.isMobile) {
    throw new Error('移动端不支持外部命令行 OCR，请使用手动摘要编辑。');
  }
  const trimmed = commandTemplate.trim();
  if (!trimmed) {
    throw new Error('请先在设置中配置「本地 OCR 命令」，例如：tesseract {input} stdout -l chi_sim+eng');
  }

  const req = (window as unknown as { require?: (id: string) => unknown }).require;
  if (typeof req !== 'function') {
    throw new Error('当前环境无法调用本地进程，请使用手动页面摘要。');
  }
  const fs = req('fs/promises') as typeof import('fs/promises');
  const os = req('os') as typeof import('os');
  const path = req('path') as typeof import('path');
  const cp = req('child_process') as typeof import('child_process');

  const tmpFile = path.join(os.tmpdir(), `inkflow-ocr-${Date.now()}-${Math.random().toString(36).slice(2, 8)}.png`);
  await fs.writeFile(tmpFile, pngBytes);
  try {
    const parsed = parseCommandTokens(trimmed, tmpFile);
    if (!parsed) throw new Error('无效的本地 OCR 命令');
    const stdout = await new Promise<string>((resolve, reject) => {
      cp.execFile(
        parsed.file,
        parsed.args,
        { timeout: 60000, maxBuffer: 8 * 1024 * 1024 },
        (err, out, stderr) => {
          if (err) reject(new Error(stderr?.trim() || err.message || '本地 OCR 执行失败'));
          else resolve(String(out ?? '').trim());
        },
      );
    });
    return stdout;
  } finally {
    await fs.unlink(tmpFile).catch(() => {});
  }
}

export interface PageOcrModalOptions {
  pageLabel: string;
  initialText: string;
  ocrCommand?: string;
  renderPagePng?: () => Promise<Uint8Array>;
}

/** Modal to edit a page's searchable OCR/handwriting summary, with optional local CLI OCR trigger. */
export function openPageOcrModal(app: App, opts: PageOcrModalOptions): Promise<string | null> {
  return new Promise(resolve => {
    let settled = false;
    const done = (val: string | null) => {
      if (settled) return;
      settled = true;
      resolve(val);
    };

    class PageOcrModal extends Modal {
      onOpen(): void {
        this.titleEl.setText(`页面文字识别 / 摘要 · ${opts.pageLabel}`);
        const wrap = this.contentEl.createDiv({ cls: 'pb-ocr-modal' });
        wrap.createEl('p', {
          cls: 'pb-ocr-hint',
          text: '此处的文字会存入当前页面的可搜索索引（page.ocr），用于本本内搜索、全库检索与 Markdown 批注汇总。',
        });

        const textarea = wrap.createEl('textarea', {
          cls: 'pb-ocr-input',
          attr: { rows: '8', placeholder: '输入手写页关键词、内容摘要，或点击下方「运行本地 OCR」自动识别…' },
        });
        textarea.value = opts.initialText ?? '';

        const actions = wrap.createDiv({ cls: 'pb-form-actions' });
        if (!Platform.isMobile && opts.ocrCommand && opts.renderPagePng) {
          const ocrBtn = actions.createEl('button', { text: '运行本地 OCR', attr: { type: 'button' } });
          ocrBtn.onclick = async () => {
            ocrBtn.disabled = true;
            ocrBtn.textContent = '识别中…';
            try {
              const png = await opts.renderPagePng!();
              const text = await runLocalCliOcr(opts.ocrCommand!, png);
              if (text) {
                textarea.value = textarea.value.trim() ? `${textarea.value.trim()}\n\n${text}` : text;
                new Notice('本地 OCR 识别完成');
              } else {
                new Notice('本地 OCR 未识别到文字');
              }
            } catch (err) {
              new Notice(err instanceof Error ? err.message : String(err));
            } finally {
              ocrBtn.disabled = false;
              ocrBtn.textContent = '运行本地 OCR';
            }
          };
        }

        const cancelBtn = actions.createEl('button', { text: '取消', attr: { type: 'button' } });
        const okBtn = actions.createEl('button', { cls: 'mod-cta', text: '保存摘要', attr: { type: 'button' } });
        cancelBtn.onclick = () => { done(null); this.close(); };
        okBtn.onclick = () => { done(textarea.value.trim()); this.close(); };
      }

      onClose(): void {
        done(null);
      }
    }

    new PageOcrModal(app).open();
  });
}

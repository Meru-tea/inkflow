import { App, Modal, loadMathJax, renderMath } from 'obsidian';
import { normalizeHexColor } from './model';

export interface RenderedFormula {
  latex: string;
  svgBytes: Uint8Array;
  width: number;
  height: number;
  mime: 'image/svg+xml';
}

export const FORMULA_SNIPPETS: readonly { label: string; insert: string }[] = [
  { label: '分数', insert: '\\frac{a}{b}' },
  { label: '根号', insert: '\\sqrt{x}' },
  { label: '求和', insert: '\\sum_{i=1}^{n} x_i' },
  { label: '积分', insert: '\\int_{a}^{b} f(x)\\,dx' },
  { label: '极限', insert: '\\lim_{x \\to 0} \\frac{\\sin x}{x}' },
  { label: '矩阵', insert: '\\begin{pmatrix} a & b \\\\ c & d \\end{pmatrix}' },
  { label: '上下标', insert: 'x_{i}^{2}' },
  { label: 'α β γ', insert: '\\alpha + \\beta = \\gamma' },
];

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

function parseLengthEx(raw: string | null, fallbackEx: number): number {
  if (!raw) return fallbackEx;
  const trimmed = raw.trim();
  const num = Number.parseFloat(trimmed);
  if (!Number.isFinite(num) || num <= 0) return fallbackEx;
  if (trimmed.endsWith('ex')) return num;
  if (trimmed.endsWith('em')) return num * 2;
  if (trimmed.endsWith('px')) return num / 10;
  return num;
}

/**
 * Fallback clean vector SVG when MathJax SVG output is unavailable (e.g. headless test environments).
 */
export function buildFallbackFormulaSvg(latex: string, color = '#111111', fontSize = 22): RenderedFormula {
  const safeColor = normalizeHexColor(color, '#111111');
  const lines = latex.replace(/\r/g, '').split('\n').filter(Boolean);
  const displayLines = lines.length ? lines : [latex.trim() || 'E = mc^2'];
  const maxChars = Math.max(4, ...displayLines.map(l => l.length));
  const width = Math.max(96, Math.min(720, Math.round(maxChars * fontSize * 0.62 + 28)));
  const lineH = Math.round(fontSize * 1.4);
  const height = Math.max(44, displayLines.length * lineH + 18);
  const tspans = displayLines
    .map((line, i) => `<text x="14" y="${Math.round(14 + fontSize + i * lineH)}" font-family="Cambria Math, Times New Roman, Georgia, serif" font-style="italic" font-size="${fontSize}" fill="${safeColor}">${escapeXml(line)}</text>`)
    .join('');
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">${tspans}</svg>`;
  const bytes = new TextEncoder().encode(svg);
  return { latex, svgBytes: bytes, width, height, mime: 'image/svg+xml' };
}

/**
 * Render LaTeX offline via Obsidian's bundled MathJax into a standalone SVG resource
 * that renders identically on Canvas, SVG export, PDF export, and Markdown embeds.
 */
export async function renderLatexToSvg(
  latex: string,
  color = '#111111',
  fontSize = 22,
): Promise<RenderedFormula> {
  const clean = latex.trim();
  const safeColor = normalizeHexColor(color, '#111111');
  if (!clean) return buildFallbackFormulaSvg('E = mc^2', safeColor, fontSize);

  try {
    if (typeof loadMathJax === 'function') await loadMathJax();
    if (typeof renderMath === 'function' && typeof document !== 'undefined') {
      const rendered = renderMath(clean, true);
      const mathjax = (window as unknown as { MathJax?: { startup?: { promise?: Promise<void> } } }).MathJax;
      if (mathjax?.startup?.promise) await mathjax.startup.promise;
      const svgEl = rendered?.querySelector?.('svg') as SVGSVGElement | null;
      if (svgEl) {
        const clone = svgEl.cloneNode(true) as SVGSVGElement;
        clone.setAttribute('xmlns', 'http://www.w3.org/2000/svg');
        clone.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
        const exPx = Math.max(7, fontSize * 0.48);
        const wEx = parseLengthEx(clone.getAttribute('width'), 12);
        const hEx = parseLengthEx(clone.getAttribute('height'), 3.2);
        const width = Math.max(48, Math.min(900, Math.round(wEx * exPx + 16)));
        const height = Math.max(30, Math.min(500, Math.round(hEx * exPx + 12)));
        clone.setAttribute('width', String(width));
        clone.setAttribute('height', String(height));
        clone.style.color = safeColor;
        const inner = clone.innerHTML.replace(/currentColor/g, safeColor);
        const viewBox = clone.getAttribute('viewBox') ?? `0 0 ${width} ${height}`;
        const standalone = `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="${viewBox}" style="color:${safeColor};fill:${safeColor}">${inner}</svg>`;
        const bytes = new TextEncoder().encode(standalone);
        return { latex: clean, svgBytes: bytes, width, height, mime: 'image/svg+xml' };
      }
    }
  } catch {
    // Fall back to clean offline SVG text rendering if MathJax is unavailable or syntax is partial.
  }
  return buildFallbackFormulaSvg(clean, safeColor, fontSize);
}

export interface FormulaModalResult {
  latex: string;
  color: string;
  fontSize: number;
}

export function openFormulaModal(
  app: App,
  initial: Partial<FormulaModalResult> = {},
): Promise<FormulaModalResult | null> {
  return new Promise(resolve => {
    let settled = false;
    const done = (value: FormulaModalResult | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };

    class FormulaModal extends Modal {
      onOpen(): void {
        this.titleEl.setText(initial.latex ? '编辑 LaTeX 公式' : '插入 LaTeX 公式');
        const body = this.contentEl.createDiv({ cls: 'pb-formula-modal' });

        const chips = body.createDiv({ cls: 'pb-formula-chips' });
        const input = body.createEl('textarea', {
          cls: 'pb-formula-input',
          attr: { rows: '3', placeholder: '输入 LaTeX，例如：\\int_0^\\infty e^{-x^2}\\,dx = \\frac{\\sqrt{\\pi}}{2}' },
        });
        input.value = initial.latex ?? '';

        for (const snippet of FORMULA_SNIPPETS) {
          const chip = chips.createEl('button', {
            cls: 'pb-formula-chip',
            text: snippet.label,
            attr: { type: 'button', title: snippet.insert },
          });
          chip.onclick = () => {
            const start = input.selectionStart ?? input.value.length;
            const end = input.selectionEnd ?? input.value.length;
            input.value = input.value.slice(0, start) + snippet.insert + input.value.slice(end);
            input.focus();
            input.setSelectionRange(start + snippet.insert.length, start + snippet.insert.length);
            void updatePreview();
          };
        }

        const controls = body.createDiv({ cls: 'pb-formula-controls' });
        const colorWrap = controls.createEl('label', { cls: 'pb-formula-control' });
        colorWrap.createSpan({ text: '颜色' });
        const colorInput = colorWrap.createEl('input', { attr: { type: 'color' } });
        colorInput.value = normalizeHexColor(initial.color ?? '#111111', '#111111');

        const sizeWrap = controls.createEl('label', { cls: 'pb-formula-control' });
        sizeWrap.createSpan({ text: '字号' });
        const sizeInput = sizeWrap.createEl('input', { attr: { type: 'number', min: '12', max: '72', step: '2' } });
        sizeInput.value = String(initial.fontSize ?? 24);

        const preview = body.createDiv({ cls: 'pb-formula-preview' });
        const updatePreview = async () => {
          preview.empty();
          const code = input.value.trim();
          if (!code) {
            preview.createSpan({ cls: 'pb-formula-empty', text: '公式预览区（本地离线 MathJax）' });
            return;
          }
          try {
            if (typeof loadMathJax === 'function') await loadMathJax();
            if (typeof renderMath === 'function') {
              const el = renderMath(code, true);
              el.style.color = colorInput.value;
              preview.appendChild(el);
              return;
            }
          } catch {}
          preview.createSpan({ text: code });
        };

        input.oninput = () => void updatePreview();
        colorInput.oninput = () => void updatePreview();
        void updatePreview();

        const actions = body.createDiv({ cls: 'pb-form-actions' });
        const cancelBtn = actions.createEl('button', { text: '取消', attr: { type: 'button' } });
        const okBtn = actions.createEl('button', { cls: 'mod-cta', text: '确认插入', attr: { type: 'button' } });
        const submit = () => {
          const latex = input.value.trim();
          if (!latex) return;
          done({
            latex,
            color: normalizeHexColor(colorInput.value, '#111111'),
            fontSize: Math.max(12, Math.min(72, Number(sizeInput.value) || 24)),
          });
          this.close();
        };
        cancelBtn.onclick = () => { done(null); this.close(); };
        okBtn.onclick = submit;
        input.addEventListener('keydown', e => {
          if ((e.metaKey || e.ctrlKey) && e.key === 'Enter') {
            e.preventDefault();
            submit();
          }
        });
        setTimeout(() => input.focus(), 20);
      }

      onClose(): void {
        done(null);
      }
    }

    new FormulaModal(app).open();
  });
}

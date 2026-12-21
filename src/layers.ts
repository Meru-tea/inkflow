import { Setting } from 'obsidian';
import { popover } from './dialogs';
import { icon } from './icons';
import { Layer, Page, uid } from './model';
import { panelHeader, row, section } from './panels';
import { ensurePageLayers, getPageLayers } from './layer-model';

export {
  DEFAULT_LAYER_ID,
  getPageLayers,
  ensurePageLayers,
  activeLayerIdFor,
  itemLayer,
  isItemVisibleOnPage,
  isItemLockedOnPage,
  isActiveLayerWritable,
  sortItemsByLayer,
} from './layer-model';

export interface LayersPopoverOptions {
  page: Page;
  mutate: (fn: () => void) => void;
  onRefresh: () => void;
}

export function openLayersPopover(anchor: HTMLElement, opts: LayersPopoverOptions): void {
  popover(anchor, (panel, close) => {
    panel.addClass('pb-layers-popover');
    const draw = () => {
      panel.empty();
      panelHeader(panel, '图层与遮罩', close);
      const layers = getPageLayers(opts.page);
      const activeId = opts.page.activeLayerId ?? layers[0].id;

      const listGroup = section(panel, '页面图层（上方覆盖下方）');
      // Display top-most layer first in the UI for intuitive visual order.
      for (let idx = layers.length - 1; idx >= 0; idx--) {
        const layer = layers[idx];
        const isActive = layer.id === activeId;
        const count = opts.page.items.filter(o => (o.layerId ?? layers[0].id) === layer.id).length;
        const itemRow = listGroup.createDiv('pb-layer-row');
        itemRow.toggleClass('is-active', isActive);
        itemRow.toggleClass('is-hidden', !layer.visible);

        const mainBtn = itemRow.createEl('button', { cls: 'pb-layer-select' });
        mainBtn.createSpan({ cls: 'pb-layer-name', text: layer.name });
        mainBtn.createSpan({ cls: 'pb-layer-count', text: `${count}` });
        mainBtn.onclick = () => {
          opts.mutate(() => {
            ensurePageLayers(opts.page);
            opts.page.activeLayerId = layer.id;
          });
          draw();
        };

        const controls = itemRow.createDiv('pb-layer-controls');
        const visBtn = controls.createEl('button', {
          cls: 'pb-panel-icon',
          attr: { title: layer.visible ? '隐藏图层' : '显示图层', 'aria-label': layer.visible ? '隐藏图层' : '显示图层' },
        });
        visBtn.setText(layer.visible ? '👁' : '🚫');
        visBtn.onclick = e => {
          e.stopPropagation();
          opts.mutate(() => {
            const list = ensurePageLayers(opts.page);
            const target = list.find(l => l.id === layer.id);
            if (target) target.visible = !target.visible;
          });
          draw();
        };

        const lockBtn = controls.createEl('button', {
          cls: 'pb-panel-icon',
          attr: { title: layer.locked ? '解锁图层' : '锁定图层', 'aria-label': layer.locked ? '解锁图层' : '锁定图层' },
        });
        icon(lockBtn, layer.locked ? 'lock' : 'unlock', 14);
        lockBtn.onclick = e => {
          e.stopPropagation();
          opts.mutate(() => {
            const list = ensurePageLayers(opts.page);
            const target = list.find(l => l.id === layer.id);
            if (target) target.locked = !target.locked;
          });
          draw();
        };

        if (layers.length > 1) {
          const delBtn = controls.createEl('button', {
            cls: 'pb-panel-icon',
            attr: { title: '删除图层（内容并入主层）', 'aria-label': '删除图层' },
          });
          icon(delBtn, 'delete', 14);
          delBtn.onclick = e => {
            e.stopPropagation();
            opts.mutate(() => {
              const list = ensurePageLayers(opts.page);
              if (list.length <= 1) return;
              const remaining = list.filter(l => l.id !== layer.id);
              const fallbackId = remaining[0].id;
              for (const o of opts.page.items) {
                if (o.layerId === layer.id) o.layerId = fallbackId;
              }
              opts.page.layers = remaining;
              if (opts.page.activeLayerId === layer.id) opts.page.activeLayerId = fallbackId;
            });
            draw();
          };
        }
      }

      const addGroup = section(panel, '快速添加图层');
      const addPreset = (name: string) => {
        if (getPageLayers(opts.page).length >= 5) return;
        opts.mutate(() => {
          const list = ensurePageLayers(opts.page);
          const next: Layer = { id: uid(), name, visible: true, locked: false };
          list.push(next);
          opts.page.activeLayerId = next.id;
        });
        draw();
      };
      row(addGroup, '添加「草稿 / 参考层」', () => addPreset('草稿 / 参考层'));
      row(addGroup, '添加「答案 / 遮罩层」', () => addPreset('答案 / 遮罩层'));
      row(addGroup, '新建空白图层', () => addPreset(`图层 ${getPageLayers(opts.page).length + 1}`));

      const tapes = opts.page.items.filter(o => o.kind === 'tape');
      if (tapes.length) {
        const maskGroup = section(panel, '遮罩胶带联动');
        const allRevealed = tapes.every(t => t.revealed);
        row(maskGroup, allRevealed ? '全部盖住遮罩胶带' : '全部揭开遮罩胶带', () => {
          opts.mutate(() => {
            for (const t of opts.page.items) {
              if (t.kind === 'tape' && !t.locked) t.revealed = !allRevealed;
            }
          });
          draw();
        }, `${tapes.length} 条`);
      }

      new Setting(panel).addButton(b => b.setButtonText('完成').setCta().onClick(() => { close(); opts.onRefresh(); }));
    };
    draw();
  });
}

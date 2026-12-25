import { Setting } from 'obsidian';
import { popover } from './dialogs';
import { icon } from './icons';
import { Layer, Page, uid } from './model';
import { panelHeader, row, section, slider } from './panels';
import {
  clearLayer,
  ensurePageLayers,
  getPageLayers,
  isItemLockedOnPage,
  mergeLayerDown,
  moveItemsToLayer,
  moveLayer,
  renameLayer,
  setLayerOpacity,
} from './layer-model';

export {
  DEFAULT_LAYER_ID,
  getPageLayers,
  ensurePageLayers,
  activeLayerIdFor,
  itemLayer,
  itemLayerOpacity,
  effectiveItemOpacity,
  isItemVisibleOnPage,
  isItemLockedOnPage,
  isActiveLayerWritable,
  sortItemsByLayer,
  renameLayer,
  setLayerOpacity,
  moveLayer,
  mergeLayerDown,
  clearLayer,
  moveItemsToLayer,
} from './layer-model';

export interface LayersPopoverOptions {
  page: Page;
  selection?: ReadonlySet<string>;
  mutate: (fn: () => void) => void;
  onRefresh: () => void;
}

export function openLayersPopover(anchor: HTMLElement, opts: LayersPopoverOptions): void {
  popover(anchor, (panel, close) => {
    panel.addClass('pb-layers-popover');
    let expandedId: string | undefined;

    const draw = () => {
      panel.empty();
      panelHeader(panel, '图层与遮罩', close);
      const layers = getPageLayers(opts.page);
      const activeId = opts.page.activeLayerId ?? layers[0].id;
      const selCount = opts.selection?.size ?? 0;

      const listGroup = section(panel, '页面图层（上方覆盖下方）');
      for (let idx = layers.length - 1; idx >= 0; idx--) {
        const layer = layers[idx];
        const isActive = layer.id === activeId;
        const count = opts.page.items.filter(o => (o.layerId ?? layers[0].id) === layer.id).length;
        const opacity = Math.round((layer.opacity ?? 1) * 100);
        const itemWrap = listGroup.createDiv('pb-layer-item');
        const itemRow = itemWrap.createDiv('pb-layer-row');
        itemRow.toggleClass('is-active', isActive);
        itemRow.toggleClass('is-hidden', !layer.visible);

        const mainBtn = itemRow.createEl('button', { cls: 'pb-layer-select' });
        mainBtn.createSpan({ cls: 'pb-layer-name', text: layer.name });
        mainBtn.createSpan({ cls: 'pb-layer-count', text: opacity < 100 ? `${count} · ${opacity}%` : `${count}` });
        mainBtn.onclick = () => {
          opts.mutate(() => {
            ensurePageLayers(opts.page);
            opts.page.activeLayerId = layer.id;
          });
          draw();
        };

        const controls = itemRow.createDiv('pb-layer-controls');
        if (layers.length > 1) {
          const upBtn = controls.createEl('button', {
            cls: 'pb-panel-icon',
            text: '↑',
            attr: { title: '上移图层', 'aria-label': '上移图层' },
          });
          upBtn.disabled = idx >= layers.length - 1;
          upBtn.onclick = e => {
            e.stopPropagation();
            opts.mutate(() => { moveLayer(opts.page, layer.id, 1); });
            draw();
          };
          const downBtn = controls.createEl('button', {
            cls: 'pb-panel-icon',
            text: '↓',
            attr: { title: '下移图层', 'aria-label': '下移图层' },
          });
          downBtn.disabled = idx <= 0;
          downBtn.onclick = e => {
            e.stopPropagation();
            opts.mutate(() => { moveLayer(opts.page, layer.id, -1); });
            draw();
          };
        }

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

        const cfgBtn = controls.createEl('button', {
          cls: 'pb-panel-icon',
          attr: { title: '图层设置（重命名、透明度、合并、清空）', 'aria-label': '图层设置' },
        });
        icon(cfgBtn, 'settings', 14);
        cfgBtn.onclick = e => {
          e.stopPropagation();
          expandedId = expandedId === layer.id ? undefined : layer.id;
          draw();
        };

        if (expandedId === layer.id) {
          const detail = itemWrap.createDiv('pb-layer-detail');
          const renameRow = detail.createDiv('pb-layer-rename');
          const input = renameRow.createEl('input', { attr: { type: 'text', value: layer.name, placeholder: '图层名称' } });
          const saveName = () => {
            if (input.value.trim() && input.value.trim() !== layer.name) {
              opts.mutate(() => { renameLayer(opts.page, layer.id, input.value); });
              draw();
            }
          };
          input.addEventListener('keydown', e => {
            if (e.key === 'Enter') { e.preventDefault(); saveName(); }
          });
          const saveBtn = renameRow.createEl('button', { cls: 'pb-batch-mini', text: '改名' });
          saveBtn.onclick = saveName;

          slider(detail, '图层透明度', opacity, 10, 100, 5, v => {
            opts.mutate(() => { setLayerOpacity(opts.page, layer.id, v / 100); });
          }, v => `${Math.round(v)}%`);

          const miniActions = detail.createDiv('pb-layer-actions');
          if (selCount > 0 && !layer.locked) {
            const moveSel = miniActions.createEl('button', { cls: 'pb-batch-action', text: `移入选区(${selCount})` });
            moveSel.onclick = () => {
              opts.mutate(() => { moveItemsToLayer(opts.page, opts.selection!, layer.id); });
              draw();
            };
          }
          if (idx > 0) {
            const mergeBtn = miniActions.createEl('button', { cls: 'pb-batch-action', text: '向下合并' });
            mergeBtn.onclick = () => {
              opts.mutate(() => { mergeLayerDown(opts.page, layer.id); });
              expandedId = undefined;
              draw();
            };
          }
          if (count > 0 && !layer.locked) {
            const clearBtn = miniActions.createEl('button', { cls: 'pb-batch-action is-danger', text: '清空此层' });
            clearBtn.onclick = () => {
              opts.mutate(() => { clearLayer(opts.page, layer.id); });
              draw();
            };
          }
          if (layers.length > 1) {
            const delBtn = miniActions.createEl('button', { cls: 'pb-batch-action is-danger', text: '删除图层' });
            delBtn.onclick = () => {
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
              expandedId = undefined;
              draw();
            };
          }
        }
      }

      const addGroup = section(panel, '快速添加图层');
      const addPreset = (name: string) => {
        if (getPageLayers(opts.page).length >= 5) return;
        opts.mutate(() => {
          const list = ensurePageLayers(opts.page);
          const next: Layer = { id: uid(), name, visible: true, locked: false, opacity: 1 };
          list.push(next);
          opts.page.activeLayerId = next.id;
        });
        draw();
      };
      row(addGroup, '添加「草稿 / 参考层」', () => addPreset('草稿 / 参考层'));
      row(addGroup, '添加「答案 / 遮罩层」', () => addPreset('答案 / 遮罩层'));
      row(addGroup, '新建空白图层', () => addPreset(`图层 ${getPageLayers(opts.page).length + 1}`));

      const tapes = opts.page.items.filter(o => o.kind === 'tape' && !isItemLockedOnPage(o, opts.page));
      if (tapes.length) {
        const maskGroup = section(panel, '遮罩胶带联动');
        const allRevealed = tapes.every(t => t.revealed);
        row(maskGroup, allRevealed ? '全部盖住遮罩胶带' : '全部揭开遮罩胶带', () => {
          opts.mutate(() => {
            for (const t of opts.page.items) {
              if (t.kind === 'tape' && !isItemLockedOnPage(t, opts.page)) t.revealed = !allRevealed;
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

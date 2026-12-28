import { App, Notice, TFile, normalizePath } from 'obsidian';
import { AudioNote, Item, uid } from './model';

export function formatAudioTime(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 0) return '00:00';
  const clamped = Math.max(0, Math.floor(ms / 1000));
  const hrs = Math.floor(clamped / 3600);
  const min = Math.floor((clamped % 3600) / 60);
  const sec = clamped % 60;
  if (hrs > 0) return `${hrs}:${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
  return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

/** Return IDs of items on a page that were written up to or actively during `currentMs` for a given audio note. */
export function findItemsAtAudioTime(
  items: readonly Item[],
  audioId: string,
  currentMs: number,
  activeWindowMs = 1500,
): { activeIds: Set<string>; writtenIds: Set<string>; allTrackedIds: Set<string> } {
  const activeIds = new Set<string>();
  const writtenIds = new Set<string>();
  const allTrackedIds = new Set<string>();
  for (const o of items) {
    const rec = o.recordedAt;
    if (!rec || rec.audioId !== audioId) continue;
    allTrackedIds.add(o.id);
    if (rec.startMs <= currentMs) writtenIds.add(o.id);
    if (currentMs >= rec.startMs - 200 && currentMs <= rec.endMs + activeWindowMs) {
      activeIds.add(o.id);
    }
  }
  return { activeIds, writtenIds, allTrackedIds };
}

function preferredAudioMime(): { mime: string; ext: string } {
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    if (MediaRecorder.isTypeSupported('audio/webm;codecs=opus')) return { mime: 'audio/webm;codecs=opus', ext: 'webm' };
    if (MediaRecorder.isTypeSupported('audio/webm')) return { mime: 'audio/webm', ext: 'webm' };
    if (MediaRecorder.isTypeSupported('audio/mp4')) return { mime: 'audio/mp4', ext: 'm4a' };
    if (MediaRecorder.isTypeSupported('audio/ogg;codecs=opus')) return { mime: 'audio/ogg;codecs=opus', ext: 'ogg' };
  }
  return { mime: 'audio/webm', ext: 'webm' };
}

export interface AudioRecordingSession {
  audioId: string;
  startedAt: number;
  elapsedMs: () => number;
  stop: () => Promise<{ bytes: Uint8Array; mime: string; ext: string; durationMs: number }>;
  cancel: () => void;
}

/** Start a completely offline microphone recording session using browser/Electron MediaRecorder. */
export async function startLocalAudioRecording(): Promise<AudioRecordingSession> {
  if (typeof navigator === 'undefined' || !navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
    throw new Error('当前环境不支持本地麦克风录音。');
  }
  const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
  const stopTracks = () => {
    for (const track of stream.getTracks()) {
      try { track.stop(); } catch {}
    }
  };
  const { mime, ext } = preferredAudioMime();
  let recorder: MediaRecorder;
  try {
    recorder = new MediaRecorder(stream, mime ? { mimeType: mime } : undefined);
  } catch (err) {
    stopTracks();
    throw err;
  }
  const chunks: Blob[] = [];
  const audioId = uid();
  const startedAt = Date.now();
  let stopped = false;

  recorder.ondataavailable = ev => {
    if (ev.data && ev.data.size > 0) chunks.push(ev.data);
  };

  try {
    recorder.start(500);
  } catch (err) {
    stopTracks();
    throw err;
  }

  return {
    audioId,
    startedAt,
    elapsedMs: () => Math.max(0, Date.now() - startedAt),
    stop: () => new Promise((resolve, reject) => {
      if (stopped) {
        reject(new Error('录音已结束'));
        return;
      }
      stopped = true;
      recorder.onerror = () => {
        stopTracks();
        reject(new Error('录音过程中发生错误'));
      };
      recorder.onstop = async () => {
        stopTracks();
        try {
          const blob = new Blob(chunks, { type: recorder.mimeType || mime });
          const bytes = new Uint8Array(await blob.arrayBuffer());
          resolve({
            bytes,
            mime: recorder.mimeType || mime,
            ext,
            durationMs: Math.max(200, Date.now() - startedAt),
          });
        } catch (err) {
          reject(err);
        }
      };
      try {
        recorder.stop();
      } catch (err) {
        stopTracks();
        reject(err);
      }
    }),
    cancel: () => {
      if (stopped) return;
      stopped = true;
      try { recorder.stop(); } catch {}
      stopTracks();
    },
  };
}

export interface AudioReplayBarCallbacks {
  getAudioNotes: () => AudioNote[];
  getResourceUrl: (vaultPath: string) => string | null;
  onTimeUpdate: (audioId: string | null, currentMs: number, playing: boolean) => void;
  onToggleRecord: () => void;
  onDeleteAudio: (audioId: string) => void;
  onClose: () => void;
}

/** Floating audio player & ink replay dock attached to the view stage. */
export class AudioReplayBar {
  readonly el: HTMLDivElement;
  private audioEl: HTMLAudioElement;
  private selectEl: HTMLSelectElement;
  private playBtn: HTMLButtonElement;
  private recBtn: HTMLButtonElement;
  private seekEl: HTMLInputElement;
  private timeEl: HTMLSpanElement;
  private statusEl: HTMLSpanElement;
  private currentAudioId: string | null = null;
  private recording = false;
  private recordTimer?: number;
  private recordElapsed?: () => number;
  private pendingSeekHandler?: () => void;

  constructor(host: HTMLElement, private callbacks: AudioReplayBarCallbacks) {
    this.el = host.createDiv({ cls: 'pb-audio-bar is-hidden' });
    this.audioEl = document.createElement('audio');
    this.audioEl.preload = 'metadata';

    this.recBtn = this.el.createEl('button', { cls: 'pb-audio-btn pb-audio-rec', text: '● 录音', attr: { type: 'button', title: '开始/停止录音并与笔迹关联' } });
    this.selectEl = this.el.createEl('select', { cls: 'pb-audio-select', attr: { 'aria-label': '选择录音' } });
    this.playBtn = this.el.createEl('button', { cls: 'pb-audio-btn', text: '▶ 播放', attr: { type: 'button' } });
    this.seekEl = this.el.createEl('input', { cls: 'pb-audio-seek', attr: { type: 'range', min: '0', max: '1000', value: '0' } });
    this.timeEl = this.el.createSpan({ cls: 'pb-audio-time', text: '00:00 / 00:00' });
    this.statusEl = this.el.createSpan({ cls: 'pb-audio-status', text: '点击带时间戳的笔迹可跳转回放' });
    const delBtn = this.el.createEl('button', { cls: 'pb-audio-btn', text: '删除', attr: { type: 'button', title: '移除当前选中录音引用' } });
    const closeBtn = this.el.createEl('button', { cls: 'pb-audio-btn', text: '×', attr: { type: 'button', title: '收起录音栏' } });

    this.recBtn.onclick = () => this.callbacks.onToggleRecord();
    this.selectEl.onchange = () => this.loadAudio(this.selectEl.value || null, false);
    this.playBtn.onclick = () => {
      if (!this.currentAudioId) return;
      if (this.audioEl.paused) void this.audioEl.play().catch(() => new Notice('无法播放该录音文件'));
      else this.audioEl.pause();
    };
    this.seekEl.oninput = () => {
      const targetSec = Number(this.seekEl.value) / 1000;
      if (Number.isFinite(targetSec)) this.audioEl.currentTime = targetSec;
      this.emitProgress();
    };
    delBtn.onclick = () => {
      if (!this.currentAudioId) return;
      this.audioEl.pause();
      const id = this.currentAudioId;
      this.currentAudioId = null;
      this.callbacks.onDeleteAudio(id);
      this.refresh();
    };
    closeBtn.onclick = () => {
      this.audioEl.pause();
      this.hide();
      this.callbacks.onClose();
    };

    const onAudioChange = () => {
      this.playBtn.textContent = this.audioEl.paused ? '▶ 播放' : '⏸ 暂停';
      this.emitProgress();
    };
    this.audioEl.addEventListener('timeupdate', onAudioChange);
    this.audioEl.addEventListener('play', onAudioChange);
    this.audioEl.addEventListener('pause', onAudioChange);
    this.audioEl.addEventListener('ended', onAudioChange);
    this.audioEl.addEventListener('loadedmetadata', () => {
      const durMs = this.resolveDurationMs();
      this.seekEl.max = String(Math.max(1000, durMs));
      this.emitProgress();
    });
  }

  private resolveDurationMs(): number {
    const note = this.callbacks.getAudioNotes().find(n => n.id === this.currentAudioId);
    const noteDur = note && Number.isFinite(note.durationMs) && note.durationMs > 0 ? note.durationMs : 0;
    const rawDur = this.audioEl.duration;
    const mediaDur = Number.isFinite(rawDur) && rawDur > 0 ? Math.round(rawDur * 1000) : 0;
    return Math.max(noteDur, mediaDur);
  }

  private clearPendingSeek(): void {
    if (this.pendingSeekHandler) {
      this.audioEl.removeEventListener('loadedmetadata', this.pendingSeekHandler);
      this.pendingSeekHandler = undefined;
    }
  }

  get visible(): boolean {
    return !this.el.classList.contains('is-hidden');
  }

  show(): void {
    this.el.removeClass('is-hidden');
    this.refresh();
  }

  hide(): void {
    this.el.addClass('is-hidden');
    this.callbacks.onTimeUpdate(null, 0, false);
  }

  setRecording(active: boolean, elapsedFn?: () => number): void {
    this.recording = active;
    this.recordElapsed = elapsedFn;
    if (this.recordTimer) {
      window.clearInterval(this.recordTimer);
      this.recordTimer = undefined;
    }
    this.recBtn.toggleClass('is-recording', active);
    this.recBtn.textContent = active ? '■ 停止录音' : '● 录音';
    if (active) {
      this.show();
      this.statusEl.textContent = '录音中：此时落笔将自动绑定时间轴…';
      this.recordTimer = window.setInterval(() => {
        if (this.recordElapsed) this.timeEl.textContent = `● ${formatAudioTime(this.recordElapsed())}`;
      }, 250);
    } else {
      this.statusEl.textContent = '点击带时间戳的笔迹可跳转回放';
      this.refresh();
    }
  }

  refresh(): void {
    const notes = this.callbacks.getAudioNotes();
    this.selectEl.empty();
    if (!notes.length) {
      this.selectEl.createEl('option', { value: '', text: '暂无录音（点击左侧录音）' });
      this.loadAudio(null, false);
      this.playBtn.disabled = true;
      this.seekEl.disabled = true;
      if (!this.recording) this.timeEl.textContent = '00:00 / 00:00';
      return;
    }
    this.playBtn.disabled = false;
    this.seekEl.disabled = false;
    for (const note of notes) {
      this.selectEl.createEl('option', {
        value: note.id,
        text: `${note.title} (${formatAudioTime(note.durationMs)})`,
      });
    }
    const targetId = this.currentAudioId && notes.some(n => n.id === this.currentAudioId)
      ? this.currentAudioId
      : notes[notes.length - 1].id;
    this.selectEl.value = targetId;
    if (this.currentAudioId !== targetId) this.loadAudio(targetId, false);
  }

  seekTo(audioId: string, startMs: number, autoPlay = true): boolean {
    const notes = this.callbacks.getAudioNotes();
    if (!notes.some(n => n.id === audioId)) return false;
    this.show();
    if (this.currentAudioId !== audioId) this.loadAudio(audioId, false);
    this.selectEl.value = audioId;
    this.clearPendingSeek();
    const targetSec = Number.isFinite(startMs) ? Math.max(0, startMs / 1000) : 0;
    const applySeek = () => {
      this.clearPendingSeek();
      try { this.audioEl.currentTime = targetSec; } catch {}
      this.emitProgress();
      if (autoPlay) void this.audioEl.play().catch(() => {});
    };
    if (this.audioEl.readyState >= 1) applySeek();
    else {
      this.pendingSeekHandler = applySeek;
      this.audioEl.addEventListener('loadedmetadata', applySeek, { once: true });
    }
    return true;
  }

  private loadAudio(audioId: string | null, autoPlay: boolean): void {
    this.clearPendingSeek();
    this.audioEl.pause();
    this.currentAudioId = audioId;
    if (!audioId) {
      this.audioEl.removeAttribute('src');
      try { this.audioEl.load(); } catch {}
      this.callbacks.onTimeUpdate(null, 0, false);
      return;
    }
    const note = this.callbacks.getAudioNotes().find(n => n.id === audioId);
    if (!note) return;
    const url = this.callbacks.getResourceUrl(note.vaultPath);
    if (!url) {
      new Notice(`找不到录音文件：${note.vaultPath}`);
      return;
    }
    this.audioEl.src = url;
    this.seekEl.max = String(Math.max(1000, note.durationMs));
    this.seekEl.value = '0';
    this.timeEl.textContent = `00:00 / ${formatAudioTime(note.durationMs)}`;
    if (autoPlay) void this.audioEl.play().catch(() => {});
  }

  private emitProgress(): void {
    if (this.recording) return;
    const rawCur = this.audioEl.currentTime;
    const curMs = Number.isFinite(rawCur) && rawCur > 0 ? Math.round(rawCur * 1000) : 0;
    const durMs = this.resolveDurationMs();
    const sliderMax = Math.max(1000, durMs);
    this.seekEl.max = String(sliderMax);
    this.seekEl.value = String(Math.min(sliderMax, curMs));
    this.timeEl.textContent = `${formatAudioTime(curMs)} / ${formatAudioTime(durMs)}`;
    this.callbacks.onTimeUpdate(this.currentAudioId, curMs, !this.audioEl.paused);
  }

  destroy(): void {
    this.clearPendingSeek();
    if (this.recordTimer) window.clearInterval(this.recordTimer);
    this.audioEl.pause();
    this.audioEl.removeAttribute('src');
    try { this.audioEl.load(); } catch {}
    this.el.remove();
  }
}

export function resolveVaultResourceUrl(app: App, vaultPath: string): string | null {
  const norm = normalizePath(vaultPath);
  const file = app.vault.getAbstractFileByPath(norm);
  if (file instanceof TFile) return app.vault.getResourcePath(file);
  if (typeof app.vault.adapter?.getResourcePath === 'function') {
    return app.vault.adapter.getResourcePath(norm);
  }
  return null;
}

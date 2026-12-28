import { App, normalizePath } from 'obsidian';
import { LEGACY_NOTEBOOK_EXT, NOTEBOOK_EXT, Notebook, parseBook } from './model';

export const DEFAULT_SIDECAR_FOLDER = '.inkflow-annotations';
export const LEGACY_SIDECAR_FOLDER = '.penbook-annotations';

function hashPath(input: string): string {
  // Dual 32-bit FNV-1a hashes combined into 12 hex chars for deterministic collision-resistant filenames.
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < input.length; i++) {
    const c = input.charCodeAt(i);
    h1 ^= c;
    h1 = Math.imul(h1, 0x01000193);
    h2 ^= c + i;
    h2 = Math.imul(h2, 0x85ebca6b);
  }
  return (h1 >>> 0).toString(16).padStart(8, '0') + ((h2 >>> 0) & 0xffff).toString(16).padStart(4, '0');
}

export function sanitizeFolder(folder?: string): string {
  const cleaned = normalizePath(folder?.trim() || DEFAULT_SIDECAR_FOLDER).replace(/^\/+|\/+$/g, '');
  return cleaned || DEFAULT_SIDECAR_FOLDER;
}

function sidecarFileName(pdfPath: string, ext: string): string {
  const normalized = normalizePath(pdfPath);
  const baseName = normalized.split('/').pop()?.replace(/\.pdf$/i, '') || 'pdf';
  const safeBase = baseName.replace(/[\\/:*?"<>|#\[\]\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'pdf';
  return `${safeBase}-${hashPath(normalized)}.${ext}`;
}

export function sidecarPathForPdf(pdfPath: string, folder?: string): string {
  const dir = sanitizeFolder(folder);
  return normalizePath(`${dir}/${sidecarFileName(pdfPath, NOTEBOOK_EXT)}`);
}

function candidateSidecarPaths(pdfPath: string, folder?: string): string[] {
  const dir = sanitizeFolder(folder);
  const candidates = [
    normalizePath(`${dir}/${sidecarFileName(pdfPath, NOTEBOOK_EXT)}`),
    normalizePath(`${dir}/${sidecarFileName(pdfPath, LEGACY_NOTEBOOK_EXT)}`),
  ];
  if (dir !== LEGACY_SIDECAR_FOLDER) {
    candidates.push(normalizePath(`${LEGACY_SIDECAR_FOLDER}/${sidecarFileName(pdfPath, LEGACY_NOTEBOOK_EXT)}`));
    candidates.push(normalizePath(`${LEGACY_SIDECAR_FOLDER}/${sidecarFileName(pdfPath, NOTEBOOK_EXT)}`));
  }
  return [...new Set(candidates)];
}

export async function ensureAdapterFolder(app: App, folderPath: string): Promise<void> {
  const parts = normalizePath(folderPath).split('/').filter(Boolean);
  let current = '';
  for (const part of parts) {
    current = current ? `${current}/${part}` : part;
    if (!(await app.vault.adapter.exists(current))) {
      await app.vault.adapter.mkdir(current);
    }
  }
}

export async function readPdfSidecar(app: App, pdfPath: string, folder?: string): Promise<string | null> {
  for (const path of candidateSidecarPaths(pdfPath, folder)) {
    if (await app.vault.adapter.exists(path)) {
      return await app.vault.adapter.read(path);
    }
  }
  return null;
}

export async function hasPdfSidecar(app: App, pdfPath: string, folder?: string): Promise<boolean> {
  for (const path of candidateSidecarPaths(pdfPath, folder)) {
    if (await app.vault.adapter.exists(path)) return true;
  }
  return false;
}

export async function statPdfSidecarMtime(app: App, pdfPath: string, folder?: string): Promise<number> {
  const adapter = app.vault?.adapter;
  if (!adapter) return 0;
  for (const path of candidateSidecarPaths(pdfPath, folder)) {
    if (await adapter.exists(path)) {
      if (typeof adapter.stat === 'function') {
        try {
          const st = await adapter.stat(path);
          if (st && Number.isFinite(st.mtime)) return st.mtime;
        } catch { /* Fallback to presence marker. */ }
      }
      return 1;
    }
  }
  return 0;
}

export async function removePdfSidecar(app: App, pdfPath: string, folder?: string, keepPath?: string): Promise<void> {
  const keepNorm = keepPath ? normalizePath(keepPath) : undefined;
  for (const path of candidateSidecarPaths(pdfPath, folder)) {
    if (keepNorm && normalizePath(path) === keepNorm) continue;
    if (await app.vault.adapter.exists(path)) {
      await app.vault.adapter.remove(path);
    }
  }
}

export async function writePdfSidecar(app: App, pdfPath: string, data: string, folder?: string): Promise<string> {
  const dir = sanitizeFolder(folder);
  await ensureAdapterFolder(app, dir);
  const path = sidecarPathForPdf(pdfPath, folder);
  await app.vault.adapter.write(path, data);
  return path;
}

export async function migratePdfSidecar(app: App, oldPdfPath: string, newPdfPath: string, folder?: string): Promise<boolean> {
  const oldNorm = normalizePath(oldPdfPath);
  const newNorm = normalizePath(newPdfPath);
  if (oldNorm === newNorm) return false;
  let oldSidecar: string | undefined;
  for (const candidate of candidateSidecarPaths(oldNorm, folder)) {
    if (await app.vault.adapter.exists(candidate)) {
      oldSidecar = candidate;
      break;
    }
  }
  if (!oldSidecar) return false;
  try {
    const raw = await app.vault.adapter.read(oldSidecar);
    const book: Notebook = parseBook(raw);
    const newName = newNorm.split('/').pop() || book.title;
    for (const resource of Object.values(book.resources)) {
      if (resource.type === 'pdf' && resource.vaultPath && normalizePath(resource.vaultPath) === oldNorm) {
        resource.vaultPath = newNorm;
        resource.name = newName;
      }
    }
    book.title = newName.replace(/\.pdf$/i, '') || book.title;
    const target = sidecarPathForPdf(newNorm, folder);
    const hadTarget = await app.vault.adapter.exists(target);
    if (hadTarget) {
      try {
        const newer: Notebook = parseBook(await app.vault.adapter.read(target));
        if (new Date(newer.modified).getTime() >= new Date(book.modified).getTime()) return true;
      } catch { /* Corrupt target: replace it with the valid old sidecar. */ }
    }
    const newSidecar = await writePdfSidecar(app, newNorm, JSON.stringify(book), folder);
    if (!hadTarget && newSidecar !== oldSidecar && (await app.vault.adapter.exists(oldSidecar))) {
      await app.vault.adapter.remove(oldSidecar);
    }
    return true;
  } catch (error) {
    console.error('InkFlow: failed to migrate PDF sidecar on rename', error);
    return false;
  }
}

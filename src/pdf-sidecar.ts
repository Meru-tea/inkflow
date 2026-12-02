import { App, normalizePath } from 'obsidian';
import { Notebook, parseBook } from './model';

function hashPath(input: string): string {
  // Dual 32-bit FNV-1a hashes combined into 12 base36/hex chars for deterministic collision-resistant filenames.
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
  const cleaned = normalizePath(folder?.trim() || '.penbook-annotations').replace(/^\/+|\/+$/g, '');
  return cleaned || '.penbook-annotations';
}

export function sidecarPathForPdf(pdfPath: string, folder?: string): string {
  const normalized = normalizePath(pdfPath);
  const baseName = normalized.split('/').pop()?.replace(/\.pdf$/i, '') || 'pdf';
  const safeBase = baseName.replace(/[\\/:*?"<>|#\[\]\s]+/g, '-').replace(/^-+|-+$/g, '').slice(0, 48) || 'pdf';
  const dir = sanitizeFolder(folder);
  return normalizePath(`${dir}/${safeBase}-${hashPath(normalized)}.penbook`);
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
  const path = sidecarPathForPdf(pdfPath, folder);
  if (!(await app.vault.adapter.exists(path))) return null;
  return await app.vault.adapter.read(path);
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
  const oldSidecar = sidecarPathForPdf(oldNorm, folder);
  if (!(await app.vault.adapter.exists(oldSidecar))) return false;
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
    book.modified = new Date().toISOString();
    const newSidecar = await writePdfSidecar(app, newNorm, JSON.stringify(book), folder);
    if (newSidecar !== oldSidecar && (await app.vault.adapter.exists(oldSidecar))) {
      await app.vault.adapter.remove(oldSidecar);
    }
    return true;
  } catch (error) {
    console.error('Penbook: failed to migrate PDF sidecar on rename', error);
    return false;
  }
}

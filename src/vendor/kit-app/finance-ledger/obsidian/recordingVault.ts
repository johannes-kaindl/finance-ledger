// vendored from obsidian-kit@0.149.0, src/apps/finance-ledger/obsidian/recordingVault.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Ein `VaultPort`, der mitschreibt, welche Dateien ein Lauf anlegt und ändert. Als Probelauf (`keep: false`) schreibt er nichts auf die
// Platte: was der Lauf schreibt, liegt im Speicher, und spätere Lesezugriffe desselben Laufs sehen es dort.
import type { VaultPort } from '../core/ports';
import { baseName } from '../../../kit/rel-path';

export interface RecordingVault {
  port: VaultPort;
  /** Dateien, die es vor dem Lauf nicht gab. */
  created(): string[];
  /** Dateien, die es gab und deren Text jetzt ein anderer ist. Gleich geschriebene zählen nicht. */
  changed(): string[];
}

export function recordingVault(inner: VaultPort, { keep }: { keep: boolean }): RecordingVault {
  /** Je Pfad der Text vor dem ersten Schreiben (`null`: gab es nicht) und der zuletzt geschriebene. */
  const writes = new Map<string, { before: string | null; after: string }>();

  const note = async (path: string, after: string): Promise<void> => {
    const seen = writes.get(path);
    if (seen) seen.after = after;
    else writes.set(path, { before: (await inner.exists(path)) ? await inner.read(path) : null, after });
  };
  const own = (path: string) => (keep ? undefined : writes.get(path));
  const parentOf = (path: string): string => path.slice(0, Math.max(0, path.length - baseName(path).length - 1));

  const port: VaultPort = {
    read: async (path) => own(path)?.after ?? inner.read(path),
    readBinary: (path) => inner.readBinary(path),
    write: async (path, content) => {
      await note(path, content);
      if (keep) await inner.write(path, content);
    },
    writeBinary: async (path, data) => {
      if (keep) await inner.writeBinary(path, data);
    },
    exists: async (path) => own(path) !== undefined || inner.exists(path),
    mkdir: async (path) => {
      if (keep) await inner.mkdir(path);
    },
    list: async (folder) => {
      const there = await inner.list(folder);
      if (keep) return there;
      const added = [...writes.keys()].filter((p) => parentOf(p) === folder && !there.includes(p));
      return added.length === 0 ? there : [...there, ...added].sort();
    },
    remove: async (path) => {
      if (keep) await inner.remove(path);
    },
    stat: async (path) => (own(path)?.before === null ? { mtime: Date.now() } : inner.stat(path)),
  };

  const where = (keepIf: (w: { before: string | null; after: string }) => boolean): string[] =>
    [...writes].filter(([, w]) => keepIf(w)).map(([path]) => path).sort();

  return {
    port,
    created: () => where((w) => w.before === null),
    changed: () => where((w) => w.before !== null && w.before !== w.after),
  };
}

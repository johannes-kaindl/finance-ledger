// vendored from obsidian-kit@0.176.0, src/apps/finance-ledger/obsidian/keepVersions.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
// Sichern, bevor das Plugin eine Datei ersetzt, byte-genau über den Kit-Baustein `file-snapshot`; Obsidians Dateiwiederherstellung
// erfasst nur Markdown. Ohne Oberfläche: der Neuaufbau braucht nur das hier, den Stände-Dialog öffnet `versions.ts`.
import type { App } from 'obsidian';
import { type FileStand, listFileSnapshots, readFileSnapshotBytes, snapshotFile } from '../../../kit-obsidian/file-snapshot';
import { listPluginStands } from '../../../kit-obsidian/snapshot-across';
import { errorMessage } from '../../../kit/error-message';
import { baseName } from '../../../kit/rel-path';
import { DEFAULT_GFS_POLICY, localCalendar, timeFromStampedName } from '../../../kit/rotation';
import { sha256Hex } from '../../../kit/sha256';
import { joinVaultPath, vaultDirname } from '../../../kit/vault-path';
import { JOURNAL_FILENAME, OPENING_BALANCES_FILENAME } from '../core/import/pipeline';
import { RULES_PLUGIN_ID } from './categorizer-rules/ops';
import { t } from '../strings';

/**
 * Aufbewahrung für ALLE Stände je Datei dieses Plugins: jede Sicherung dünnt den ganzen Baum aus, ein Aufrufer mit engeren Werten
 * nähme also den anderen die Stände weg. Gesamtdeckel zehnmal die Kit-Vorgabe von 50 MiB (darüber löscht `file-snapshot` die ältesten
 * ohne Meldung, und ein stiller Verlust ist bei Kontodaten teurer als der Plattenplatz). 20 statt 6 Stände je Tag: wer Regeln
 * sortiert, baut oft hintereinander neu auf. `maxPerFile` fasst Staffelung und Gehaltenes (`heldIds`) zusammen, sonst fielen dafür
 * die ältesten Wochen- und Monatsstände.
 */
export const VERSION_LIMITS = {
  pluginId: RULES_PLUGIN_ID,
  maxTotalBytes: 500 * 1024 * 1024,
  maxPerFile: 100,
  policy: { ...DEFAULT_GFS_POLICY, today: 20 },
};

/** Die beiden Dateien, die ein Neuaufbau ganz neu schreibt. `journal` ist der konfigurierte Journal-Pfad; der Lauf schreibt in dessen Ordner. */
export function ledgerPaths(journal: string): string[] {
  const folder = vaultDirname(journal);
  return [JOURNAL_FILENAME, OPENING_BALANCES_FILENAME].map((name) => joinVaultPath(folder, name));
}

/** Je Datei so viele Tage, deren jüngster Stand bleibt, und je Ledger-Datei so viele Stände, die nicht als selbst geschrieben bekannt sind. Gehaltenes fällt weder durch Alter noch durch den Gesamtdeckel. */
const HELD_DAYS = 30;
const HELD_FOREIGN = 30;
/** So viele Zeitpunkte eigener Stände werden je Datei gemerkt, ein Vielfaches von `maxPerFile`. */
const OWN_NOTED = 1000;

const LEDGER_NAMES: readonly string[] = [JOURNAL_FILENAME, OPENING_BALANCES_FILENAME];

/**
 * Über die Läufe hinweg, je Name der beiden Ledger-Dateien: SHA-256 des Textes, den der letzte Neuaufbau geschrieben hat, und die
 * Zeitpunkte der Stände mit genau solchem Inhalt. Gemerkt wird das Eigene, nicht das Schützenswerte: ein fehlender Eintrag hält
 * mehr, nie weniger. Name und Zeitpunkt statt `id`, weil beim Umbenennen des Ordners die Stände mitziehen; der Name gehört dazu,
 * weil Journal und Eröffnungsbilanz im selben Moment gesichert sein können.
 */
interface Own {
  written: Record<string, string>;
  stands: Record<string, number[]>;
}

const keptPath = (app: App): string => `${app.vault.configDir}/plugins/${RULES_PLUGIN_ID}/kept-versions.json`;
const hashOf = (data: ArrayBuffer | Uint8Array): string => sha256Hex(new Uint8Array(data));

/** Fehlt die Datei oder ist sie nicht lesbar, ist nichts als selbst geschrieben bekannt; das nächste Merken schreibt sie neu. */
async function readOwn(app: App): Promise<Own> {
  const own: Own = { written: {}, stands: {} };
  try {
    const raw = JSON.parse(await app.vault.adapter.read(keptPath(app))) as { written?: Record<string, unknown>; stands?: Record<string, unknown> } | null;
    for (const name of LEDGER_NAMES) {
      const hash = raw?.written?.[name];
      if (typeof hash === 'string') own.written[name] = hash;
      const times = raw?.stands?.[name];
      if (Array.isArray(times)) own.stands[name] = times.filter((time): time is number => typeof time === 'number');
    }
  } catch {
    // fehlt oder kaputt
  }
  return own;
}

/** Wirft nie: was nicht gemerkt ist, wird wie ein fremder Stand gehalten. */
async function writeOwn(app: App, own: Own): Promise<void> {
  try {
    await app.vault.adapter.write(keptPath(app), JSON.stringify(own));
  } catch (e) {
    console.warn('finance-ledger: could not note its own ledger versions', e);
  }
}

/**
 * Was keine Sicherung ausdünnen darf: je Datei der jüngste Stand jedes Tages (die Staffelung hält nur den ältesten) und je
 * Ledger-Datei die Stände, die nicht als selbst geschrieben bekannt sind. Wirft, wenn sich die Stände nicht auflisten lassen.
 */
async function heldIds(app: App): Promise<string[]> {
  const own = await readOwn(app);
  const ids: string[] = [];
  const days = new Map<string, Set<number>>();
  const foreign = new Map<string, number>();
  for (const stand of await listPluginStands(app, RULES_PLUGIN_ID)) {   // neueste zuerst
    const name = baseName(stand.path);
    const count = foreign.get(stand.path) ?? 0;
    if (LEDGER_NAMES.includes(name) && count < HELD_FOREIGN && !own.stands[name]?.includes(stand.time)) {
      ids.push(stand.id);
      foreign.set(stand.path, count + 1);
    }
    let seen = days.get(stand.path);
    if (!seen) days.set(stand.path, (seen = new Set()));
    const day = localCalendar.day(stand.time);
    if (seen.has(day) || seen.size >= HELD_DAYS) continue;
    seen.add(day);
    ids.push(stand.id);
  }
  return ids;
}

/** Ein neuer Stand von `path` mit den Grenzen dieses Plugins; jede Sicherung läuft hier durch, weil jede den ganzen Baum ausdünnt. */
export async function keepVersion(app: App, path: string, data: ArrayBuffer): Promise<{ ok: true; time: number } | { ok: false; message: string }> {
  try {
    const kept = await snapshotFile(app, { ...VERSION_LIMITS, path, data, protect: await heldIds(app) });
    // Der Name trägt den Zeitpunkt, den `listFileSnapshots` nennt.
    return kept.ok ? { ok: true, time: timeFromStampedName(baseName(kept.snapshotPath)) ?? 0 } : kept;
  } catch (e) {
    return { ok: false, message: errorMessage(e) };
  }
}

/** Der neueste Stand, wenn er genau diese Bytes trägt: dann verdrängte ein weiterer gleicher nur ältere. */
async function newestIfSame(app: App, path: string, data: ArrayBuffer): Promise<FileStand | undefined> {
  const newest = (await listFileSnapshots(app, { pluginId: RULES_PLUGIN_ID, path })).stands[0];
  if (!newest) return undefined;
  const read = await readFileSnapshotBytes(app, { pluginId: RULES_PLUGIN_ID, path, id: newest.id });
  if (!read.ok || read.data.byteLength !== data.byteLength) return undefined;
  const kept = new Uint8Array(read.data);
  return new Uint8Array(data).every((byte, i) => byte === kept[i]) ? newest : undefined;
}

/** Merkt sich den Stand als eigenen, wenn er genau das trägt, was der letzte Neuaufbau geschrieben hat; jeder andere wird gehalten. */
async function noteIfOwn(app: App, path: string, data: ArrayBuffer, time: number): Promise<void> {
  const name = baseName(path);
  const own = await readOwn(app);
  if (own.written[name] !== hashOf(data)) return;
  own.stands[name] = [...(own.stands[name] ?? []).filter((noted) => noted !== time), time].slice(-OWN_NOTED);
  await writeOwn(app, own);
}

/** Eine Sicherung ist gescheitert; der Aufrufer hat noch nichts geschrieben. */
export class VersionNotKeptError extends Error {
  override name = 'VersionNotKeptError';
}

/** Sichert Journal und Eröffnungsbilanz, bevor ein Neuaufbau sie ersetzt; von Hand Geändertes bleibt über die Staffelung hinaus. Wirft beim ersten Fehlschlag. */
export async function keepLedgerFiles(app: App, journal: string): Promise<void> {
  for (const path of ledgerPaths(journal)) {
    if (!(await app.vault.adapter.exists(path))) continue;
    const fail = (message: string): VersionNotKeptError => new VersionNotKeptError(t('notice.ledgerSnapshotFailed', path, message));
    const data = await app.vault.adapter.readBinary(path);
    let time: number | undefined;
    try {
      time = (await newestIfSame(app, path, data))?.time;
    } catch (e) {
      throw fail(errorMessage(e));
    }
    if (time === undefined) {
      const kept = await keepVersion(app, path, data);
      if (!kept.ok) throw fail(kept.message);
      time = kept.time;
    }
    await noteIfOwn(app, path, data, time);
  }
}

/** Nach dem Lauf: `written` ist je Pfad der Text, den er in eine der beiden Dateien geschrieben hat, nicht was danach darin steht. */
export async function noteLedgerWritten(app: App, written: ReadonlyMap<string, string>): Promise<void> {
  if (written.size === 0) return;
  const own = await readOwn(app);
  for (const [path, text] of written) own.written[baseName(path)] = hashOf(new TextEncoder().encode(text));
  await writeOwn(app, own);
}

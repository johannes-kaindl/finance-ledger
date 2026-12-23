// vendored from obsidian-kit@0.164.1, src/apps/finance-ledger/obsidian/state/filterState.ts — do not hand-edit; re-vendor via tools/sync-kit.sh
import type { App } from 'obsidian';
import type { FilterState } from '../../core/views/helpers';
import { createDeviceStore, deviceJson, type DeviceStorageApp, type DeviceValue } from '../../../../kit-obsidian/device-store';
import { isRecord } from '../../../../kit/is-record';

export interface PresetEntry {
  name: string;
  state: FilterState;
}

/** Schlüssel `finance:filterState` und `finance:filterPresets` (Trenner `:`): unter genau diesen Namen liegen die Werte auf den Geräten. */
const STORE_ID = 'finance';

const DEFAULT_STATE: FilterState = {
  dateFrom: '',
  dateTo: '',
  counterparty: '',
  account: '',
  tags: '',
};

function isPresetEntry(value: unknown): value is PresetEntry {
  return isRecord(value) && typeof value.name === 'string' && typeof value.state === 'object' && value.state !== null;
}

interface FilterValues {
  state: DeviceValue<FilterState>;
  presets: DeviceValue<PresetEntry[]>;
}

/** Gerätelokaler Speicher (obsidian-kit `device-store`): Lesen und Schreiben fangen Würfe, ein ungültiger Wert gilt als Vorgabe und wird gemeldet. */
function filterValues(app: DeviceStorageApp): FilterValues {
  const store = createDeviceStore(app, STORE_ID, {
    separator: ':',
    onFinding: (finding) => console.warn(`finance-ledger: ${finding.message}`),
  });
  return {
    state: store.value<FilterState>('filterState', deviceJson<FilterState>(
      () => ({ ...DEFAULT_STATE }),
      (json) => (isRecord(json) ? { ...DEFAULT_STATE, ...json } : undefined),
    )),
    presets: store.value<PresetEntry[]>('filterPresets', deviceJson<PresetEntry[]>(
      () => [],
      (json) => (Array.isArray(json) ? json.filter(isPresetEntry) : undefined),
    )),
  };
}

let current: FilterValues | null = null;

/** Wire the plugin's App so persistence uses vault-scoped App#*LocalStorage. */
export function setStorageApp(app: App): void {
  current = filterValues(app);
}

/** Ohne Angabe die beim Plugin-Start gesetzte App; ohne App gelten die Vorgaben und nichts wird gespeichert. */
function values(app?: DeviceStorageApp): FilterValues | null {
  return app ? filterValues(app) : current;
}

export function loadState(app?: DeviceStorageApp): FilterState {
  return values(app)?.state.get() ?? { ...DEFAULT_STATE };
}

export function saveState(state: FilterState, app?: DeviceStorageApp): void {
  values(app)?.state.set(state);
}

export function loadPresets(app?: DeviceStorageApp): PresetEntry[] {
  return values(app)?.presets.get() ?? [];
}

export function savePreset(name: string, state: FilterState, app?: DeviceStorageApp): void {
  const presets = loadPresets(app);
  const idx = presets.findIndex(p => p.name === name);
  if (idx >= 0) {
    presets[idx] = { name, state };
  } else {
    presets.push({ name, state });
  }
  values(app)?.presets.set(presets);
}

export function deletePreset(name: string, app?: DeviceStorageApp): void {
  values(app)?.presets.set(loadPresets(app).filter(p => p.name !== name));
}

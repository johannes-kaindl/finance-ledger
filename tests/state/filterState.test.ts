import { describe, it, expect, beforeEach, vi } from 'vitest';
import {
  loadState,
  saveState,
  savePreset,
  loadPresets,
  deletePreset,
} from '../../src/state/filterState';
import type { FilterState } from '../../src/views/helpers';

/** Der Gerätespeicher von Obsidian: `null` löscht, ein falscher Wert (false, 0, "") wird nicht behalten. */
class MemoryStorage {
  data = new Map<string, unknown>();
  loadLocalStorage = (key: string): unknown => this.data.get(key) ?? null;
  saveLocalStorage = (key: string, value: unknown): void => {
    if (value === null || value === undefined || value === false || value === 0 || value === '') this.data.delete(key);
    else this.data.set(key, value);
  };
  getItem(key: string): string | null { return (this.data.get(key) as string | undefined) ?? null; }
  setItem(key: string, value: string): void { this.data.set(key, value); }
}

describe('A2.1 FilterState Persist', () => {
  let store: MemoryStorage;

  beforeEach(() => { store = new MemoryStorage(); });

  it('returns default empty state when storage is empty', () => {
    const state = loadState(store);
    expect(state).toEqual({ dateFrom: '', dateTo: '', counterparty: '', account: '', tags: '' });
  });

  it('roundtrip: save then load returns same state', () => {
    const state: FilterState = {
      dateFrom: '2025-01-01',
      dateTo: '2025-12-31',
      counterparty: 'Telekom',
      account: 'Aktiva',
      tags: 'recurring',
    };
    saveState(state, store);
    expect(loadState(store)).toEqual(state);
  });

  it('partial state in storage merges with defaults', () => {
    store.setItem('finance:filterState', JSON.stringify({ account: 'Ausgaben' }));
    const state = loadState(store);
    expect(state.account).toBe('Ausgaben');
    expect(state.dateFrom).toBe('');
    expect(state.tags).toBe('');
  });

  it('corrupted storage returns default state', () => {
    store.setItem('finance:filterState', 'not-json');
    expect(loadState(store)).toEqual({ dateFrom: '', dateTo: '', counterparty: '', account: '', tags: '' });
  });
});

describe('A2.2 Preset CRUD', () => {
  let store: MemoryStorage;

  beforeEach(() => { store = new MemoryStorage(); });

  it('loadPresets returns empty array when no presets saved', () => {
    expect(loadPresets(store)).toEqual([]);
  });

  it('saved preset appears in loadPresets', () => {
    const state: FilterState = { dateFrom: '2025-01-01', dateTo: '', counterparty: '', account: 'Aktiva', tags: '' };
    savePreset('Konto 1 Q1', state, store);
    const presets = loadPresets(store);
    expect(presets).toHaveLength(1);
    expect(presets[0]).toEqual({ name: 'Konto 1 Q1', state });
  });

  it('multiple presets all appear in loadPresets', () => {
    const s1: FilterState = { dateFrom: '', dateTo: '', counterparty: '', account: 'Aktiva', tags: '' };
    const s2: FilterState = { dateFrom: '', dateTo: '', counterparty: '', account: '', tags: 'tbc' };
    savePreset('Alle TBC', s2, store);
    savePreset('Aktiva', s1, store);
    expect(loadPresets(store)).toHaveLength(2);
  });

  it('duplicate name overwrites existing preset', () => {
    const s1: FilterState = { dateFrom: '2025-01-01', dateTo: '', counterparty: '', account: '', tags: '' };
    const s2: FilterState = { dateFrom: '2025-06-01', dateTo: '', counterparty: '', account: '', tags: '' };
    savePreset('Mein Preset', s1, store);
    savePreset('Mein Preset', s2, store);
    const presets = loadPresets(store);
    expect(presets).toHaveLength(1);
    expect(presets[0].state.dateFrom).toBe('2025-06-01');
  });

  it('deleted preset no longer appears in loadPresets', () => {
    const state: FilterState = { dateFrom: '', dateTo: '', counterparty: 'Telekom', account: '', tags: '' };
    savePreset('Telekom', state, store);
    deletePreset('Telekom', store);
    expect(loadPresets(store)).toHaveLength(0);
  });

  it('deleting unknown preset name does not throw', () => {
    expect(() => deletePreset('existiert-nicht', store)).not.toThrow();
  });
});

describe('Gerätespeicher (obsidian-kit device-store)', () => {
  let store: MemoryStorage;

  beforeEach(() => { store = new MemoryStorage(); });

  it('legt die Werte unter denselben Schlüsseln wie bisher ab', () => {
    saveState({ dateFrom: '2025-01-01', dateTo: '', counterparty: '', account: '', tags: '' }, store);
    savePreset('p', { dateFrom: '', dateTo: '', counterparty: '', account: '', tags: '' }, store);
    expect([...store.data.keys()].sort()).toEqual(['finance:filterPresets', 'finance:filterState']);
  });

  it('ein ungültiger gespeicherter Wert gilt als Vorgabe und wird gemeldet', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    store.setItem('finance:filterState', '[1,2]');
    expect(loadState(store).account).toBe('');
    expect(warn).toHaveBeenCalledWith(expect.stringContaining('finance:filterState'));
    warn.mockRestore();
  });

  it('ein werfender Speicher bricht weder Lesen noch Speichern', () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    const kaputt = {
      loadLocalStorage: (): unknown => { throw new Error('quota'); },
      saveLocalStorage: (): void => { throw new Error('quota'); },
    };
    expect(loadPresets(kaputt)).toEqual([]);
    expect(() => saveState(loadState(kaputt), kaputt)).not.toThrow();
    warn.mockRestore();
  });
});

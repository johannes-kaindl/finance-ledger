import { describe, it, expect, vi } from 'vitest';

import { FinanceSettingTab } from '../../src/ui/settingsTab';
import { DEFAULT_PLUGIN_DATA, type PluginData } from '../../src/types/plugin-data';
import { makeFakeEl } from '../__mocks__/obsidian';
import { renderSettingDefinitions } from '../../src/vendor/kit-obsidian/settings_walker';
import { SETTING_BODY_HOST_CSS } from '../../src/vendor/kit-obsidian/setting-body-host';
import { readFileSync } from 'node:fs';

/**
 * Obsidian zeichnet die Seite aus `getSettingDefinitions()` (Floor 1.15.1, kein `display()`). Hier zeichnet der Kit-Walker dieselben
 * Definitionen in ein FakeEl; so ist prüfbar, was in der Seite stünde.
 */
function fakeAccessor(overrides: Partial<PluginData> = {}) {
  let data: PluginData = { ...DEFAULT_PLUGIN_DATA, ...overrides };
  return {
    getData: vi.fn((): PluginData => data),
    saveData: vi.fn(async (d: PluginData): Promise<void> => {
      data = d;
    }),
  };
}

function zaehleUeberschriften(el: ReturnType<typeof makeFakeEl>): number {
  let n = 0;
  const lauf = (knoten: { cls?: string; children?: unknown[] }): void => {
    if (typeof knoten.cls === 'string' && knoten.cls.includes('setting-item-heading')) n++;
    for (const k of (knoten.children ?? []) as { cls?: string; children?: unknown[] }[]) lauf(k);
  };
  lauf(el as unknown as { cls?: string; children?: unknown[] });
  return n;
}

function zeichne(accessor: ReturnType<typeof fakeAccessor>) {
  const tab = new FinanceSettingTab({} as never, {} as never, accessor as never, () => undefined);
  const el = makeFakeEl('div');
  renderSettingDefinitions(el as never, tab.getSettingDefinitions(), tab, {} as never);
  return { tab, el };
}

describe('FinanceSettingTab', () => {
  it('liefert die vier Abschnitte, jeden einmal', () => {
    const { el } = zeichne(fakeAccessor({ financeRoot: 'Finance' }));
    expect(zaehleUeberschriften(el as never)).toBe(4);
  });

  it('die Beschreibung der Betragsanzeige samt Vorschau steht im Block-Wirt des Kits, ohne eigene Zeilenklasse', () => {
    const { el } = zeichne(fakeAccessor({ financeRoot: 'Finance' }));
    const klassen: string[] = [];
    const lauf = (knoten: { cls?: string; children?: unknown[] }): void => {
      if (knoten.cls?.includes('okit-setting-body')) klassen.push(knoten.cls);
      for (const k of (knoten.children ?? []) as { cls?: string; children?: unknown[] }[]) lauf(k);
    };
    lauf(el as unknown as { cls?: string; children?: unknown[] });
    expect(klassen).toHaveLength(1);
    expect(klassen[0].split(' ')).not.toContain('setting-item');
  });

  it('styles.css trägt SETTING_BODY_HOST_CSS wortgleich: ohne die Regel klebt der Block in der Kartengruppe am Rand', () => {
    expect(readFileSync('styles.css', 'utf8')).toContain(SETTING_BODY_HOST_CSS.trim());
  });

  it('hat kein eigenes display(): der Host zeichnet aus den Definitionen', () => {
    expect(Object.prototype.hasOwnProperty.call(FinanceSettingTab.prototype, 'display')).toBe(false);
  });

  it('liefert dieselben Feld-Keys, die getControlValue/setControlValue bedienen', () => {
    const { tab } = zeichne(fakeAccessor({ financeRoot: 'Finance' }));
    // financeRoot ist über die Vault-Paths-Gruppe deklarativ eingebunden — der Wert
    // muss über getControlValue lesbar sein (das ist es, was Obsidian nativ tut).
    expect(tab.getControlValue('financeRoot')).toBe('Finance');
  });

  it('projektKey: Feld ist eingebunden, setControlValue speichert den getrimmten Wert', async () => {
    const { tab } = zeichne(fakeAccessor({ financeRoot: 'Finance', projektKey: 'projektbezug' }));
    expect(tab.getControlValue('projektKey')).toBe('projektbezug');
    await tab.setControlValue('projektKey', '  projekt ');
    expect(tab.getControlValue('projektKey')).toBe('projekt');
  });
});

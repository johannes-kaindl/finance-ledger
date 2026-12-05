// Plugin-Hülle: der ganze Code liegt in der App `finance-ledger` von obsidian-kit (vendort nach `src/vendor/kit-app/finance-ledger/`, `tools/kit-sync`).
import { Plugin } from "obsidian";
import { mountFinanceLedger } from "./vendor/kit-app/finance-ledger";

export default class FinancePlugin extends Plugin {
	async onload(): Promise<void> {
		await mountFinanceLedger(this);
	}
}

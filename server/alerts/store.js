// Arquivo dos alertas (data/alerts.json, fora do git): alertas, disparos recentes e até onde cada par e cada conta já
// foram conferidos, para recuperar o que aconteceu com o server desligado.
import fs from "node:fs";
import path from "node:path";

const isObject = (v) => Boolean(v) && typeof v === "object" && !Array.isArray(v);
export const emptyData = () => ({ muted: false, alerts: [], history: [], candles: {}, orders: {} });

/**
 * Devolve { data, problem, save() }. Arquivo ilegível não é apagado: vira alerts.json.ilegivel-<instante> e `problem`
 * diz isso. save() grava num temporário e troca, para uma queda no meio não estragar o arquivo.
 */
export function openStore(file, now = Date.now()) {
	let data = emptyData();
	let problem = null;
	if (fs.existsSync(file)) {
		try {
			const raw = JSON.parse(fs.readFileSync(file, "utf8"));
			const valid = isObject(raw) && Array.isArray(raw.alerts) && raw.alerts.every(isObject) && Array.isArray(raw.history) && isObject(raw.candles) && isObject(raw.orders);
			if (!valid) throw new Error("formato inesperado");
			data = { ...data, ...raw };
		} catch (err) {
			const backup = `${file}.ilegivel-${now}`;
			fs.renameSync(file, backup);
			problem = `O arquivo de alertas estava ilegível (${err.message}) e foi guardado como ${path.basename(backup)}. Os alertas antigos precisam ser recriados.`;
		}
	}
	return {
		data,
		problem,
		save() {
			fs.mkdirSync(path.dirname(file), { recursive: true });
			const tmp = `${file}.tmp`;
			fs.writeFileSync(tmp, JSON.stringify(data, null, "\t"));
			fs.renameSync(tmp, file);
		},
	};
}

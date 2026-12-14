// Mostra a notificação do Windows pelo PowerShell (notify.ps1), sem dependência. Uma por vez: vários alertas juntos
// não abrem vários processos. Falhou = erro com o motivo (o motor guarda e a página mostra).
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const SCRIPT = fileURLToPath(new URL("./notify.ps1", import.meta.url));
const APP_ID = "BinanceBalances.Alertas";
const APP_NAME = "Binance Balances";
const TIMEOUT_MS = 20_000;

let last = Promise.resolve();

export function showToast(xml) {
	const run = last.then(() => runScript(xml));
	last = run.catch(() => {});
	return run;
}

function runScript(xml) {
	if (process.platform !== "win32") return Promise.reject(new Error("As notificações dos alertas só funcionam no Windows."));
	return new Promise((resolve, reject) => {
		const child = spawn("powershell.exe", ["-NoProfile", "-NonInteractive", "-ExecutionPolicy", "Bypass", "-File", SCRIPT], {
			windowsHide: true,
			timeout: TIMEOUT_MS,
			env: {
				...process.env,
				ALERT_TOAST_XML: Buffer.from(xml, "utf8").toString("base64"),
				ALERT_TOAST_APP_ID: APP_ID,
				ALERT_TOAST_APP_NAME: APP_NAME,
			},
		});
		let out = "";
		let err = "";
		child.stdout.on("data", (d) => (out += d));
		child.stderr.on("data", (d) => (err += d));
		child.on("error", (e) => reject(new Error(`Não foi possível abrir o PowerShell: ${e.message}`)));
		child.on("close", (code) => {
			if (code !== 0) return reject(new Error(`O Windows não mostrou a notificação: ${err.trim().split("\n")[0] || `código ${code}`}`));
			if (!/setting=Enabled/.test(out)) {
				return reject(new Error(`As notificações do "${APP_NAME}" estão desligadas no Windows (Configurações → Sistema → Notificações).`));
			}
			resolve();
		});
	});
}

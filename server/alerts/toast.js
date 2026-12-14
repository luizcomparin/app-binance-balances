// XML da notificação do Windows (toast). Função pura.

const escapeXml = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&apos;" })[c]);

/**
 * lines: até 3 linhas (a primeira é o título); url: aberta ao clicar; sound: id de SOUNDS (model.js).
 * insistent: cenário de alarme do Windows, que fica na tela e repete o som até a pessoa fechar (exige um botão).
 */
export function buildToastXml({ lines, url, sound, insistent = false, muted = false }) {
	const link = escapeXml(url);
	const texts = lines.slice(0, 3).map((l) => `<text>${escapeXml(l)}</text>`).join("");
	const audio = muted ? `<audio silent="true"/>` : `<audio src="ms-winsoundevent:Notification.${escapeXml(sound)}"${insistent ? ` loop="true"` : ""}/>`;
	const actions =
		`<actions><action content="Abrir gráfico" activationType="protocol" arguments="${link}"/>` +
		`<action content="Fechar" activationType="system" arguments="dismiss"/></actions>`;
	return (
		`<toast activationType="protocol" launch="${link}"${insistent ? ` scenario="alarm" duration="long"` : ""}>` +
		`<visual><binding template="ToastGeneric">${texts}</binding></visual>${audio}${actions}</toast>`
	);
}

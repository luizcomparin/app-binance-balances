// Eventos da aplicação: quem carrega dados avisa, cada componente decide o que redesenhar.
// Evita um painel chamar direto as funções de render dos outros.

// Saldos carregados (detail = resposta de /balances)
export const BALANCES_UPDATED = "balances:updated";
// Tempo real: preços novos (detail = { wallet, positions, at }; `state` já atualizado). Até 1 vez por segundo:
// só quem desenha preço/valor/P&L escuta (cards, faixa de ativos, Saldos, watchlist)
export const PRICES_UPDATED = "prices:updated";
// Tempo real: preço e 24h das moedas da lista do gráfico (detail = { moeda: { price, change24hPct } }), até 1 vez por
// segundo; inclui moedas fora da carteira, que não entram no `state`
export const WATCH_QUOTES_UPDATED = "watch-quotes:updated";
// Tempo real: vela em andamento do gráfico aberto (detail = { asset, interval, point, closed })
export const CANDLE_UPDATED = "candle:updated";
// Tempo real: o polling da conta viu saldos e/ou ordens abertas diferentes (detail = { balances, orders, assets }):
// cada painel busca de novo o que é seu (sem o "Carregando...")
export const ACCOUNT_CHANGED = "account:changed";
// Tempo real: contrato perpétuo da moeda do gráfico (detail = { asset, mark, nextFunding: { r, t }, oi: { t, v } })
export const FUTURES_UPDATED = "futures:updated";
// Tempo real: liquidações da Binance nesse contrato (detail = { asset, events: [{ t, side, usd, price }] })
export const LIQUIDATIONS_UPDATED = "liquidations:updated";
// Alertas mudaram (detail = estado de GET /alerts): pelo tempo real ou por uma ação no menu Alertas
export const ALERTS_UPDATED = "alerts:updated";
// Tempo real: estado da conexão mudou (detail = "off" | "paused" | "connecting" | "live" | "reconnecting" | "idle")
export const LIVE_STATUS = "live:status";
// Posições/P&L mudaram de estado (carregando, carregadas ou com erro) — dados em `state`
export const POSITIONS_UPDATED = "positions:updated";
// Aba ativa mudou (detail = nome da aba, ex.: "price-chart")
export const TAB_CHANGED = "tab:changed";
// Chave da Coinalyze salva ou removida nas Configurações (liquidações reais do gráfico de preço)
export const COINALYZE_KEY_CHANGED = "coinalyze-key:changed";
// Negociação: status mudou (detail = { env, configured, keyType, keyHint, enabled, error }) — interruptor e boleta
export const TRADING_MODE_CHANGED = "trading:mode-changed";
// Negociação: status do tempo real da conta de negociação (detail = { status, error }; status = "off" | "connecting" |
// "live" | "reconnecting" | "error")
export const TRADING_STREAM_CHANGED = "trading:stream-changed";
// Negociação: evento da conta de negociação (detail = evento lido no server: { kind: "execution" | "balances" |
// "balanceUpdate" | "listStatus" | "resync" | "invalid", ... }) — só dispara releituras
export const TRADING_ACCOUNT_EVENT = "trading:account-event";
// Replay do gráfico de preço começou ou terminou (detail = true | false) — o topo trava Ao vivo e Negociação
export const REPLAY_CHANGED = "replay:changed";
// Moeda aberta no gráfico de preço mudou (detail = "BTC") — a boleta acompanha
export const CHART_ASSET_CHANGED = "chart:asset-changed";

export function emit(name, detail) {
  window.dispatchEvent(new CustomEvent(name, { detail }));
}

export function on(name, handler) {
  window.addEventListener(name, (e) => handler(e.detail));
}

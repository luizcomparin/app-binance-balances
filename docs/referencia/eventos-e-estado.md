---
titulo: Eventos e estado compartilhado do front
resumo: Campos de core/state.js e eventos de core/events.js, com quem escreve, quem emite e quem escuta.
arquivos: [public/core/state.js, public/core/events.js]
rotas: []
eventos: [BALANCES_UPDATED, POSITIONS_UPDATED, TAB_CHANGED, COINALYZE_KEY_CHANGED, PRICES_UPDATED, WATCH_QUOTES_UPDATED, CANDLE_UPDATED, ACCOUNT_CHANGED, FUTURES_UPDATED, LIQUIDATIONS_UPDATED, LIVE_STATUS, ALERTS_UPDATED, TRADING_MODE_CHANGED, TRADING_STREAM_CHANGED, TRADING_ACCOUNT_EVENT, CHART_ASSET_CHANGED, REPLAY_CHANGED]
storage: []
---

# Eventos e estado

## `state` (`public/core/state.js`)

É um objeto mutável compartilhado. Quem escreve é dono do campo; os outros só leem.

| Campo | Escrito por | Lido por | Conteúdo |
|---|---|---|---|
| `currentAssets` | `core/wallet.applyWalletData` (foto, via `BalancesPanel.loadBalances`, e tempo real, via `core/live.js`) / `mergePositions` | StatGrid (indireto), Simulação, orderSimulation, watchlist, assetPicker, PriceChartPanel (`defaultAsset`) | `assets` de `/balances`, com os campos de posição mesclados (`avgBuyPriceUSDT`, `unrealizedPnlUSDT`…) |
| `usdtBrlPrice` | `core/wallet.applyWalletData` | StatGrid, AssetStrip, ChartsPanel, BalancesPanel | Cotação USDT→BRL (0 se não houver) |
| `usdtBrlChange24hPct` | `core/wallet.applyWalletData` | watchlist do gráfico de preço | Variação de 24h do par USDT/BRL (null se não houver) |
| `positions` | `core/positions.js` (e `core/wallet.applyLivePrices`, reprecificadas pelo tempo real) | BalancesPanel, pnlCharts, PriceChartPanel, buySimulator | `positions` de `/positions` (mapa por moeda) |
| `positionsTotals` | `core/positions.js` (e `core/wallet.applyLivePrices`) | BalancesPanel (resumo de P&L) | `totals` de `/positions` |
| `positionsLoading` | `core/positions.js` | BalancesPanel, pnlCharts, PriceChartPanel, buySimulator | `true` enquanto `/positions` carrega |
| `positionsError` | `core/positions.js` | BalancesPanel, pnlCharts | Mensagem de erro ou `null` |
| `positionsFailedPairs` | `core/positions.js` | BalancesPanel | `errors.length` de `/positions` |
| `orders` | `OrdersPanel.loadOrders` | OrdersPanel, pairCombo | Ordens abertas normalizadas (`pair, side, price, amount, total, distancePct…`) |
| `filteredOrders` | `OrdersPanel.applyOrderFilters` | OrdersPanel, orderSimulation | Ordens depois dos filtros de par/lado |
| `orderSort` / `balanceSort` | `core/sort.toggleSort` | OrdersPanel / BalancesPanel | `{ key, asc }` |

Os componentes também guardam estado **próprio**, que não fica em `state`:

- `executed` em `ExecutedOrdersPanel.js`;
- `view` em `PriceChartPanel.js` (ver [grafico-de-preco/README](../funcionalidades/grafico-de-preco/README.md#estado-view));
- `hist` em `orderHistoryTable.js` e `st` em `tradeHistoryTable.js`;
- a lista de indicadores em `indicatorControls.js`;
- ordem e cores em `watchlist.js`; moedas adicionadas, excluídas e cotações delas em `watchlistStore.js`.

## Eventos (`public/core/events.js`)

`emit(name, detail)` faz `window.dispatchEvent(new CustomEvent(name, { detail }))`, e `on(name, handler)` chama `handler(e.detail)`. Não há `off` (os listeners duram a vida da página).

| Constante | Nome | `detail` | Emitido por | Escutado por |
|---|---|---|---|---|
| `BALANCES_UPDATED` | `balances:updated` | resposta de `/balances` | `BalancesPanel.loadBalances` | StatGrid, AssetStrip, ChartsPanel (rosca e barras), orderSimulation, PriceChartPanel (watchlist + moeda inicial) |
| `POSITIONS_UPDATED` | `positions:updated` | — (lê `state`) | `core/positions.loadPositions` (no início, com `loading=true`, e no fim) | BalancesPanel, pnlCharts, PriceChartPanel |
| `TAB_CHANGED` | `tab:changed` | nome da aba (`"price-chart"`, `"charts"`, `"balances"`, `"orders"`, `"executed"`) | `Tabs.showTab` (só quando muda) | ExecutedOrdersPanel (carga preguiçosa), PriceChartPanel |
| `PRICES_UPDATED` | `prices:updated` | `{ wallet, positions, at }` do `/live` (`state` já atualizado) | `core/live.js` (até 1 por segundo) | StatGrid, AssetStrip, BalancesPanel, PriceChartPanel (watchlist), ChartsPanel (a cada 30 s, com a aba visível), orderSimulation, SimulationModal (com o modal aberto) |
| `WATCH_QUOTES_UPDATED` | `watch-quotes:updated` | `{ [moeda]: { price, change24hPct } }` das moedas adicionadas à watchlist (não entram no `state`) | `core/live.js` (evento `quotes` do `/live`, até 1 por segundo) | watchlist do gráfico |
| `CANDLE_UPDATED` | `candle:updated` | `{ asset, interval, point, closed }` | `core/live.js` | PriceChartPanel (`onLiveCandle`) |
| `ACCOUNT_CHANGED` | `account:changed` | `{ balances, orders, assets }` (o que mudou; `assets` = moedas com saldo diferente) | `core/live.js` (evento `account` do `/live`) | BalancesPanel (`loadBalances({ quiet })`), OrdersPanel (`loadOrders({ quiet })`), ExecutedOrdersPanel (`refreshExecutedOrders({ quiet })`), PriceChartPanel (`onAccountChanged`) |
| `FUTURES_UPDATED` | `futures:updated` | `{ asset, mark, nextFunding, oi }` | `core/live.js` (evento `futures` do `/live`) | PriceChartPanel (`onLiveFutures`) |
| `LIQUIDATIONS_UPDATED` | `liquidations:updated` | `{ asset, events: [{ t, side, usd, price }] }` | `core/live.js` (evento `liquidations`) | PriceChartPanel (`onLiveLiquidations`) |
| `LIVE_STATUS` | `live:status` | `"off"`, `"paused"`, `"connecting"`, `"live"`, `"reconnecting"` ou `"idle"` | `core/live.js` (só quando muda) | Topbar (`renderLiveToggle`; `reconnecting` desliga a negociação, `core/liveTrading.js`) |
| `ALERTS_UPDATED` | `alerts:updated` | estado de `GET /alerts` | `core/live.js` (evento `alerts` do `/live`) e `alertsMenu.js` (resposta das ações) | `alertsMenu.js`; `core/live.js` (com alerta ativo, não pausa com a aba escondida) |
| `COINALYZE_KEY_CHANGED` | `coinalyze-key:changed` | — | SettingsModal (salvou ou removeu a chave da Coinalyze) | PriceChartPanel (`reloadLiquidations`: painel, camada sobre o gráfico e mapa de liquidação); signalsPanel (limpa o cache de liquidações e recalcula os sinais) |
| `TRADING_MODE_CHANGED` | `trading:mode-changed` | `{ env, configured, keyType, keyHint, enabled, error }` | `core/trading.js` (boot, ligar/desligar, 403 de sessão) | Topbar (interruptor), OrderTicket (mostra/esconde e carrega a boleta) |
| `TRADING_STREAM_CHANGED` | `trading:stream-changed` | `{ status, error }` | `core/trading.js` (canal SSE `/trading/events`) | OrderTicket (indicador "conta ao vivo") |
| `TRADING_ACCOUNT_EVENT` | `trading:account-event` | evento lido no server (`{ kind, ... }`) | `core/trading.js`; `OrderEditModal` (`resync`, depois de alterar uma ordem) | OrderTicket (atividade e releitura da lista e dos saldos) |
| `REPLAY_CHANGED` | `replay:changed` | `true` ao começar, `false` ao terminar | PriceChartPanel (`startReplay`, `exitReplay`) | Topbar (trava Ao vivo e Negociação) |
| `CHART_ASSET_CHANGED` | `chart:asset-changed` | `"BTC"` | PriceChartPanel (`openPriceChart`) | OrderTicket (troca o par da boleta) |

## Chamadas diretas entre componentes

Fora dos eventos, há estas chamadas diretas:

- `window.openPriceChart(asset)`: chamada por BalancesPanel (link na moeda), OrdersPanel (link no par), ChartsPanel/pnlCharts (clique na fatia ou barra) e pela legenda da rosca.
- `openSettings("coinalyze")`: importado pelo PriceChartPanel ao ligar Liquidações sem chave.
- `showTab` / `isTabActive`: importados pelo PriceChartPanel de `tabs/Tabs.js`.
- `renderOrderSimulation()`: chamado diretamente por `OrdersPanel.renderOrders`.

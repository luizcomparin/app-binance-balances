---
titulo: Referência da API local
resumo: Todas as rotas HTTP do server, com parâmetros, validação, resposta, erros, serviço responsável e quem consome na página.
arquivos: [server/routes.js, public/api/binance.js]
rotas: [GET /settings/api-key, POST /settings/api-key, GET /settings/coinalyze-key, POST /settings/coinalyze-key, POST /cache/clear, GET /raw, GET /balances, GET /positions, GET /avg-buy-prices, GET /orders, GET /orders/:asset, GET /order-history/:asset, GET /trade-history/:asset, GET /position-history/:asset, GET /liquidation-map/:asset, GET /futures-data/:asset, GET /liquidations/:asset, GET /fear-greed, GET /mining-cost, GET /market-assets, GET /yahoo/search, GET /yahoo/quotes, GET /executed-orders, GET /price-chart/:asset, GET /live, GET /alerts, POST /alerts, PUT /alerts/:id, POST /alerts/:id/active, DELETE /alerts/:id, POST /alerts/test, POST /alerts/muted, DELETE /alerts/history, GET /site, GET /site/:page]
eventos: []
storage: []
---

# API local

Todas as rotas estão em `server/routes.js`. Do lado da página, as funções correspondentes estão em `public/api/binance.js`. Formato de erro e o `handle()`: ver [visao-geral](../arquitetura/visao-geral.md#contrato-de-erro).

**Validação comum de `:asset`:** o middleware `validAsset` (em `routes.js`) faz `String(param).toUpperCase()` + `/^[A-Z0-9]{1,20}$/`, senão responde `400 { error: "Moeda inválida" }`. A moeda normalizada fica em `req.asset`. Vale para todas as rotas com `:asset`, menos `/price-chart/:asset`, que usa `validChartAsset`: aceita também um ativo do Yahoo Finance, `Y:<símbolo>` (ex.: `Y:MSTR`, `Y:PETR4.SA`, `Y:^GSPC`; regex fechada em `server/lib/yahoo.js`). As demais rotas recusam id Yahoo com 400, de propósito.

**Sem chave da Binance:** as rotas que chamam `signedGet` respondem `401 { code: "API_KEY_MISSING" }`. São elas `/raw`, `/balances`, `/positions`, `/avg-buy-prices`, `/orders*`, `/order-history`, `/trade-history`, `/position-history` e `/executed-orders`. As rotas de mercado (`/price-chart`, `/liquidation-map`, `/futures-data`, `/fear-greed`, `/mining-cost`) funcionam sem chave.

## Conta exibida (`?account=`)

Toda rota aceita `?account=main|trade` (ausente = `main`; outro valor = **400**). O *middleware* `accountScope` roda a requisição no escopo dessa conta: as rotas de dados de conta (`/balances`, `/positions`, `/orders`, `/executed-orders`, `/order-history`, `/trade-history`, `/raw`, `/avg-buy-prices`, `/live`) mostram a conta escolhida. A página manda a conta em toda chamada GET (`apiFetch`). Trade indisponível = **409** `{ error, code: "ACCOUNT_UNAVAILABLE" }` com o motivo; conta desconhecida internamente = **400** `ACCOUNT_INVALID`. Ver [contas](../funcionalidades/contas.md).

## Resumo

| Método e rota | Serviço | Função no front | Quem usa na página | Cache no server |
|---|---|---|---|---|
| `GET /accounts` | `accountsStatus` | `fetchAccounts` | Topbar (seletor de conta) | — |
| `GET /settings/api-key` | `apiKeyStatus` | `fetchApiKeyStatus` | SettingsModal (boot) | — |
| `POST /settings/api-key` | `changeApiKey` | `saveApiKey` | SettingsModal | — |
| `GET /settings/coinalyze-key` | `coinalyzeKeyStatus` | `fetchCoinalyzeKeyStatus` | SettingsModal | — |
| `POST /settings/coinalyze-key` | `changeCoinalyzeKey` | `saveCoinalyzeKey` | SettingsModal | — |
| `POST /cache/clear` | `clearAllCaches` | `clearServerCache` | Topbar ("Limpar cache") | — |
| `GET /raw` | `getRawBinanceAccount` | `fetchRaw` (**não usada**) | — | 15 s |
| `GET /balances` | `buildWalletData` | `fetchBalances` | BalancesPanel → todos via `BALANCES_UPDATED` | 15 s (conta e tickers) |
| `GET /positions` | `buildPositions` | `fetchPositions` | `core/positions.js` | 15 s + trades incrementais |
| `GET /avg-buy-prices` | `buildPositions` | — (compatibilidade) | — | idem |
| `GET /orders` | `buildOpenOrders` + `groupOrdersByAsset` | `fetchOrders` | OrdersPanel | 15 s |
| `GET /orders/:asset` | idem, filtrado | `fetchOpenOrdersForAsset` | gráfico de preço (`chartData.loadOpenOrders`) | 15 s |
| `GET /order-history/:asset` | `buildOrderHistory` | `fetchOrderHistory` | `orderHistoryTable.js` | `allOrders` 60 s + trades |
| `GET /trade-history/:asset` | `buildAssetTrades` | `fetchAssetTrades` | `tradeHistoryTable.js` | 30 s + trades |
| `GET /position-history/:asset` | `buildPositionHistory` | `fetchPositionHistory` | gráfico de preço, no replay (`chartData.loadPositionHistory`) | 30 s + trades |
| `GET /liquidation-map/:asset` | `buildLiquidationMap` | `fetchLiquidationMap` | PriceChartPanel (camada mapa) | 5 min (+ `/liquidations` 1h, com chave) |
| `GET /futures-data/:asset` | `buildFuturesData` | `fetchFuturesData` | PriceChartPanel (painéis), signalsPanel (sinal de funding, `period=1d`) | 2 min |
| `GET /liquidations/:asset` | `buildLiquidations` | `fetchLiquidations` | PriceChartPanel (painel e camada sobre o gráfico; esta com `interval=1h` também), signalsPanel (sinal de liquidações, `interval=1d`) | 5 min |
| `GET /fear-greed` | `buildFearGreed` | `fetchFearGreed` | PriceChartPanel (painel Fear & Greed), signalsPanel (sinais) | 10 min |
| `GET /mining-cost` | `buildMiningCost` | `fetchMiningCost` | PriceChartPanel (camada custo de mineração, só BTC) | 6 h |
| `GET /executed-orders` | `buildExecutedOrders` | `fetchExecutedOrders` | ExecutedOrdersPanel, `chartData.loadMyOrders` | 15 s + trades |
| `GET /price-chart/:asset` | `buildPriceChart` (ativo Yahoo: `buildYahooChart`) | `fetchKlines` | `chartData.getKlines` | 60 s (Yahoo: série 1 h ou 15 min + velas recentes 60 s) |
| `GET /market-assets` | `buildMarketAssets` | `fetchMarketAssets` | watchlist do gráfico (`watchlistStore.js`) | 15 s (ticker 24h) e 6 h (`exchangeInfo`) |
| `GET /yahoo/search` | `searchYahoo` (`services/yahooMarket.js`) | `fetchYahooSearch` | busca do "+" da aba Yahoo da watchlist (`watchlistSearch.js`) | 10 min por termo |
| `GET /yahoo/quotes` | `yahooQuotes` (`services/yahooMarket.js`) | `fetchYahooQuotes` | cotações da aba Yahoo da watchlist (`watchlistStore.loadYahooQuotes`, a cada 60 s) | 60 s por grupo de 20 símbolos |
| `GET /live` (SSE) | `openLiveStream` (`services/live.js`) | — (`EventSource` em `core/live.js`) | core/live.js → `PRICES_UPDATED`, `CANDLE_UPDATED`, `WATCH_QUOTES_UPDATED`, `LIVE_STATUS` | streams da Binance (`marketStore`, em memória) |
| `GET`, `POST`, `PUT`, `DELETE /alerts...` | `alerts` (`services/alerts.js`) | `fetchAlerts`, `sendAlert` | `alerts/alertsMenu.js` → `ALERTS_UPDATED` | em memória e em `data/alerts.json` |
| `GET /order-book/:asset` (SSE) | `openOrderBook` (`services/orderBook.js`) | — (`EventSource` em `OrderBook.js`) | livro de ordens da boleta | livro em memória, enquanto houver página |
| `GET /site`, `/site/:page` | `server.js` | — | navegador | — |
| `GET /trading/status` | `tradingStatus` (`services/trading.js`) | `fetchTradingStatus` | core/trading.js (boot, 403 de sessão, canal SSE fechado) | — |
| `POST /trading/mode` | `setTradingMode` | `postTradingMode` | Topbar (interruptor) via core/trading.js | — |
| `GET /trading/ticket/:asset` | `buildTicketContext` | `fetchTradingTicket` | OrderTicket | `exchangeInfo` 10 min |
| `POST /trading/order/test` | `testOrder` | `postTestOrder` | OrderTicket | — |
| `POST /trading/order` | `placeOrder` | `postOrder` | OrderTicket | — |
| `POST /trading/order/replace` | `replaceOrder` | `replaceTradingOrder` | OrderEditModal | — |
| `DELETE /trading/order` | `cancelOrder` | `cancelTradingOrder` | OrderTicket | — |
| `GET /trading/open-orders/:asset` | `listOpenOrders` | `fetchTradingOpenOrders` | OrderTicket | — |
| `DELETE /trading/open-orders/:asset` | `cancelAllOrders` | `cancelAllTradingOrders` | OrderTicket | — |
| `POST /trading/unresolved/ack` | `acknowledgeUnresolved` | `ackUnresolvedOrder` | OrderTicket ("Já conferi") | — |
| `GET /trading/events` (SSE) | `openTradingEvents` | — (`EventSource` em `core/trading.js`) | core/trading.js → `TRADING_STREAM_CHANGED`, `TRADING_ACCOUNT_EVENT` | — |

## Detalhes

### `GET /settings/api-key`
Resposta: `{ configured: boolean, keyHint: "…abcd" | null }`. O secret **nunca** é devolvido.

### `POST /settings/api-key`
- Middleware `sameOriginJson`: se vier `Origin`, ela precisa ser `localhost`/`127.0.0.1:<PORT>`, e o `Content-Type` precisa ser `application/json`. Senão, `403`. Limite do corpo: 2 kb.
- Corpo: `{ apiKey, apiSecret }`, ambos `/^[A-Za-z0-9]{16,128}$/`.
- O que faz:
  1. Testa as chaves com `signedGetWith(creds, "/api/v3/account")`.
  2. Lê `/sapi/v1/account/apiRestrictions` para gerar avisos de permissão.
  3. Passa a usar as chaves na hora e limpa `clearCache()` e `clearTradesCache()`.
  4. Grava no `.env` **depois** de responder (`res.on("finish")`), porque o nodemon reinicia ao ver o `.env` mudar.
- Resposta: `{ configured, keyHint, warnings: string[] }`. Erro: `400 { error }` com mensagem amigável.

### `GET|POST /settings/coinalyze-key`
- GET: `{ configured, keyHint }`.
- POST: corpo `{ apiKey }`, com `/^[A-Za-z0-9-]{16,128}$/`. **Vazio remove a chave.** Testa com `GET /exchanges` na Coinalyze, limpa `clearCache()` e grava no `.env` depois de responder. Resposta: `{ configured, keyHint }`.

### `POST /cache/clear`
- Botão "Limpar cache" do topo. Mesma proteção das Configurações (`sameOriginJson`: corpo JSON e Origin do dashboard); o corpo é ignorado (`{}`).
- `clearAllCaches()` (`services/cacheReset.js`): `clearCache()` apaga todo o cache curto, e `expireTradesCache()` faz os pares **com trades** sincronizarem de novo na próxima consulta (só os trades novos). Pares sem trades e os que não negociam mais mantêm o intervalo deles, e os `exchangeInfo`/`dailyRateCache` ficam. Não chama a Binance.
- Resposta: `{ ok: true }`. A página recarrega em seguida.

### Negociação: `/trading/*`
Ver [negociacao.md](../funcionalidades/negociacao.md). Todas passam por `localDashboardOnly` (`Host` e `Origin` do próprio dashboard). As de negociação também exigem o token da sessão em `X-App-Token`, e as de escrita exigem corpo JSON. Erros: `{ error, kind: "local"|"rejected"|"unknown", code, clientOrderId }`.
- `GET /trading/status` → `{ env, configured, keyType, keyHint, enabled, error, token, userStream, maxOrderUsdt, unresolved }`. `enabled` começa sempre `false`.
- `POST /trading/mode` corpo `{ enabled: boolean }`. Ligar testa a chave (`GET /api/v3/account`, exige `canTrade`). Na conta real, também confere as permissões da chave e que a conta não é a principal. Resposta: o status.
- `GET /trading/ticket/:asset` (modo ligado) → `{ env, symbol, status, baseAsset, quoteAsset, orderTypes, filters, price, canTrade, balances }`, com os dados do ambiente de negociação (testnet ou conta real, conforme `TRADING_ENV`), mais `symbolAllowed` (a conta pode negociar o par).
- `POST /trading/order/test` (modo ligado) corpo `{ symbol, side, type, quantity?, quoteOrderQty?, price?, stopPrice?, clientOrderId? }` (formato validado por `normalizeOrderInput`) → `{ ok, env, order, commission, orderCounts }`. Não cria ordem.
- `POST /trading/order` (modo ligado): mesmo corpo, com `clientOrderId` **obrigatório** (`app-…`).
  - **Cria a ordem.** Antes, o server **revalida** com filtros, preço, livro, saldo, status do par e `TRADING_MAX_ORDER_USDT`. Valor fora do passo é recusado.
  - Uma escrita por vez (409 se houver outra) e 409 se houver uma ordem com resultado desconhecido não esclarecida.
  - Resposta: `{ ok, env, order, reconciled, orderCounts }`, onde `order` é a resposta FULL da Binance (`status`, `orderId`, `executedQty`, `cummulativeQuoteQty`, `fills`), conferida com o enviado.
  - Nunca reenvia: em resultado desconhecido, consulta por `origClientOrderId` (`reconciled: true` se achar). Senão, responde `502` com `kind: "unknown"` e trava novas ordens.
- `POST /trading/order/replace` (modo ligado) corpo `{ symbol, orderId, original: { price, quantity }, price, quantity, clientOrderId }`, com o `clientOrderId` da ordem **nova** → `{ ok, env, order, replacedOrderId, reconciled, orderCounts }`. Altera preço e quantidade: cancela a ordem e cria outra (`cancelReplace`).
  - 409 se a ordem mudou ou não pode ser alterada. `code: "-2022"` = nada mudou; `code: "-2021"` = a original foi cancelada e a nova **não** foi criada.
- `GET /trading/open-orders/:asset` (modo ligado) → `{ env, symbol, orders: [{ orderId, clientOrderId, fromApp, symbol, side, type, status, price, stopPrice, origQty, executedQty, time, updateTime }], unresolved }`. Também tenta esclarecer a ordem travada.
- `DELETE /trading/order` (modo ligado) corpo `{ symbol, orderId }` → `{ ok, env, order, reconciled }`. Confere par, `orderId` e status `CANCELED`.
- `DELETE /trading/open-orders/:asset` (modo ligado) corpo `{ expectedOrderIds: ["123", ...] }` (até 1.000; corpo até 16 kb), as ordens vistas na lista. O server confere que são exatamente as abertas (lista mudou = 409, nada cancelado). Resposta `{ ok, env, canceled, reconciled }`, conferindo cada item. Sem ordens → 409.
- `GET /trading/events?token=…` (SSE, modo ligado, senão 403): eventos `stream` (`{ status, error }` do *user data stream*) e `account` (evento lido: `execution` | `balances` | `balanceUpdate` | `listStatus` | `resync` | `invalid`). O token vai na URL porque o `EventSource` não manda cabeçalhos (`tradingTokenFromQuery`). Desligar o modo encerra o canal.
- `POST /trading/unresolved/ack` (modo ligado) corpo `{ clientOrderId }` da ordem travada → status. Sem trava ou com outro id = 409. Ver [negociacao](../funcionalidades/negociacao.md#ordens-abertas-e-cancelamento-ot-orders-na-boleta).
- `GET /trading/status` também traz `userStream` (`{ status, error }`), `maxOrderUsdt` e `unresolved` (`{ symbol, clientOrderId, reason, needsAck }` ou `null`). `GET /trading/ticket/:asset` também traz `maxOrderUsdt`.
- A resposta de `GET /trading/ticket/:asset` também traz `bestBid` e `bestAsk` (`bookTicker`), `commission` (resposta de `account/commission`, ou `null` com o motivo em `commissionError`), `bnbFree` e `bracketSupport` (`{ single, both }`: o par aceita TP ou SL, e os dois juntos).
- **TP/SL:** os corpos de `POST /trading/order` e `/trading/order/test` aceitam `takeProfit?` e `stopLoss?` (preços de disparo), só em compra `LIMIT`/`LIMIT_MAKER`. A resposta da ordem ganha `legs: [{ kind: "TP"|"SL", orderId, stopPrice, status }]` e `legsWarning` (texto ou `null`); a do teste, `entryOnly` (só a compra foi testada). Em `open-orders`, `inList` marca a ordem que faz parte de um conjunto.

### `GET /raw`
JSON cru de `/api/v3/account` (saldos, permissões…). Não é usada pela página.

### `GET /balances`
```js
{ total_usdt, usdt_brl_price | null, usdt_brl_change_24h_pct | null, change_24h_usdt, change_24h_pct | null,
  assets: [{ asset, qty, priceUSDT, freeUSDT, lockedUSDT, totalUSDT, change24hPct, change24hUSDT, pct }], // ordenado por pct desc
  unpriced: [{ asset, qty }] }   // sem cotação: fora do total
```
`usdt_brl_change_24h_pct` é a variação de 24h do par USDT/BRL (watchlist do gráfico de preço). Os preços dos pares acompanhados pelo tempo real vêm do stream (`overlayLivePrices`), como no `/live`. Note o **snake_case** no nível de cima e o camelCase dentro de `assets`. Veja [carteira-e-cards](../funcionalidades/carteira-e-cards.md).

### `GET /positions`
```js
{ positions: { [asset]: { asset, qty, currentPriceUSDT, avgBuyPriceUSDT, avgSellPriceUSDT, soldQtyCycle,
                          costBasisUSDT, marketValueUSDT, unrealizedPnlUSDT, unrealizedPnlPct, realizedPnlUSDT,
                          realizedPnlCycleUSDT, investedUSDT, coverage, tradesCount, symbols } },
  totals: { costBasisUSDT, marketValueUSDT, unrealizedPnlUSDT, unrealizedPnlPct, realizedPnlUSDT },
  errors: [{ symbol, error }], generatedAt }
```
Só cobre as moedas **em carteira**, excluindo stablecoins em USD, BRL e `LD*`. Veja [saldos-e-pnl](../funcionalidades/saldos-e-pnl.md).

### `GET /avg-buy-prices`
`{ [asset]: avgBuyPriceUSDT }`. Existe por compatibilidade; a página não usa.

### `GET /orders` e `GET /orders/:asset`
- `/orders`: `{ [baseAsset]: Order[] }`.
- `/orders/:asset`: `Order[]` (ou `[]`).
- Cada `Order` é a ordem crua da Binance acrescida de `baseAsset, quoteAsset, remainingQty, totalQuote, quotePriceUSDT, totalUSDT | null, currentPrice, distancePct, marketValueUSDT`. Veja [ordens-abertas](../funcionalidades/ordens-abertas.md).

### `GET /order-history/:asset`
`{ asset, orders: [...], errors, generatedAt }`.
- Ordens **encerradas** (sem `NEW`, `PARTIALLY_FILLED` ou `PENDING_NEW`) de todos os pares `<asset>/{USDT,FDUSD,USDC,BUSD,BRL,BTC,ETH,BNB}`.
- Usa as **últimas 1000 por par** e ordena por `time` desc.
- Cada ordem traz `fills: [{ time, price, qty, quoteQty, commission, commissionAsset, isMaker }]`, além de `avgPrice` e outros campos.

### `GET /trade-history/:asset`
`{ asset, trades: [{ id, orderId, symbol, baseAsset, quoteAsset, time, side, price, qty, quoteQty, totalUSDT | null, commission, commissionAsset, isMaker }], errors, generatedAt }`, ordenados por `time` desc.

### `GET /position-history/:asset`
`{ asset, steps: [{ t, qty, avgBuyPriceUSDT | null, avgSellPriceUSDT | null, realizedPnlCycleUSDT }], errors, generatedAt }`: a posição logo depois de cada trade, do mais antigo ao mais novo, com a conta de `/positions`. Vale também para moeda fora da carteira. Estáveis e BRL: `steps: []`.

### `GET /executed-orders`
`{ orders: [{ symbol, orderId, baseAsset, quoteAsset, side, qty, quoteQty, totalUSDT | null (sem cotação), fees: {asset: qty}, feeUSDT, fills, time, avgPrice }], errors, generatedAt }`. São os trades agrupados por ordem, **só das moedas em carteira**.

### `GET /price-chart/:asset`
Parâmetros:
- `interval=1s|1m|3m|5m|15m|30m|1h|2h|4h|6h|8h|12h|1d|3d|1w|1M` (os tamanhos de vela da Binance) ou `2w|3w|2M|3M|6M|12M` (montadas pelo server das velas `1w`/`1M`), todos em `CHART_INTERVALS`, com `limit` opcional de 1 a 1000 (padrão 1000) e `before=<ms>` opcional (velas que terminam antes desse instante). Qualquer outro `interval` dá `400 "Intervalo inválido"`.
- Compatibilidade: sem `interval`, `range=7d|30d|90d|1y|all` ou `<n>d|<n>m|<n>y` escolhe a vela. Com `before`, devolve 500 velas.

Resposta: `{ asset, symbol, quote, interval, points: [{ time, open, high, low, close, volume, buyVolume }] }`. Na página mais recente (sem `before`), se o tempo real acompanha o par + vela, a última vela vem do stream. `quote` é a moeda dos preços: `"USDT"` ou, para `asset = USDT`, `"BRL"` (par `USDTBRL` como na Binance, sem inverter). O volume vem em USDT. `buyVolume` é a parte do volume que veio de compras agressivas da moeda (o *taker buy*), também em USDT, e alimenta o indicador CVD/Delta. No par invertido, vale `volume − USDT comprado`. Para moeda só com par `USDT<asset>`, o preço é invertido.

Erro quando não existe par: `500 "Não existe par X/USDT na Binance"` (ou `"Não existe par USDT/BRL na Binance"`). Veja [velas-e-timeframe](../funcionalidades/grafico-de-preco/velas-e-timeframe.md).

**Ativo do Yahoo Finance** (`:asset` = `Y:<símbolo>`, na URL com `encodeURIComponent`, ex.: `/price-chart/Y%3AMSTR`; minúsculas viram maiúsculas). A página abre esses ids pela aba Yahoo da watchlist (ver [spec](../specs/acoes-yahoo-finance.md)).
- `interval` só `1m|5m|15m|30m|1h|4h|1d|1w|1M` e as montadas; outro de `CHART_INTERVALS` dá `400 "Tamanho de vela indisponível para este ativo"`. Sem `interval`, o `range` escolhe a vela como para as criptos (todas as que ele escolhe existem no Yahoo).
- `before` pode ser **negativo** (velas antes de 1970: o ^GSPC vai até 1927).
- Resposta: `{ asset: "Y:MSTR", symbol: "MSTR", source: "yahoo", quote, name, instrumentType, timezone, priceHint, session, interval, points }`. `quote` é a **moeda nativa** do ativo (`"USD"`, `"BRL"`…); `instrumentType` = `EQUITY | ETF | INDEX | FUTURE | CURRENCY`; `timezone` = fuso da bolsa; `priceHint` = casas decimais; `session` = `{ startMs, endMs }` do pregão regular de hoje, ou `null`.
- `points`: mesmo formato. 1d/1w/1M começam às 00:00 UTC da data da bolsa (1w na segunda, 1M no dia 1). `volume` em dinheiro, na moeda do ativo (ações × fechamento; índice e câmbio costumam vir com 0). `buyVolume` é sempre `null` (sem CVD).
- Paginação igual à das criptos: as `limit` velas mais recentes antes de `before`; página com menos de `limit` = começo do histórico. O intraday só vai até a retenção do Yahoo (1h/4h: 729 dias; 5m–30m: 59 dias; 1m: 29 dias); antes disso, página vazia.
- Erros (500): `"Ativo não encontrado no Yahoo Finance: …"`, `"Período indisponível no Yahoo Finance: …"`, `"Yahoo Finance indisponível: …"` e o limite local de 60 requisições por minuto (`"Limite de requisições da Yahoo Finance atingido (tente em Ns)"`).

### `GET /order-book/:asset`
Conexão **Server-Sent Events** com o livro de ordens de `<MOEDA>/USDT` (mercado real), agrupado em faixas de `?step=0.01` (obrigatório; inválido = 400). Só aceita `Host`/`Origin` do dashboard. Eventos:
- `status`: `{ status: "connecting" | "live" | "reconnecting" | "error", message? }`.
- `book`: `{ symbol, step, bids, asks, last }`. `bids`/`asks`: até 40 linhas `[preço, quantidade, total em USDT]`, da melhor oferta para a pior; `last` = último preço negociado. No máximo 2 por segundo, só quando algo mudou.

Veja [livro-de-ordens](../funcionalidades/livro-de-ordens.md).

### `GET /live`
Conexão **Server-Sent Events** (`text/event-stream`), aberta pela página com `EventSource`. Parâmetros opcionais: `chart=<moeda>&interval=<um de CHART_INTERVALS, 1s a 12M>` (com moeda inválida ou intervalo fora de `CHART_INTERVALS`, a conexão segue sem gráfico) e `watch=SOL,LTC` (moedas da watchlist, até 50; as inválidas são ignoradas). Eventos:
- `status`: `{ status: "connecting" | "live" | "reconnecting" | "off" }`. É o estado do stream da Binance; `"off"` = nada a acompanhar ainda (sem carteira).
- `prices`: `{ wallet, positions, at }`. `wallet` tem o formato de `/balances` e `positions` o de `/positions` (ou `null` se o P&L nunca foi calculado), ambos recalculados com os preços ao vivo. No máximo 1 por segundo, só quando algum preço mudou.
- `quotes`: `{ [moeda]: { price, change24hPct | null } }` das moedas de `watch` (USDT em BRL). No máximo 1 por segundo; moeda sem cotação não vem.
- `account`: `{ balances, orders, assets }`. Vem quando o *polling* da conta (a cada 45 s, só com página conectada e chave configurada) vê saldos ou ordens abertas diferentes do que foi buscado da última vez, ou ~0,2 s depois de um evento da conta de negociação (conta de Trade exibida e modo ligado). `balances`/`orders` dizem o que mudou e `assets` traz as moedas com saldo diferente. A página busca de novo o que é seu.
- `alerts`: o estado de `GET /alerts`, na conexão e a cada mudança.
- `futures`: `{ asset, mark, nextFunding: { r, t } | null, oi: { t, v } | null }`, do contrato perpétuo da moeda do gráfico. `mark` vem em preço da moeda (dividido pelo multiplicador do contrato), `nextFunding` é o funding previsto da próxima cobrança e `oi` é o open interest atual em USDT. No máximo 1 por segundo.
- `liquidations`: `{ asset, events: [{ t, side: "long" | "short", usd, price }] }`, as liquidações da Binance nesse contrato (stream `forceOrder`, uma amostra).
- `candle`: `{ asset, interval, point: { time, open, high, low, close, volume, buyVolume }, closed }`. É a vela em andamento do gráfico pedido, no formato dos `points` de `/price-chart`. No máximo 1 por segundo.

Na conexão, o server manda logo o `status` e o estado atual (`prices` e `candle`, se já houver). Comentário de *keep-alive* a cada 15 s, `retry: 3000`. Veja [tempo-real](../funcionalidades/tempo-real.md).

### `/alerts`
Todas exigem `Host` e `Origin` do dashboard; as com corpo, `application/json` (até 2 kb). Toda mudança responde o **estado completo**, igual ao `GET /alerts`: `{ alerts, activeCount, muted, sounds: { short, insistent }, problems: [texto], history: [{ id, account, asset, title, text, note, at, late }] }`. Cada alerta: `{ id, kind, account, asset, note, repeat, insistent, sound, active, createdAt, lastFiredAt, fireCount, label }`, mais `target`, `direction` e `cooldownMin` (preço) ou `side` (ordem).

- `POST /alerts` cria na conta de `?account=`. `asset` é uma moeda da Binance ou, **só no tipo preço**, um id do Yahoo Finance (`Y:MSTR`; nos outros tipos, `400`). Preço: `{ kind: "price", asset, direction: "up"|"down"|"cross", target, cooldownMin?, repeat?, note?, insistent?, sound? }`. Indicador: `{ kind: "indicator", asset, interval: "15m"|"1h"|"4h"|"1d"|"1w", indicator: "rsi"|"price-ma"|"ma-cross"|"macd-signal"|"macd-zero"|"bollinger"|"volume", direction: "above"|"below", ...parâmetros }` (ver [alertas](../funcionalidades/grafico-de-preco/alertas.md#indicadores)); histórico insuficiente = `400`. Ordem: `{ kind: "order", asset | null (todas), side?: "any"|"BUY"|"SELL", ... }`.
- `PUT /alerts/:id` troca a configuração (corpo completo) e liga. `POST /alerts/:id/active` `{ active }` liga ou pausa. `DELETE /alerts/:id` exclui.
- `POST /alerts/test` `{ sound, insistent }` mostra uma notificação de teste e responde `{ ok: true }`. `POST /alerts/muted` `{ muted }`. `DELETE /alerts/history` limpa os disparos.

Erros `{ error }`: `400` campo inválido, `404` alerta inexistente, `409` conta indisponível, `502` sem leitura do preço ou da conta, `500` falha ao gravar ou notificar. Veja [alertas](../funcionalidades/grafico-de-preco/alertas.md).

### `GET /market-assets`
`{ assets: [{ asset, price, change24hPct | null, volumeUSDT }] }`, por volume de 24h (do maior para o menor). Só dados de mercado: moedas com par `XUSDT` em negociação e o USDT (preço em BRL, do `USDTBRL`). Veja [watchlist-e-seletor](../funcionalidades/grafico-de-preco/watchlist-e-seletor.md#adicionar-e-excluir-moedas).

### `GET /yahoo/search?q=`
Busca de ativos do Yahoo Finance por ticker ou nome, para o "+" da aba Yahoo da watchlist. `q`: 1 a 40 caracteres (sem espaços nas pontas); fora disso, `400 "Termo de busca inválido (1 a 40 caracteres)"`.

Resposta: `{ results: [{ id: "Y:MSTR", symbol: "MSTR", name | null, type, exchange | null }] }`, até 20, na ordem de relevância do Yahoo. `type` = `EQUITY | ETF | INDEX | FUTURE | CURRENCY | MUTUALFUND` (cripto, opções e outros tipos ficam fora). Se o termo tem forma de ticker e a busca do Yahoo não o trouxe (ex.: `USDBRL=X`; o Yahoo só acha `BRL=X`), o server confere o ticker no `/v7/finance/spark` e, se existir, ele vem em primeiro. Nome antigo ("micro strategy") não acha nada. Erros do Yahoo: 500 com a mensagem (`"Yahoo Finance indisponível: …"`, limite local de 60/min).

### `GET /yahoo/quotes?ids=`
Cotação de hoje dos ativos da aba Yahoo da watchlist (a página pede a cada 60 s; nunca pelo `/live`). `ids`: até 50 ids `Y:<símbolo>` separados por vírgula (na URL com `encodeURIComponent`; minúsculas viram maiúsculas, repetidos saem). Algum inválido ou mais de 50: `400 "Lista de ativos do Yahoo inválida (até 50 ids Y:<símbolo>)"`. Vazio: `{ quotes: {} }`.

Resposta: `{ quotes: { "Y:MSTR": { price, change24hPct | null, currency, name | null } } }`. `price` = último preço (`regularMarketPrice`), na moeda nativa (`currency`); `change24hPct` = variação do pregão (`regularMarketChangePercent`; sem ela, sobre o fechamento anterior). Ativo inexistente fica fora. O server pede ao Yahoo em grupos de 20 (limite do spark).

### `GET /liquidation-map/:asset`
`{ available: true, asset, symbol, multiplier, price, bucket, from, hours, ratios: { globalLongAccount, topLongPosition }, levels: [{ price, long, short }], segments: [{ p, s: "L"|"S", f, t|null, u }], calibration, leverage, model, generatedAt }`.

`calibration` (ajuste com liquidações reais da Binance via Coinalyze): `{ available: true, exchange: "Binance", hours, model: { long, short }, real: { long, short }, factor: { long, short } (número ou null), correlation (−1 a 1 ou null) }` ou `{ available: false, reason: "no-key" | "invalid-key" | "no-market" | "error" | "few-hours" | "no-data", message? }`. Com a calibração, `levels` e `segments` já vêm multiplicados pelo fator de cada lado. `correlation` é do modelo já calibrado.

`leverage` (divisão por alavancagem usada): `{ fitted, tiers: [{ leverage, weight }], defaultTiers, hours, correlation: { default, fitted }, validation: { hours, default, fitted } }`. `fitted: false` vem com `reason: "no-data"` (sem liquidações reais), `"few-hours"` ou `"no-gain"` (a ajustada não acertou mais fora do ajuste), e então `tiers` é a padrão. `model.leverageTiers` é a divisão usada e `model.defaultLeverageTiers`, a padrão.

Sem dados: `{ available: false, reason: "no-perpetual" | "no-data" }`. Veja [mapa-de-liquidacao](../funcionalidades/grafico-de-preco/mapa-de-liquidacao.md).

### `GET /futures-data/:asset?period=1h|4h|1d`
Período padrão: `1d`. Outro valor dá `400 "Período inválido"`.

Resposta: `{ available: true, asset, symbol, multiplier, period, oi: [{t,v}], globalLS: [{t,l}], topLS: [{t,l}], funding: [{t,r}], nextFunding: {r,t} | null, generatedAt }`.

Sem perpétuo: `{ available: false, reason: "no-perpetual" }`. Veja [paineis-de-futuros](../funcionalidades/grafico-de-preco/paineis-de-futuros.md).

### `GET /liquidations/:asset?interval=1h|4h|1d|1w|1M`
A página só pede `1h`, `4h` ou `1d` (`sourcePeriod` da vela do gráfico); `1w` e `1M` dão o mesmo diário.

Resposta: `{ available: true, asset, interval, exchanges: [...], rows: [{ t, long, short, by: { Binance: {long, short}, ... } }], generatedAt }`.

Sem dados: `{ available: false, reason: "no-key" | "invalid-key" | "no-market" | "error", message? }`, **sempre com status 200**. Veja [liquidacoes-reais](../funcionalidades/grafico-de-preco/liquidacoes-reais.md).

### `GET /fear-greed`
Sem parâmetros: o índice é do mercado, não de uma moeda.

Resposta: `{ available: true, source: "alternative.me", rows: [{ t, v, c }], generatedAt }`. `rows` traz todo o histórico diário em ordem de tempo: `t` é o instante do dia em ms (00:00 UTC), `v` o valor de 0 a 100 e `c` a zona informada pela API (`"extreme-fear" | "fear" | "neutral" | "greed" | "extreme-greed"`, ou `null` se vier uma classificação desconhecida).

Sem dados: `{ available: false, reason: "no-data" | "error", message? }`, **sempre com status 200**. Veja [fear-and-greed](../funcionalidades/grafico-de-preco/fear-and-greed.md).

### `GET /mining-cost`
Sem parâmetros: é sempre do Bitcoin.

Resposta: `{ available: true, source: "mempool.space", rows: [{ t, low, high }], assumptions: { kwhLow, kwhHigh, smoothDays, efficiencyNow }, generatedAt }`. `rows` traz um dia por linha, desde 2014, em ordem de tempo: `t` é o instante do dia em ms (00:00 UTC), `low` e `high` o custo de energia por BTC em US$ com a energia barata e cara. `assumptions` traz os dois preços de energia (US$/kWh), os dias da média do hashrate e a eficiência média usada hoje (J/TH).

Sem dados: `{ available: false, reason: "no-data" | "error", message? }`, **sempre com status 200**. Veja [custo-de-mineracao](../funcionalidades/grafico-de-preco/custo-de-mineracao.md).

## Ao criar ou alterar uma rota

Siga o [checklist de convenções](../arquitetura/convencoes.md#nova-rota) e atualize a tabela acima e a seção de detalhes.

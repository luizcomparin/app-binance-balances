---
titulo: Tempo real (preços, P&L e vela do gráfico)
resumo: Ponte SSE (GET /live) entre os streams públicos da Binance e a página. Preços da carteira, P&L e a vela em andamento do gráfico se atualizam sozinhos; interruptor "Ao vivo" no topo.
arquivos: [public/components/price-chart/liveFutures.js, server/stream/streamClient.js, server/stream/marketStore.js, server/services/live.js, server/lib/klines.js, server/lib/priceConversion.js, server/lib/accountSignature.js, public/core/live.js, public/core/wallet.js, public/components/price-chart/liveCandle.js]
rotas: [GET /live]
eventos: [ALERTS_UPDATED, PRICES_UPDATED, CANDLE_UPDATED, ACCOUNT_CHANGED, FUTURES_UPDATED, LIQUIDATIONS_UPDATED, WATCH_QUOTES_UPDATED, LIVE_STATUS]
storage: [liveMode]
---

# Tempo real

Plano completo, fases e progresso: [backlog/tempo-real.md](../backlog/tempo-real.md).

## O que faz

Com o interruptor **Ao vivo** do topo ligado (padrão), estes dados se atualizam sozinhos, cerca de 1 vez por segundo:

- os preços, o valor e a variação de 24h dos cards do topo, da faixa de ativos e da tabela de Saldos;
- o P&L não realizado (tabela e resumo da aba Saldos);
- a cotação USDT/BRL (valores em BRL);
- a watchlist do gráfico de preço, inclusive as moedas fora da carteira;
- a **vela em andamento** do gráfico de preço, com as médias móveis e o Bollinger. Os painéis (volume, CVD, RSI, MACD, futuros), as sobreposições e o "Preço atual" são refeitos a cada 5 s e quando nasce uma vela nova.

Saldos e ordens também acompanham a conta, por *polling* no server a cada 45 s. Quando algo muda (trade, ordem criada, executada ou cancelada, depósito), a página busca de novo, sem o "Carregando...":
- carteira e P&L;
- a aba Ordens Abertas e a aba Ordens Executadas (esta só se já foi aberta);
- no gráfico: as linhas de ordens abertas, os marcadores de executadas e as abas de histórico da moeda aberta.

A bolinha do botão mostra o estado: **verde** = ao vivo, **âmbar pulsando** = conectando, reconectando ou esperando a carteira, **cinza** = desligado ou pausado. Com a aba do navegador escondida, a conexão fica pausada e, ao voltar, o server manda o estado atual. Desligado, o app volta ao modo foto: só o **Atualizar** busca de novo.

Do **contrato perpétuo** da moeda do gráfico (quando existe):
- o funding previsto da próxima cobrança ("próxima ≈" no título do painel de funding);
- o open interest atual, como valor da vela atual no painel de OI (a cada 30 s);
- as liquidações da Binance, somadas às da Coinalyze no painel de liquidações e nas liquidações sobre o gráfico (precisa da chave da Coinalyze, como antes).

Esses dados entram no próximo redesenho do gráfico (até 5 s).

Também acompanham o tempo real:
- gráficos de distribuição (a cada 30 s, com a aba visível, sem animação);
- simulação de ordens (valor de mercado de hoje de cada ordem) e simulação de valorização (com o modal aberto);
- sinais, recalculados logo depois do fechamento da vela diária (00:00 UTC);
- título do funding com a contagem até a cobrança e o mark price;
- liquidações sem a chave da Coinalyze: só as da Binance, desde que o painel foi ligado.

**Não ficam ao vivo:** long/short (a Binance só publica em períodos de 5 min), Fear & Greed (diário), custo de mineração, mapa de liquidação e Bybit/OKX nas liquidações (só no Atualizar).

## Página (front)

- `public/core/live.js`: um único `EventSource` em `/live` (`?chart=MOEDA&interval=1h` com o gráfico aberto).
  - `initLive()` (chamado no boot, depois de os componentes passarem a escutar os eventos) e o `visibilitychange`: abre ou fecha a conexão. Com [alerta](grafico-de-preco/alertas.md) ativo, ela **não** fecha com a aba escondida.
  - `setLiveEnabled(on)` / `isLiveEnabled()`: o interruptor, salvo em `liveMode`. O [replay do gráfico](grafico-de-preco/replay.md) o desliga com `{ persist: false }`, sem mexer na escolha salva, e o religa ao sair. Com a [negociação](negociacao.md) ligada, desligar o "Ao vivo" desliga a negociação antes, e a queda da conexão (`reconnecting`) também a desliga (`core/liveTrading.js`). A renovação programada do stream no server usa `connecting`, para não contar como queda.
  - `setLiveChart(asset, interval)`: chamado pelo `loadChart` do PriceChartPanel; troca de moeda ou de vela reabre a conexão pedindo o novo par. Ativo do Yahoo (`Y:…`) não tem stream: o `loadChart` manda `setLiveChart(null, …)` e a conexão segue só com os preços.
  - `setLiveWatch(moedas)`: moedas adicionadas à watchlist (`&watch=SOL,LTC`). Mudança na lista reabre a conexão 0,8 s depois. Evento `quotes` → `WATCH_QUOTES_UPDATED`.
  - Evento `prices` do server → `applyLivePrices(payload)` (`core/wallet.js`) → `PRICES_UPDATED`. Evento `candle` → `CANDLE_UPDATED`. Eventos `account`, `futures` e `liquidations` → `ACCOUNT_CHANGED`, `FUTURES_UPDATED` e `LIQUIDATIONS_UPDATED`. Evento `status` → `LIVE_STATUS`.
- `public/core/wallet.js`: **um só caminho** para a carteira entrar no `state`, seja da foto, seja do tempo real.
  - `applyWalletData(data)`: usado por `BalancesPanel.loadBalances` (foto) e pelo tempo real.
  - `applyLivePrices({ wallet, positions })`: só troca as posições se o P&L já foi carregado e não está recarregando nem com erro.
  - `mergePositions()`: veio do BalancesPanel.
- As listas que redesenham a cada preço (tabela de Saldos, faixa de ativos e watchlist) usam `patchKeyedList` (`core/dom.js`): com as mesmas moedas na mesma ordem, só os números mudam, e seleção de texto, *hover*, arraste e o seletor de cor não são interrompidos. A faixa de ativos mantém a ordem da tela durante o tempo real (`keepOrder`) e só reordena por valor quando a carteira é carregada de novo.
- Quem escuta `PRICES_UPDATED`: StatGrid (`renderStatCards(wallet)`), AssetStrip, BalancesPanel (`renderBalances` + `renderPnlSummary`) e PriceChartPanel (`watchlist.refresh()`). **Não** escutam: ChartsPanel, orderSimulation e o `.last-update` do topo e do rodapé (continuam no `BALANCES_UPDATED`, que só vem da foto).
- Gráfico (`PriceChartPanel.js`, seção "tempo real"):
  - `onLiveCandle` encaixa a vela com `mergeLivePoint` (`liveCandle.js`).
  - **Caminho rápido:** `chart.tick(points)` (`createChart.js`) atualiza só a última vela (`series.update`) e o último valor das médias e do Bollinger.
  - `fullLiveRender()` refaz o resto no máximo a cada `LIVE_FULL_RENDER_MS` (5 s) e na hora quando nasce uma vela nova.
  - Faltando velas (`"gap"`), `resyncLatest()` descarta a página mais recente do cache (`invalidateLatestKlines`) e recarrega mantendo a posição.
  - Com a aba do gráfico fora da tela, só `view.points` é atualizado; o `TAB_CHANGED` redesenha ao voltar.
- Quem escuta `ACCOUNT_CHANGED`:
  - BalancesPanel (`balances` → `loadBalances({ quiet: true })`, que também refaz o P&L e emite `BALANCES_UPDATED`);
  - OrdersPanel (`orders` → `loadOrders({ quiet: true })`);
  - ExecutedOrdersPanel (`balances` → `refreshExecutedOrders({ quiet: true })`);
  - PriceChartPanel (`onAccountChanged`: `invalidateAssetCache` + `reloadOpenOrders`; com `balances`, também `reloadMyOrders`, `reloadHistory` e `reloadTrades`).
- Futuros no gráfico (`PriceChartPanel.js`):
  - `onLiveFutures` troca `nextFunding` e acrescenta o OI atual (`withLiveOi`, `liveFutures.js`) em `view.fut.data` e no `futCache`;
  - `liveLiqEvents` guarda, por moeda, as liquidações recebidas desde que o painel "só ao vivo" (sem chave da Coinalyze) apareceu para ela (`rememberLiquidations`, até 20 mil); trocar de vela ou voltar à moeda remonta o painel com elas (`liveOnlyLiquidations`). Enquanto outra moeda está aberta, as dela não chegam (o server só manda as do gráfico aberto);
  - `onLiveLiquidations` soma as liquidações (`addLiveLiquidations`) nas linhas de `view.liqReal` (período de 1h, 4h ou 1 dia, conforme a vela) e de `view.liqHourly` (1h), só as posteriores ao `generatedAt` de cada uma;
  - os dois pedem `scheduleLiveRender()` (o mesmo redesenho de no máximo a cada 5 s da vela).
- Topbar: `.live-toggle` (`.live-dot`, classes `is-live` / `is-waiting`, `aria-pressed`) e `renderLiveToggle(status)`.
- Watchlist: não redesenha no meio de um arraste nem com o seletor de cor focado (a cor escolhida tira o foco).

## Server

- `GET /live` (`routes.js`) → `openLiveStream(res, chart, account, watch)` em `services/live.js`. `watch` passa por `parseWatch` (`lib/marketAssets.js`, até 50 moedas). `chart` só vale com moeda `/^[A-Z0-9]{1,20}$/` e `interval` em `CHART_INTERVALS`.
- `stream/streamClient.js`: `createStreamClient({ name, url, onMessage, onStatus })` → `{ setStreams(list) }`.
  - **Uma** conexão WebSocket com streams combinados (`wss://stream.binance.com:9443/stream`).
  - `SUBSCRIBE`/`UNSUBSCRIBE` pela diferença (`diffStreams`), com no máximo 4 mensagens por segundo, até 100 streams por mensagem e até `MAX_STREAMS` (1024).
  - Reconexão com `reconnectDelay` (1 s, 2 s, 4 s… até 30 s) e renovação com 23 h. Lista vazia fecha a conexão.
  - *Watchdog*: 2 min sem nenhuma mensagem (conexão "meio aberta" depois de trocar de rede ou acordar da suspensão) derruba e reconecta.
  - Fechar (lista vazia, renovação, *watchdog*) trata a conexão como fechada na hora (`drop`): o `close` do WebSocket pode levar segundos, e uma assinatura nova nesse meio tempo iria para um socket fechando.
- Conexão dos **futuros** (segundo `createStreamClient`, em `wss://fstream.binance.com/market/stream`): `<contrato>@markPrice@1s` e `<contrato>@forceOrder` do contrato perpétuo de cada gráfico aberto (`getPerpetualFor`, guardado em `client.futures`).
- `stream/marketStore.js`: o "agora" do mercado.
  - `setTicker` / `setCandle` (a partir de `parseMiniTicker` / `parseKline`).
  - `overlayLivePrices(prices, openPrices, baseAt)` sobrepõe a um mapa de cotações os preços ao vivo **mais novos que ele** (`baseAt` = quando o mapa foi buscado: `lastTickers24h().at`, `allPricesFetchedAt()`). Não há prazo: o miniTicker só chega quando há negócio, então numa moeda parada o último valor do stream continua sendo o atual (descartá-lo por idade faria o preço voltar para uma foto mais velha).
  - `liveCandle(symbol, interval)` devolve a vela em andamento recente.
- `services/live.js` (hub): só conecta na Binance enquanto houver página conectada.
  - **Streams:** `<par>@miniTicker` dos pares que dão preço às moedas da carteira (`priceSymbolsInUSDT`, atualizados a cada `/balances` por `onWalletBalances`), mais `usdtbrl@miniTicker` e `<par>@kline_<vela>` do gráfico de cada página e o `@miniTicker` das moedas da watchlist dela (`watch`).
  - A cada 1 s (`FLUSH_MS`), se algo mudou, manda `prices` = `{ wallet: liveWallet(...), positions: livePositions(...), at }` e `candle` = `{ asset, interval, point, closed }` às páginas daquele par. Com preço novo, cada página com `watch` recebe também `quotes`.
  - Comentário de *keep-alive* a cada 15 s.
  - **Futuros:** `futuresState` por contrato (`mark`, `funding`, `oi`, liquidações a enviar), a partir de `parseMarkPrice` / `parseForceOrder`. No *flush*, `flushFutures` manda `futures` = `{ asset, mark, nextFunding, oi }` e `liquidations` = `{ asset, events: [{ t, side, usd, price }] }`, com os preços divididos pelo multiplicador do contrato (lote, ex.: `1000PEPE`). `pollOpenInterest` (a cada `OI_POLL_MS` = 30 s, e 3 s depois de uma página conectar) busca `/fapi/v1/openInterest` e guarda `oi = { t, v: contratos × mark }`.
  - ***Polling* da conta** (`pollAccount`, a cada `ACCOUNT_POLL_MS` = 45 s, só com página conectada e chave configurada):
    - busca `/account` e `/openOrders` (caches de 15 s) e compara com os últimos saldos guardados (`walletBalances`, `changedAssets`) e com a assinatura das últimas ordens abertas buscadas (`lastOpenOrdersSignature`, `ordersSignature`);
    - saldo diferente: `expireTradesFor(moedas)`, `setWalletBalances` (a carteira ao vivo passa a usar as quantidades novas e os pares acompanhados se ajustam) e manda `account` = `{ balances, orders, assets }`;
    - com a negociação ligada, um evento da conta de Trade antecipa a releitura dela (`refreshAccount`: ignora os caches de 15 s e sempre avisa com `orders: true`). Ver [negociacao.md](negociacao.md#tempo-real-da-conta-de-negociação-n5);
    - página que (re)conecta: confere 10 s depois (`ACCOUNT_POLL_ON_CONNECT_MS`), se o último *polling* foi há mais de 15 s.
  - Na conexão, manda logo o estado atual. Com o server recém-iniciado, busca a carteira uma vez.
- **Foto = tempo real.** As rotas REST leem do mesmo estado:
  - `buildWalletData` e `buildPositions` passam os preços por `overlayLivePrices`.
  - A página mais recente de `buildPriceChart` encaixa a `liveCandle` (`mergeLivePoint` em `lib/klines.js`).
  - `liveWallet(prices, openPrices)` (`wallet.js`) e `livePositions(prices)` (`positions.js`) recalculam com os últimos saldos e a última carga de posições (`computeWallet`, `pricePositions`), sem chamar a Binance.
- Funções puras em módulos sem config (testáveis): `lib/klines.js` (`klineRowToPoint`, `mergeLivePoint`) e `lib/priceConversion.js` (`getPriceInUSDT`, `priceSymbolsInUSDT`, reexportados por `binance/market.js`).

## Fluxo de dados

1. A página abre `EventSource('/live?chart=BTC&interval=1h')`.
2. O server responde `status`, depois `prices` (se já conhece a carteira) e resolve o par do gráfico (`resolveChartSymbol`) para assinar a kline.
3. A Binance manda o miniTicker (~1 s) e a kline (~2 s) → `marketStore` → *flush* de 1 s → SSE.
4. A página aplica os dados no `state` e emite os eventos; cada componente redesenha o que é seu.
5. Um `/balances` novo (Atualizar) muda os pares acompanhados, se a carteira mudou.

## Regras de negócio e fórmulas

Nada novo: o tempo real usa as mesmas funções da foto (`computeWallet`, `pricePositions`, `klineRowToPoint`, `getPriceInUSDT`). A variação de 24h do miniTicker é a mesma janela móvel do ticker 24h do REST.

## Cache e estado persistido

- `liveMode` (`localStorage`): `"0"` desligado; ausente ou `"1"` ligado.
- Server: `marketStore` em memória, sem TTL. Preço: vale o mais novo entre o stream e a foto REST. Vela: a do stream só entra na página REST se tiver menos de 30 s (`LIVE_FRESH_MS`) e não houver velas faltando entre as duas. Os últimos saldos e a última carga de posições ficam em memória (`clearWalletSnapshot` / `clearPositionsSnapshot` na troca da chave da Binance).

## Casos de borda e armadilhas

- **Sem chave da Binance:** não há carteira, então não há preços ao vivo, e o botão fica âmbar ("esperando a carteira"). A vela do gráfico continua ao vivo: a kline depende só do par, não da carteira.
- **Moeda sem par no gráfico** (`resolveChartSymbol` falha): a conexão segue só com os preços.
- **Par invertido (`USDT<moeda>`)** e **USDT/BRL**: `klineRowToPoint` aplica as mesmas regras do REST.
- **Computador suspenso / aba escondida por muito tempo:** ao voltar, a primeira vela do stream pode estar várias velas à frente → `"gap"` → recarga da página mais recente.
- **Projetor de médias:** fica com o ponto de partida da carga (não acompanha a vela ao vivo), para o redesenho de 5 s não mexer na tela. Ver [projetor-de-medias](grafico-de-preco/projetor-de-medias.md).
- **Buraco de velas e recarga:** `resyncLatest` recarrega no máximo a cada 30 s (`RESYNC_MIN_GAP_MS`), e o server não encaixa a vela ao vivo na página REST quando faltam velas entre as duas (`mergeLivePoint` de `lib/klines.js`).
- **nodemon reiniciando o server:** o `EventSource` reconecta sozinho (`retry: 3000`).
- **Moeda nova na carteira** passa a ter stream no *polling* seguinte (até 45 s).
- **P&L depois de um trade:** o *polling* faz a página buscar o `/positions` de novo, e os pares das moedas que mudaram sincronizam os trades nessa consulta.
- **Sem baseline de ordens** (server reiniciado e a página ainda não buscou `/orders`): o primeiro *polling* só guarda a assinatura e não avisa.
- **Liquidações ao vivo são uma amostra:** o `forceOrder` da Binance manda no máximo uma liquidação por segundo por contrato (a maior). Bybit e OKX não entram ao vivo; aparecem no próximo REST da Coinalyze (Atualizar ou troca de vela).
- **Sem contrato perpétuo** (ou com a fapi fora): a conexão segue sem os eventos de futuros.
- **Mudança detectada só por saldo e ordens abertas:** uma ordem a mercado executada entre dois *pollings* aparece pela mudança de saldo.
- O payload de `prices` tem ~9 KB (carteira + posições completas). Só circula no próprio computador.

## Checklist ao alterar

- Campo novo em `/balances` ou `/positions`: sai também no tempo real, porque é a mesma função.
- Novo consumidor de preço: escute `PRICES_UPDATED` e leia do `state` ou de `payload.wallet`. Não emita `BALANCES_UPDATED` a cada preço (o ChartsPanel redesenharia os gráficos a cada segundo).
- Novo stream da Binance: adicione-o em `wantedStreams()` (`services/live.js`) e trate a mensagem em `onMessage`. Respeite os limites de [integracoes-externas](../referencia/integracoes-externas.md#binance-websocket-streams-públicos).

## Como verificar

1. `npm run dev`, abra `/site/saldos` e veja a bolinha do **Ao vivo** ficar verde em poucos segundos.
2. Sem clicar em nada, os preços da tabela de Saldos, os cards e a faixa de ativos mudam a cada segundo ou dois.
3. Aba Gráfico de Preço, vela de 1h: a última vela se mexe; o preço dela é o mesmo da moeda aberta na watchlist.
4. Clique no **Ao vivo**: a bolinha fica cinza e nada mais se mexe. Recarregue a página: continua desligado. Ligue de novo.
5. Troque para outra aba do navegador por alguns segundos e volte: a bolinha passa por âmbar e volta a verde.
6. DevTools → Network → `live`: chegam eventos `prices` (1 por segundo) e `candle`.
7. Gráfico do BTC com os painéis de OI e funding ligados: em até 5 s, o título do funding mostra a "próxima ≈" atual e o OI da vela atual se atualiza a cada ~30 s (DevTools: eventos `futures`). Com a chave da Coinalyze e as liquidações ligadas, as barras da vela atual crescem quando chegam eventos `liquidations`.
8. Com a página aberta, crie ou cancele uma ordem pelo app da Binance: em até ~45 s, a aba Ordens Abertas, o saldo bloqueado na aba Saldos e a linha da ordem no gráfico mudam sozinhos (DevTools: evento `account`).

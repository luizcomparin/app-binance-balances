---
titulo: Gráfico de preço — visão geral do módulo
resumo: Aba principal do app, um gráfico estilo TradingView (Lightweight Charts) da moeda em USDT com camadas de análise, painéis de futuros, desenhos, watchlist e abas de ordens; mapa dos ~25 arquivos.
arquivos: [public/components/price-chart/PriceChartPanel.js, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/chart/createChart.js, public/components/price-chart/chart/chart.css, public/components/price-chart/chart/pricePick.js, public/components/price-chart/loadError.js, public/components/price-chart/holding.js, public/components/price-chart/binanceOnly.js]
rotas: [GET /price-chart/:asset, GET /orders/:asset, GET /executed-orders, GET /order-history/:asset, GET /trade-history/:asset, GET /liquidation-map/:asset, GET /futures-data/:asset, GET /liquidations/:asset, GET /fear-greed, GET /mining-cost]
eventos: [BALANCES_UPDATED, POSITIONS_UPDATED, TAB_CHANGED, COINALYZE_KEY_CHANGED, PRICES_UPDATED, CANDLE_UPDATED, ACCOUNT_CHANGED]
storage: [priceChartAsset, priceChartMode, priceChartScale, priceChartInvert, priceChartRange, priceChartInterval]
---

# Gráfico de preço

Esta é a aba padrão (`data-tab="price-chart"`, `/site/grafico-de-preco`). Ela mostra o preço em USDT da moeda escolhida, em linha ou velas, com zoom e arrasto, e o histórico antigo é carregado sob demanda. Por cima do preço vêm as camadas: seus preços médios, suas ordens, ordens abertas, indicadores, desenhos e estatísticas. Embaixo ficam os painéis de volume e de futuros e as abas de ordens.

Qualquer parte do app abre uma moeda aqui com `window.openPriceChart(asset)`.

## Layout (`PriceChartPanel.html`)

```
┌ cabeçalho ───────────────────────────────────────────────────────────────┐
│ [XRP / USDT ▾] (seletor)   #price-chart-info: saldo · preço · médio · vs. médio [Sinais ▾] │
│ Linha|Velas · Linear|Log · [◷ Diário ▾] · 7d 30d 90d 6m 1a 2a Tudo Personalizado │
│ · ⚙ camadas · [● ● 2 ▾] indicadores (menu #price-chart-mas, + Adicionar)   │
│                                                  [Ajustar zoom] [☰ lista]   │
├ #price-chart-canvas-wrap ─────────────────────────────┬ #price-chart-watchlist ┤
│ barra superior: ↑ ordens fora · resumo · legenda      │ moedas (arrastáveis)  │
│ #priceChartContainer (Lightweight Charts)             │                       │
│   painel 0: preço + linhas + marcadores + mapa + desenhos + régua            │
│   painéis 1..N: volume · CVD · RSI · MACD · liquidações · Fear & Greed · OI · long/short · funding │
├ caixas de texto: faixa estatística · DCA · mapa de liquidação · projetor de médias ┤
└ #price-chart-orders: Ordens abertas | Histórico de trades | Histórico de ordens ┘
```

## Arquivos → subdoc

| Arquivo | O que faz | Doc |
|---|---|---|
| `PriceChartPanel.js` | Orquestrador: estado `view`, controles, cargas, `render()` → `chart.update()` | este doc |
| `chart/createChart.js` | Cria o Lightweight Charts **uma vez**. `update(opts)`, `clear()`, `fit()`, `getVisibleWindow()`. Séries, indicadores, crosshair/tooltip, histórico sob demanda | este doc e os subdocs |
| `chartData.js` | Cache no cliente: `getKlines`, `loadMyOrders`, `loadOpenOrders`, `ordersOnChart`, `invalidateAssetCache` | [velas-e-timeframe](velas-e-timeframe.md), [sobreposicoes-e-legenda](sobreposicoes-e-legenda.md) |
| `timeframe.js`, `chart/axis.js` | Período × vela; tempo/fuso e formato de preço | [velas-e-timeframe](velas-e-timeframe.md) |
| `chart/overlays.js`, `chart/legend.js`, `chart/tooltip.js` | Linhas de preço, marcadores, legenda, tooltip | [sobreposicoes-e-legenda](sobreposicoes-e-legenda.md) |
| `indicatorControls.js`, `chart/movingAverage.js`, `chart/bollinger.js`, `chart/fixedIntervalMa.js`, `fixedIntervalData.js` | Indicadores (inclusive a média móvel com intervalo fixo) | [indicadores](indicadores.md) |
| `chart/drawings.js`, `chart/fibonacci.js`, `chart/drawingStyles.js`, `drawingSettings.js`, `drawingStyleLibrary.js`, `chart/undoHistory.js`, `chart/drawingToolbar.js`, `chart/measureTool.js` | Desenhos (com copiar/colar, desfazer/refazer, configurações e estilos salvos) e régua | [desenhos-e-regua](desenhos-e-regua.md) |
| `chart/pricePick.js` | Escolha, com um clique no gráfico, do preço da boleta ou da vela em que o replay começa | [negociacao](../negociacao.md), [replay](replay.md) |
| `replay.js`, `replayBar.js` | Replay: corte das velas e das séries na data, busca das páginas, menu, barra e atalhos | [replay](replay.md) |
| `alerts/alertsMenu.js`, `alerts/alertForm.js`, `chart/alertLines.js` | Janela "Alertas (x)" e as linhas dos alertas no gráfico (arrastáveis, Alt+A); quem vigia é o server | [alertas](alertas.md) |
| `chart/orderLines.js` | Linhas das ordens abertas manipuláveis no modo Negociável (selecionar, arrastar, clique duplo) | [negociacao](../negociacao.md) |
| `chart/openOrderStyle.js` | Aparência das linhas das ordens abertas: limites das configurações, estilo e etiqueta (formulário em `paneSettings.js`) | [sobreposicoes-e-legenda](sobreposicoes-e-legenda.md#configurações-das-linhas-de-ordem) |
| `buySimulator.js` | Simulador de compra e médios projetados | [simulador-e-projecoes](simulador-e-projecoes.md) |
| `volatility.js` | Faixa estatística | [faixa-estatistica](faixa-estatistica.md) |
| `maProjection.js` | Projetor de médias: caminho suposto do preço, médias projetadas, encontro e curva de encontro (o formulário da engrenagem fica em `paneSettings.js`) | [projetor-de-medias](projetor-de-medias.md) |
| `dca.js` | Comparação com compra mensal fixa | [comparacao-dca](comparacao-dca.md) |
| `chart/liquidationOverlay.js` | Mapa de liquidação desenhado | [mapa-de-liquidacao](mapa-de-liquidacao.md) |
| `chart/liquidationBubbles.js` | Liquidações reais sobre o gráfico (perfil por preço, bolhas, maiores eventos), posicionadas pelas velas de 1h | [liquidacoes-reais](liquidacoes-reais.md) |
| `chart/futuresPanes.js`, `chart/cvd.js`, `paneSettings.js` | Painéis de volume, CVD/Delta, RSI, MACD, liquidações, Fear & Greed, OI, L/S e funding (engrenagem de configurações no volume, no CVD, no RSI e no MACD; `paneSettings.js` também tem os formulários das engrenagens do mapa de liquidação e do projetor de médias) | [paineis-de-futuros](paineis-de-futuros.md), [liquidacoes-reais](liquidacoes-reais.md), [rsi](rsi.md), [macd](macd.md), [fear-and-greed](fear-and-greed.md), [mapa-de-liquidacao](mapa-de-liquidacao.md) |
| `chart/rsi.js` | Cálculo do RSI e limites das configurações | [rsi](rsi.md) |
| `chart/macd.js` | Cálculo do MACD, tons do histograma e limites das configurações | [macd](macd.md) |
| `chart/fearGreed.js` | Zonas (nome e cor) do Fear & Greed Index e encaixe do valor diário nas velas | [fear-and-greed](fear-and-greed.md) |
| `chart/miningCost.js` | Faixa do custo de mineração do BTC: cores, texto de ajuda e encaixe do valor diário nas velas | [custo-de-mineracao](custo-de-mineracao.md) |
| `signals/signals.js`, `signals/signalHistory.js`, `signals/signalsPanel.js`, `signals/signals.css` | Sinais de compra e venda no diário e no semanal: núcleo de cálculo puro (sinais e placar por famílias), histórico de cada sinal ("o que aconteceu depois"), e o campo "Sinais" do cabeçalho com a janela de detalhes | [sinais](../../sinais/README.md) |
| `chartTemplates.js`, `uniqueName.js` | Layouts (no código, templates): salvar, aplicar (recarrega a página), exportar e importar conjuntos de configurações do gráfico | [layouts](templates.md) |
| `watchlist.js`, `watchlistStore.js`, `watchlistSearch.js`, `assetPicker.js` | Lista lateral (moedas da carteira e adicionadas), busca do + e seletor do título | [watchlist-e-seletor](watchlist-e-seletor.md) |
| `chartQuote.js` | Cotação do gráfico: USDT em USDT/BRL, demais em USDT, ativo do Yahoo na moeda nativa (`quoteOf`, `pairLabel`, preço das ordens na cotação do gráfico) | [watchlist-e-seletor](watchlist-e-seletor.md) |
| `yahooAsset.js` | Ativos do Yahoo (`Y:<símbolo>`): id, velas disponíveis, vela mais próxima, registro de moeda/nome (`priceChartYahooMeta`), variação do topo (`yahooChange`) e se há volume (`hasVolume`) | [ativos-yahoo](ativos-yahoo.md), [velas-e-timeframe](velas-e-timeframe.md) |
| `yahooRefresh.js` | Ativo do Yahoo: quando recarregar a página mais recente de velas (pregão aberto a cada 60 s, vela final, conferência do pregão novo) e como encaixá-la (`yahooRefreshDue`, `mergeLatestPage`) | [tempo-real](../tempo-real.md#ativo-do-yahoo-finance-atualização-periódica) |
| `binanceOnly.js` | Ativo do Yahoo aberto: textos "só para moedas da Binance" e `lockChip`, que desliga um checkbox das Camadas com o motivo e o devolve ao normal na moeda seguinte | este doc, [Ativo do Yahoo Finance](#ativo-do-yahoo-finance) |
| `holding.js` | Saldo da moeda em USDT pelo preço atual (`holdingSummary`: livre, em ordens de venda e USDT reservado em compras) | este doc, [Cabeçalho de informações](#cabeçalho-de-informações-renderinfo) |
| `openOrdersTable.js`, `orderHistoryTable.js`, `tradeHistoryTable.js`, `periodFilter.js`, `loadError.js` | Abas abaixo do gráfico | [abas-de-ordens](abas-de-ordens.md) |
| `PriceChartPanel.css`, `chart/chart.css` | Estilos do painel e do que é desenhado por cima do canvas (tooltip, títulos dos painéis, barra de desenho…) | — |

## Estado `view`

Fica em `PriceChartPanel.js`, no nível do módulo.

| Campo | Significado |
|---|---|
| `asset` | Moeda aberta (`null` até escolher) |
| `range`, `interval`, `mode`, `logScale`, `invertScale` | Período, tamanho da vela, `"line"`/`"candle"`, eixo de preço logarítmico, eixo invertido (persistidos) |
| `requestId` | Incrementado a cada `loadChart`, para descartar respostas antigas |
| `points` | Velas carregadas (`[{ time, open, high, low, close, volume }]`) |
| `loadingOlder`, `reachedStart` | Estado do histórico sob demanda |
| `openOrders` | `{ buys, sells, all, error? }` da moeda (`null` = carregando) |
| `showAvg` (médio dinâmico de compra e venda), `showOpenOrders`, `showMyOrders`, `showProjected` (compras e vendas abertas), `showStats`, `statsDays`, `showDca`, `showLiq`, `showFut` (`{ oi, ls, funding }`), `showLiqReal`, `showFng` | Camadas ligadas (persistidas) |
| `vol`, `dca`, `liq` | Dados das camadas: `undefined` = carregando, `null` = não carregado ou erro |
| `fut`, `liqReal` | `{ key, data }` ou `{ key, loading: true }`, com chave `asset\|período` / `asset\|vela` |
| `fng` | `{ data, at }` ou `{ loading: true, data }` do Fear & Greed Index: um só para todas as moedas e velas |
| `showMining`, `mining` | Camada do custo de mineração (só BTC): ligada? e `{ data, at }` ou `{ loading: true, data }`, um só para todas as velas |
| `showMaProj`, `maProj` | Projetor de médias: ligado? (persistido) e o cache da última projeção `{ key, points, result, chart }` |
| `replay` | `null` ou o estado do [replay](replay.md). Com ele ligado, `points` é só o trecho já revelado |

## Ciclo de vida

1. **`initPriceChartPanel()`**, chamada no boot:
   - liga todos os controles;
   - cria `chart = createPriceChart(...)`, só se `window.LightweightCharts` existir;
   - inicia o seletor, a watchlist, os indicadores e as abas de ordens;
   - escuta:
     - `POSITIONS_UPDATED`: chegou o preço médio, então redesenha;
     - `BALANCES_UPDATED`: atualiza a watchlist e, se a aba estiver aberta sem moeda, escolhe a inicial;
     - `TAB_CHANGED`: ao entrar na aba, abre a moeda inicial ou redesenha;
     - `COINALYZE_KEY_CHANGED`.
2. **Moeda inicial** (`openInitialAsset`): a última vista (`priceChartAsset`), senão BTC se estiver em carteira, senão a moeda de maior valor (espera os saldos).
3. **`openPriceChart(asset)`**:
   - salva a moeda e chama `showTab`;
   - zera `points`, `openOrders`, `vol`, `dca` e `liq`;
   - recarrega as camadas ligadas;
   - `chart.clear()`;
   - atualiza o título, a watchlist e as abas de ordens;
   - `loadChart()`;
   - em paralelo, `loadSignals(asset)` (ver [sinais](../../sinais/README.md)), `loadMyOrders()` e `reloadOpenOrders(asset)`.
4. **`refreshPriceChart()`**, chamada pelo "Atualizar" do topo (`Topbar.js`):
   - descarta o cache do cliente da moeda aberta (`invalidateAssetCache`);
   - busca de novo as ordens abertas, as executadas e a aba de histórico visível;
   - `loadSignals(asset)`: recalcula os sinais;
   - `refreshLayers(asset)`: recarrega as camadas ligadas (vol, DCA, mapa, futuros, liquidações, Fear & Greed, custo de mineração) e zera as desligadas;
   - com a aba na tela, chama `loadChart({ keepWindow: true })`.
5. **`loadChart({ keepWindow })`**: carrega as velas que cobrem a janela (ver [velas-e-timeframe](velas-e-timeframe.md)) e depois chama `render({ window })` e `renderInfo()`.
6. **`render(extra)`**: monta **todas** as opções e chama `chart.update(opts)`. É chamado sempre que algo muda (dados, camada, posição, ordens). O `createChart` decide o que redesenhar: só recria a série ao trocar Linha/Velas, e só refaz os dados quando `points` muda.

`chart.update(opts)` recebe: `asset, points, interval, mode, logScale, avg, avgSell, orders, openOrders, projectedAvg, projectedSellAvg, statBand, fixedAvg, dcaAvg, indicators, volume, volumeAverages, cvd, rsi, macd, summary, liquidation, futures, futuresPanes, liquidations, fearGreed, miningCost` e, opcionalmente, `window` / `prepended`.

## Cabeçalho de informações (`renderInfo`)

A linha do topo (`.pc-top`: par, números e Sinais) fica **fixa na margem superior da tela** ao rolar a página (`position: sticky`), até o fim do painel. Para isso ela é filha direta de `.panel`. A barra de controles (`.price-chart-toolbar`: Tipo, Escala, Intervalo, Período, Camadas, Indicadores, Replay, Alertas, Layouts, Ajustar zoom e lista de moedas) também é filha direta de `.panel` e fica **fixa logo abaixo do topo**. A altura do topo varia (os números quebram de linha), então um `ResizeObserver` em `initPriceChartPanel` a grava em `--pc-top-height`, usada no `top` da barra. A altura da barra vai do mesmo jeito em `--pc-toolbar-height`, usada pela dica da mira.

Ordem de sobreposição: a boleta (50) fica acima do topo (49), que fica acima da barra de controles (47) e do gráfico (10). Com um menu aberto (lista de moedas e Sinais no topo; Intervalo, Personalizado, Camadas, Indicadores e Layouts na barra), o topo ou a barra sobe para 51 e o menu passa por cima da boleta. O `z-index` de `.price-chart-canvas` é necessário: sem ele, as divisórias dos painéis da biblioteca (50) passariam por cima do topo.

Mostra o **saldo** da moeda, o preço atual, o **preço médio dinâmico de compra/venda** (um bloco só, "compra / venda", com as duas explicações no mesmo tooltip; sem vendas na posição atual, só o de compra) e "Vs. preço médio" (dois valores: a % acima ou abaixo do médio e a % que o preço precisa andar para voltar ao médio). Os textos de ajuda estão em `INFO_HELP`. Sem preço médio de compra, o bloco mostra um aviso no lugar do valor de compra: "calculando...", "sem compras na posição atual" ou "não foi possível calcular" (`missingAvgStatus()` em `holding.js`); no USDT/BRL o bloco não aparece.

O **Saldo** (primeiro bloco, logo depois do par) é a quantidade da carteira (`state.currentAssets`) × o preço atual do gráfico, em USDT (no USDT/BRL, o próprio USDT vale 1). O tooltip (no rótulo e no valor) separa o valor **livre**, o **em ordens de venda** (o `locked` da carteira) e o USDT **reservado em ordens de compra** abertas da moeda (`view.openOrders.buys`, soma de `totalUSDT`), que não entra no saldo. Com preço médio, o tooltip mostra também o valor **no preço médio dinâmico** (quantidade × `avgBuyPriceUSDT`, o mesmo `costBasisUSDT` de `/positions`) e o **P&L não realizado** em USDT e % pelo preço do gráfico, com o aviso de cobertura abaixo de 95%. Do **ciclo atual** (desde a compra que reabriu a posição zerada, `realizedPnlCycleUSDT` de `/positions`) vêm o **realizado no ciclo**, o **dinheiro a recuperar no ciclo** (custo − realizado do ciclo, ou seja, investido − recebido: não depende do preço nem da quantidade, cai a cada venda acima do médio; ≤ 0 vira "nada", com o quanto as vendas já devolveram a mais), o **resultado do ciclo** (realizado + não realizado) e o **preço de empate do ciclo**: (custo − realizado no ciclo) ÷ quantidade, o preço em que o ciclo zera já contando as vendas; ≤ 0 quando o realizado cobre o custo. As vendas já estão nesse custo: tiram quantidade pelo médio vigente, sem mudar o médio; o lucro delas é o realizado, que não aparece aqui. Quem calcula é `holdingSummary()` em `holding.js` (testada em `test/public/holding.test.js`). Some sem saldo e sem compras abertas. É redesenhado quando chegam os saldos (`BALANCES_UPDATED`) e as ordens abertas.

Num **ativo do Yahoo** (`yahooInfoHtml`), o topo mostra só o preço atual (na moeda do ativo), a variação ("no dia" nas velas intraday e no diário, "na semana"/"no mês" no semanal/mensal, por `yahooChange` em `yahooAsset.js`) e a fonte "Yahoo Finance" (nome, tipo e aviso de atraso na dica). Saldo, preço médio e P&L são da conta da Binance e não aparecem.

## Ativo do Yahoo Finance

Visão geral da funcionalidade: [ativos-yahoo](ativos-yahoo.md). Com um id `Y:<símbolo>` aberto ([spec](../../specs/acoes-yahoo-finance.md)), nenhum pedido de conta, futuros, liquidações ou negociação sai com esse id: cada carga volta logo (`isYahooAsset`/`onYahoo()` em `loadDca`, `loadLiquidation`, `loadFutures`, `loadLiquidations`, `loadLiqHourly`, `reloadMyOrders`, `reloadOpenOrders`, `loadReplayPosition`, `onAccountChanged`, `refreshLayers`), e as rotas do server ainda recusam o id (400) como rede de segurança. `updateAssetAvailability()`, chamada em `openPriceChart`, passa por todos os checkboxes que dependem da moeda; os que não se aplicam ficam desligados com o texto "…: só para moedas da Binance" e o motivo na dica (`lockChip`, `binanceOnly.js`), e voltam ao normal na próxima moeda da Binance. A contagem regressiva da vela não aparece (a vela segue o pregão, não o relógio UTC). O que fica de fora em cada camada está no subdoc dela; a boleta, os alertas e os sinais, nos docs deles. Sem stream da Binance, a última vela se atualiza a cada 60 s com o pregão aberto e o "Ao vivo" ligado (`refreshYahooLatest`, [tempo-real](../tempo-real.md#ativo-do-yahoo-finance-atualização-periódica)).

## Como adicionar uma camada

1. Em `PriceChartPanel.html`, adicione um `<label class="price-chart-sim-toggle pc-chip" id="price-chart-x-label"><input type="checkbox" id="price-chart-x">…` dentro de `#price-chart-layers`, no grupo certo: abaixo do título "No gráfico" (desenha sobre o gráfico principal) ou "Painéis abaixo do gráfico" (cria painel separado). A lista desliza para a esquerda quando não cabe na largura da janela e ganha rolagem própria quando não cabe na altura (`keepPopInWindow` em `popPlacement.js`, também usado pelo menu de layouts). Se a camada tiver texto, crie também uma caixa `<div class="price-chart-stats" id="price-chart-x-box" data-title="…" hidden>`.
2. Em `PriceChartPanel.js`, adicione a constante `X_STORAGE_KEY`, `view.showX = readStored(...) === "1"` e `view.x`. Ligue o checkbox em `initPriceChartPanel()`. Em `openPriceChart()` e em `refreshLayers()` (Atualizar do topo), zere e recarregue. Crie `loadX(asset)` com proteção de corrida (`if (view.asset !== asset) return`) e `renderX()` para a caixa.
3. Em `render()`, passe o dado novo para `chart.update`. Em `replayOptions()`, decida se a camada some no [replay](replay.md) ou é cortada na data (senão ela mostra o futuro).
4. Em `chart/createChart.js` `update()`, desenhe usando uma linha de preço (`overlays.drawPriceLines`), um primitive anexado à série (padrão de `LiquidationOverlay`/`BandFill`) ou um painel (`futuresPanes`). Lembre de limpar em `clear()`.
5. Se a camada usar dado novo do server, siga o [checklist de rota](../../arquitetura/convencoes.md#nova-rota).
6. Docs: um subdoc novo aqui, a linha na tabela acima, a chave em [armazenamento-local](../../referencia/armazenamento-local.md) e a linha no `AGENTS.md`.

## Casos de borda e armadilhas

- `PriceChartPanel.js` tem cerca de 1200 linhas e concentra muita coisa (ver [debitos-tecnicos](../../debitos-tecnicos.md)). Prefira pôr lógica nova em módulos próprios.
- Sempre proteja os `await` contra troca de moeda, período ou vela no meio (`requestId` / `view.asset`).
- Fora da aba (`!isOpen()`), as mudanças não redesenham: o redesenho acontece ao voltar (`TAB_CHANGED`).
- Sem internet (sem CDN), `chart` fica `null` e os `chart?.` evitam quebrar.

## Como verificar

1. Abra `/site/grafico-de-preco`.
2. Troque a moeda (pelo seletor e pela watchlist), alterne Linha/Velas, troque a vela e o período, arraste para o passado (o histórico antigo carrega) e ligue cada camada em ⚙.
3. Recarregue a página: as escolhas persistem.
4. Numa moeda com saldo, o bloco **Saldo** aparece à direita do par; passe o mouse para ver livre, em ordens de venda e em ordens de compra. A soma de livre + vendas é o saldo. Numa moeda com vendas no ciclo, confira: resultado do ciclo = realizado + não realizado, e no preço de empate o resultado daria zero.
5. Role a página até as ordens: o topo e, logo abaixo, a barra Tipo/Escala/Intervalo/Período/Camadas/Indicadores seguem fixos, sem o gráfico aparecer entre os dois. Com a página rolada, Intervalo, Personalizado, Camadas, Indicadores e Layouts abrem por cima do gráfico.
6. Ativo do Yahoo: com todas as camadas ligadas, `openPriceChart("Y:MSTR")` no console. No DevTools → Rede, nada com `Y%3A` fora de `/price-chart`; as camadas de conta e de cripto dizem "só para moedas da Binance"; volte ao BTC e tudo volta.

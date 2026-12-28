---
titulo: Chaves de localStorage
resumo: Todas as preferências da página salvas no navegador, com formato, padrão e módulo dono.
arquivos: []
rotas: []
eventos: []
storage: [liveMode, alertLineStyle, orderBook, balances-simple-view, ordersOpenPairs, walletBarSort, pnlChartSort, costChartSort, priceChartAsset, priceChartMode, priceChartScale, priceChartInvert, priceChartRange, priceChartInterval, priceChartIntervalFavorites, priceChartPosition, priceChartDynamicAvg, priceChartOpenOrders, priceChartOrderLines, priceChartMyOrders, priceChartLegendHidden, priceChartProjectedAvg, priceChartSimulator, priceChartStats, priceChartStatsDays, priceChartDca, priceChartLiquidation, priceChartLiqMapSettings, priceChartMaProjection, priceChartMaProjectionSettings, priceChartFuturesOi, priceChartFuturesLs, priceChartFuturesFunding, priceChartFutures, priceChartRealLiquidations, priceChartLiqBubbles, priceChartLiqBubblesStyle, priceChartLiqBubblesSource, priceChartLiqBubblesMin, priceChartLiqBubblesTop, priceChartLiqBubblesRadius, priceChartLiqPane, priceChartOrdersTab, priceChartIndicators, priceChartMovingAverages, priceChartIndicatorsVisible, priceChartVolumeAverages, priceChartVolumePane, priceChartCvdPane, priceChartCvd, priceChartRsiPane, priceChartRsi, priceChartMacdPane, priceChartMacd, priceChartWatchlistAssets, priceChartWatchlistOrder, priceChartWatchlistOpen, priceChartWatchlistColors, priceChartWatchlistTab, priceChartPaneHeights, priceChartDrawingStyles, price-chart-drawings, price-chart-drawings-visible, price-chart-draw-toolbar, priceChartTemplates, priceChartYahooMeta]
---

# `localStorage`

Só guarda preferências de interface; nenhum dado da conta vai para o navegador. Toda leitura e escrita é feita com `try/catch` (modo privado ou armazenamento bloqueado), e sem armazenamento a página funciona com os valores padrão.

O padrão de nomes é **inconsistente**: há chaves em `camelCase` (`priceChartX`) e em `kebab-case` (`balances-simple-view`, `price-chart-drawings`). Chave nova do gráfico de preço: use `priceChartX`.

| Chave | Formato | Padrão | Dono | Para quê |
|---|---|---|---|---|
| `liveMode` | `"1"`/`"0"` | ligado | `core/live.js` | Interruptor "Ao vivo" do topo (tempo real) |
| `alertLineStyle` | JSON `{ width: 1-4, style: "solid"\|"dashed"\|"largeDashed"\|"dotted" }` | 1 px, tracejada | `alerts/alertsMenu.js` | Espessura e traço das linhas dos alertas de preço no gráfico. Global: fora dos layouts. Ver [alertas](../funcionalidades/grafico-de-preco/alertas.md) |
| `orderBook` | JSON `{ open, mode: "both"\|"bids"\|"asks", steps: { PAR: passo } }` | fechado, dois lados, passo do par | `order-ticket/OrderBook.js` | Livro de ordens da boleta: aberto, visão e agrupamento de cada par |
| `accountView` | `main`·`trade` | `main` | `core/viewAccount.js` | Conta exibida pelo dashboard (seletor Acumulação \| Trade do topo). Valor desconhecido é descartado. Ver [contas](../funcionalidades/contas.md) |
| `balances-simple-view` | `"1"`/`"0"` | desligada | `balances/BalancesPanel.js` | "Visão simplificada" da tabela de saldos |
| `ordersOpenPairs` | JSON `string[]` | `[]` | `orders/OrdersPanel.js` | Pares expandidos em Ordens Abertas |
| `walletBarSort` | `usdt·pctDesc·pctAsc` | `usdt` | `charts/ChartsPanel.js` | Ordem do gráfico "Valores (USDT)" (valor em USDT ou % de valorização) |
| `pnlChartSort` | `usdt·pctDesc·pctAsc` | `usdt` | `charts/pnlCharts.js` | Ordem do gráfico "P&L por moeda" (valor em USDT ou % de valorização) |
| `costChartSort` | `usdt·pctDesc·pctAsc` | `usdt` | `charts/pnlCharts.js` | Ordem do gráfico "Custo vs. valor atual" (custo em USDT ou % de valorização) |
| `priceChartAsset` | `"BTC"` ou `"Y:MSTR"` (ativo do Yahoo) | BTC se em carteira, senão a maior | `PriceChartPanel.js` | Última moeda vista |
| `priceChartMode` | `"line"`/`"candle"` | `line` | `PriceChartPanel.js` | Linha ou velas |
| `priceChartScale` | `"linear"`/`"log"` | `linear` | `PriceChartPanel.js` | Escala do eixo de preço (linear ou logarítmica) |
| `priceChartInvert` | `"1"`/`"0"` | `"0"` (normal) | `PriceChartPanel.js` | Eixo de preço invertido (quedas para cima; também CVD, RSI e MACD) |
| `priceChartRange` | `7d·30d·90d·6m·1y·2y·all·<n>[dmy]` | `1y` | `PriceChartPanel.js` | Período |
| `priceChartInterval` | `1s·1m·3m·5m·15m·30m·1h·2h·4h·6h·8h·12h·1d·3d·1w·2w·3w·1M·2M·3M·6M·12M` | `1d` | `PriceChartPanel.js` | Tamanho da vela |
| `priceChartIntervalFavorites` | JSON `["15m", "4h", …]` | ausente (nenhum) | `PriceChartPanel.js` | Velas favoritas, no topo do menu Intervalo. Sem favoritos, a chave é apagada |
| `priceChartPosition` | JSON `{ asset, interval, range, bars, right, endMs, price: { top, bottom, last } \| null }` | janela do período, escala automática | `PriceChartPanel.js` (`chartPosition.js`) | Posição do gráfico na tela (volta no F5; nos layouts, vai no campo `position`) |
| `priceChartDynamicAvg` | `"1"`/`"0"` | on | `PriceChartPanel.js` | Camada "Preço médio dinâmico" (linhas do médio de compra e de venda) |
| `priceChartOpenOrders` | `"1"`/`"0"` | on | `PriceChartPanel.js` | Camada "Ordens abertas" (linhas das compras e vendas abertas) |
| `priceChartOrderLines` | JSON `{ buyColor, buyOpacity, buyWidth, buyStyle, buyLabelCustom, buyLabelColor, buyLabelTextColor, sell… (os mesmos), showLabel, sideText, showQty, showTotal }` | `ORDER_LINE_DEFAULT` (`chart/openOrderStyle.js`) | `paneSettings.js` | Aparência das linhas das ordens abertas (engrenagem da camada) |
| `priceChartMyOrders` | `"1"`/`"0"` | on | `PriceChartPanel.js` | Camada "Ordens realizadas" (bolinhas das compras e vendas realizadas) |
| `priceChartLegendHidden` | JSON `string[]` (`avg·avgSell·breakeven·myBuys·mySells·openBuys·openSells`) | sem chave (tudo visível) | `chart/legend.js` | Itens escondidos com um clique na legenda do gráfico |
| `priceChartProjectedAvg` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Camada "preço médio após ordens abertas" (liga as linhas de compras e de vendas abertas) |
| `priceChartSimulator` | `"1"`/`"0"` | off | `buySimulator.js` | Camada "Simular compra até o preço médio" |
| `priceChartStats` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Camada faixa estatística |
| `priceChartStatsDays` | número 1–365 | `30` | `PriceChartPanel.js` | Horizonte da faixa estatística |
| `priceChartDca` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Camada compra mensal fixa |
| `priceChartLiquidation` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Camada mapa de liquidação |
| `priceChartLiqMapSettings` | JSON `{ sides, history, minIntensity, opacity, lowColor, highColor, profile, labels }` | `LIQ_MAP_DEFAULT` | `paneSettings.js` | Opções da engrenagem do mapa de liquidação |
| `priceChartMaProjection` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Camada projetor de médias |
| `priceChartMaProjectionSettings` | JSON `{ focus ("EMA\|200"), mode ("deadline"\|"flat"), horizon, lookback, curve }` | `MAP_DEFAULT` | `paneSettings.js` | Opções da engrenagem do projetor de médias |
| `priceChartFuturesOi` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel "Open interest (futuros)" |
| `priceChartFuturesLs` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel "Long/short ratio (futuros)" |
| `priceChartFuturesFunding` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel "Taxa de funding (futuros)" |
| `priceChartFutures` | (legado) | — | `PriceChartPanel.js` | Antigo checkbox "Dados de futuros"; só lido como padrão dos 3 acima enquanto não têm valor salvo |
| `priceChartRealLiquidations` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel de liquidações reais |
| `priceChartFearGreed` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel "Fear & Greed Index" |
| `priceChartMiningCost` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Camada "Custo de mineração (BTC)" |
| `priceChartLiqBubbles` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Liquidações reais sobre o gráfico (perfil, bolhas ou maiores eventos) |
| `priceChartLiqBubblesStyle` | `"profile"`/`"bubbles"`/`"top"` | `profile` | `PriceChartPanel.js` | Estilo das liquidações reais no gráfico: perfil por preço, bolhas ou maiores eventos |
| `priceChartLiqBubblesSource` | `"all"`/`"binance"` | `all` | `PriceChartPanel.js` | Corretoras das liquidações reais no gráfico: Binance + Bybit + OKX ou só Binance |
| `priceChartLiqBubblesTop` | `"3"`/`"5"`/`"10"` | `5` | `PriceChartPanel.js` | Quantos maiores eventos aparecem (estilo Maiores eventos) |
| `priceChartLiqBubblesRadius` | `"10"`/`"14"`/`"18"`/`"24"`/`"32"`/`"40"` | `18` | `PriceChartPanel.js` | Raio máximo (px) das bolhas das liquidações reais (estilo Bolhas) |
| `priceChartLiqPane` | JSON `{ longColor, shortColor, opacity, sides, source, min, pct, below }` | `LIQ_PANE_DEFAULT` (`chart/liquidationBubbles.js`) | `paneSettings.js` | Configurações do painel de Liquidações (engrenagem): cores (também das liquidações sobre o gráfico), lados, corretoras e limite para destacar |
| `priceChartLiqBubblesMin` | número (US$) ou `"N%"` | `0` | `PriceChartPanel.js` | Limite mínimo das bolhas e dos maiores eventos ("acima de"), o mesmo para todas as moedas; 0 = todas. `"20%"` = só as 20% maiores do histórico carregado. O formato `{ MOEDA: US$ }` de uma versão anterior é lido como o limite da última moeda vista |
| `priceChartOrdersTab` | `open·history·trades` | `open` | `PriceChartPanel.js` | Aba abaixo do gráfico |
| `priceChartIndicators` | JSON `[{ id, kind: "ma"\|"bb", period, type?, mult?, interval?, smooth?, color, opacity, visible }]` (`interval`/`smooth`: intervalo fixo das médias `ma`) | `[]` | `indicatorControls.js` | Indicadores do preço, na ordem das pílulas (reordenável arrastando). Itens antigos `vma` e `cvd` são copiados para as chaves abaixo e somem no próximo save |
| `priceChartVolumeAverages` | JSON `[{ id, kind: "vma", period, type, color, opacity, visible }]` | `[]` | `indicatorControls.js` | Médias móveis do volume (engrenagem do painel de Volume) |
| `priceChartVolumePane` | `"1"`/`"0"` | on | `PriceChartPanel.js` | Painel "Volume" |
| `priceChartCvdPane` | `"1"`/`"0"` | off (ou o CVD antigo de `priceChartIndicators`) | `PriceChartPanel.js` | Painel "CVD / Delta de volume" |
| `priceChartCvd` | JSON `{ type: "CVD"\|"DELTA", color, opacity }` | CVD, `#4dd4ff`, 100% | `paneSettings.js` | Configurações do painel de CVD (engrenagem) |
| `priceChartRsiPane` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel "RSI" |
| `priceChartRsi` | JSON `{ period, overbought, oversold, color, opacity, maOn, maType, maPeriod, maColor, overboughtColor, oversoldColor, lineStyle, lineWidth, levelOpacity, showMid }` | `RSI_DEFAULT` (`chart/rsi.js`) | `paneSettings.js` | Configurações do painel do RSI (engrenagem) |
| `priceChartMacdPane` | `"1"`/`"0"` | off | `PriceChartPanel.js` | Painel "MACD" |
| `priceChartMacd` | JSON `{ fast, slow, signal, oscType, signalType, macdColor, signalColor, showHist, histUpColor, histDownColor, histOpacity }` | `MACD_DEFAULT` (`chart/macd.js`) | `paneSettings.js` | Configurações do painel do MACD (engrenagem) |
| `priceChartIndicatorsVisible` | `"1"`/`"0"` | on | `indicatorControls.js` | Olho geral dos indicadores (`"0"` = todos ocultos, sem alterar o `visible` de cada um) |
| `priceChartMovingAverages` | (legado) | — | `indicatorControls.js` | Lida se `priceChartIndicators` não existir e apagada no 1º save |
| `priceChartWatchlistAssets` | JSON `{ added: string[], hidden: string[], yahoo: string[] }` (`yahoo`: ids `Y:<símbolo>`, até 50; salvo antigo sem o campo vale `[]`) | só as moedas da carteira (o layout Padrão grava 7 moedas) | `watchlistStore.js` | Moedas adicionadas à lista lateral e excluídas dela, e os ativos da aba Yahoo; entra nos layouts |
| `priceChartWatchlistOrder` | JSON `string[]` | `[]` | `watchlist.js` | Ordem das moedas na lista lateral e no seletor |
| `priceChartWatchlistOpen` | `"1"`/`"0"` | fechada | `watchlist.js` | Lista lateral aberta |
| `priceChartWatchlistColors` | JSON `{ moeda: "#rrggbb" }` (também ids `Y:…`) | `{}` | `watchlist.js` | Cor de indicação por moeda |
| `priceChartWatchlistTab` | `"binance"` \| `"yahoo"` | `"binance"` | `watchlist.js` (escrita também por `chartTemplates.js` ao aplicar um layout fixado num ativo) | Aba aberta na lista lateral (Binance Spot ou Yahoo); fora dos layouts |
| `priceChartPaneHeights` | JSON `{ volume, cvd, rsi, macd, oi, ls, funding, liq: px }` | 96 px cada (RSI: 150 px, MACD: 130 px, `PANE_DEFAULT_HEIGHTS`) | `chart/futuresPanes.js` | Altura dos painéis abaixo do preço |
| `price-chart-drawings` | JSON `{ moeda: [{ id, type, points: [{ms, price}], dp?, log?, style? }] }` | `{}` | `chart/drawings.js` | Desenhos por moeda (`style` = configurações do desenho, em todas as ferramentas; na linha horizontal inclui o texto) |
| `priceChartDrawingStyles` | JSON `{ measure: { defaultId, list }, hline: { defaultId, list }, channel: { defaultId, list }, trend: { defaultId, list }, ray: { defaultId, list }, fib: { defaultId, list }, rect: { defaultId, list: [{ id, name, style }] } }` | só o Padrão | `drawingStyleLibrary.js` | Estilos de desenho salvos e o ★ dos próximos. Globais: fora dos layouts. Ver [desenhos](../funcionalidades/grafico-de-preco/desenhos-e-regua.md) |
| `price-chart-drawings-visible` | `"1"`/`"0"` | on | `chart/drawings.js` | Olho da barra de desenhos (`"0"` = todos os desenhos ocultos) |
| `priceChartTemplates` | JSON `{ active, baseline, baselinePending, list: [{ id, name, asset, accounts, position, prefs, savedAt }] }` | sem layouts | `chartTemplates.js` | Layouts do gráfico: perfis com as demais chaves `priceChart*`/`price-chart-*` (exceto moeda, aba de ordens, ordem/cores/aba da watchlist, posição da barra de desenho, estilos de desenho e registro dos ativos do Yahoo). Ver [layouts](../funcionalidades/grafico-de-preco/templates.md) |
| `priceChartYahooMeta` | JSON `{ "Y:PETR4.SA": { currency: "BRL", name, type } }` (até 200 ativos, os mais antigos saem) | vazio (moeda USD) | `yahooAsset.js` | Moeda, nome e tipo dos ativos do Yahoo, guardados da resposta das velas, da busca e das cotações da aba Yahoo: o título e a lista mostram "PETR4.SA / BRL" antes de a resposta chegar. Cache, não preferência: fora dos layouts. Ver [velas](../funcionalidades/grafico-de-preco/velas-e-timeframe.md) |
| `price-chart-draw-toolbar` | JSON `{ left, top }` | canto padrão | `chart/drawingToolbar.js` | Posição da barra de desenho |

Ao criar uma chave, adicione uma linha aqui e no `storage:` do cabeçalho do doc da funcionalidade.

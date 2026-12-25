---
titulo: Sobreposições, legenda e tooltip do gráfico de preço
resumo: Linhas de preço (médios, projetados, faixa, DCA, ordens abertas), marcadores das suas ordens executadas por tamanho de valor, resumo de ordens fora da tela, legenda com liga/desliga e tooltip.
arquivos: [public/components/price-chart/chart/overlays.js, public/components/price-chart/chart/openOrderStyle.js, public/components/price-chart/paneSettings.js, public/components/price-chart/chart/legend.js, public/components/price-chart/chart/tooltip.js, public/components/price-chart/chartData.js, public/components/price-chart/openOrdersOnChart.js, public/components/price-chart/chart/createChart.js, public/components/price-chart/holding.js, public/components/price-chart/binanceOnly.js]
rotas: [GET /executed-orders, GET /orders/:asset, GET /positions]
eventos: [POSITIONS_UPDATED]
storage: [priceChartDynamicAvg, priceChartOpenOrders, priceChartOrderLines, priceChartMyOrders, priceChartLegendHidden]
---

# Sobreposições, legenda e tooltip

## O que aparece sobre o preço

| Elemento | Origem | Estilo (`COLORS` em `overlays.js`) |
|---|---|---|
| Preço médio dinâmico de **compra** | `state.positions[asset].avgBuyPriceUSDT` | laranja, tracejado |
| Preço médio dinâmico de **venda** | `avgSellPriceUSDT` | azul, tracejado |
| Preço de empate do **ciclo** | `breakevenLine` → `breakevenPrice(avgBuyPriceUSDT, qty, realizedPnlCycleUSDT)` (`holding.js`) | turquesa, tracejado |
| Médio após compras/vendas abertas | camada ([simulador-e-projecoes](simulador-e-projecoes.md)) | roxo / branco, tracejado largo |
| Preço médio fixo e médio mensal fixo | camada DCA ([comparacao-dca](comparacao-dca.md)) | rosa / amarelo |
| Faixa ±1σ | camada estatística ([faixa-estatistica](faixa-estatistica.md)) | cinza pontilhado |
| Ordens abertas | `/orders/:asset` → `chartData.loadOpenOrders` | verde/vermelho pontilhado por padrão; [configurável](#configurações-das-linhas-de-ordem). Etiqueta `C 0,5 · 49,30 USDT`. No modo Negociável, vendo a Trade, dá para [alterar a ordem pela linha](../negociacao.md#alterar-a-ordem-pela-linha-do-gráfico-order-edit-componentsorder-edit); selecionada, fica contínua e mais forte |
| Prévia da ordem da boleta | campos da boleta ([negociacao](../negociacao.md)) → `setOrderPreview` | tracejado largo (`drawOrderPreview`): compra e TP verdes, venda e SL vermelhos, disparo amarelo. Etiquetas `Prévia: C 0,5 · 49,30 USDT`, `Prévia: TP +8,5% · +0,10 USDT`… |
| Compras/Vendas realizadas (suas ordens executadas) | `/executed-orders` → `chartData.loadMyOrders` + `ordersOnChart` | bolinhas verdes/vermelhas **no preço exato**. O tamanho é proporcional ao valor da ordem |
| Resumo fora da tela | `offscreenSummary` → `{ top, bottom }` (texto de cada borda da tela) | "↑ 3 vendas acima" / "↓ 1 compra abaixo". Com o eixo invertido, os lados trocam: "↑ 1 compra abaixo" em cima e "↓ 3 vendas acima" embaixo (seta = direção na tela, palavra = preço) |

- O **preço de empate do ciclo** é (custo no médio dinâmico − realizado no ciclo) ÷ quantidade: o preço em que o resultado do ciclo atual zera, já contando as vendas do ciclo (o mesmo do tooltip do Saldo, ver [README](README.md#cabeçalho-de-informações-renderinfo)). `breakevenLine` (em `PriceChartPanel.js`) só desenha quando ele é positivo e diferente do médio de compra (sem vendas no ciclo, as duas coincidem).
- As linhas do preço médio dinâmico (compra e venda) e a do preço de empate do ciclo são ligadas/desligadas juntas pelo checkbox "Preço médio dinâmico" (`#price-chart-avg`, `view.showAvg`) em ⚙ Camadas. Começa ligado. Enquanto as posições carregam, mostra spinner e "Calculando preço médio..." (`updateAvgAvailability`). Desligado, `render()` passa `avg`/`avgSell`/`breakeven` nulos ao gráfico (linhas, legenda e etiquetas somem). O liga/desliga individual de cada linha fica na legenda. O painel de informações não muda.
- Os checkboxes "Ordens abertas" (`#price-chart-open-orders`, `view.showOpenOrders`) e "Ordens realizadas" (`#price-chart-my-orders`, `view.showMyOrders`) em ⚙ Camadas ligam/desligam juntas as compras e vendas de cada conjunto. Começam ligados. Enquanto as ordens carregam, mostram spinner e "Carregando ordens abertas/realizadas..." (`updateOrdersAvailability`; as executadas via `reloadMyOrders`). Desligados, `render()` passa `openOrders: null` / `orders` vazio ao gráfico (linhas ou bolinhas, itens da legenda, resumo fora da tela e tooltip somem). O liga/desliga individual pela legenda continua valendo. Escolher a ferramenta de desenho "Preço médio das ordens executadas" liga "Ordens realizadas" (ver [desenhos](desenhos-e-regua.md)).
- O eixo automático **inclui** o preço médio de compra, o preço de empate e os médios projetados, mas **não** o preço médio de venda nem as ordens abertas (`autoscaleInfoProvider` em `createChart.js`). O médio de venda fica de fora porque costuma estar bem acima do preço e chega com o P&L, depois das velas: incluí-lo mudava a área padrão do eixo segundos depois de abrir o gráfico. A linha continua desenhada, e o valor fica na legenda. O preço de empate sai do eixo quando passa de 3× o médio de compra (`breakevenFitsAxis`, em `holding.js`): com um resto mínimo de moeda depois de vendas no prejuízo, ele chega a centenas de vezes o preço e achataria as velas. A linha e a legenda dele não mudam.
- `drawPriceLines(series, previousLines, opts, hidden)` remove e recria todas as linhas a cada `update`.
- `ordersOnChart(points, asset)` encaixa cada ordem executada na vela que a contém (busca binária). `y = totalUSDT / qty`, ou seja, o preço em USDT na data.
- `markerSizeScale(totals)`: tamanho = √(valor em USDT ÷ mediana), limitado entre 0,6 e 2,4, para a área da bolinha acompanhar o valor. Ordens de valor parecido ficam com tamanho parecido; acima de ~5,8x a mediana, todas ficam no máximo. A mediana usa `totals` (de `ordersOnChart`): todas as ordens executadas da moeda, não só as do período carregado, então o tamanho não muda ao trocar o período. Ordem sem valor em USDT: tamanho 1. Alternativa avaliada: [faixas fixas em USDT](../../backlog/ideias-futuras.md#tamanho-das-bolinhas-por-faixas-fixas-em-usdt).
- `drawMarkers()` (em `createChart.js`) entrega as bolinhas à biblioteca duas vezes em cada `update`: em `drawOverlays()` e de novo no fim, depois que indicadores e painéis receberam os dados. A biblioteca guarda a posição de cada marcador no eixo de tempo ao recebê-lo, e o eixo junta os instantes de todas as séries; ao trocar o tamanho de vela, as outras séries ainda têm os instantes da vela anterior, e sem a segunda entrega as bolinhas ficam deslocadas.

## Configurações das linhas de ordem

A engrenagem do checkbox "Ordens abertas" (`#price-chart-open-orders-gear`) abre o formulário `#price-chart-open-orders-settings`, montado por `paneSettings.mountOrderLineSettings`. Cada mudança vale na hora.

| Grupo | Opções |
|---|---|
| Compras e Vendas (separadas) | cor, opacidade (5 a 100%), espessura (1 a 4 px), traço (contínua, tracejada, tracejada longa, pontilhada, pontilhada espaçada) e cor própria da etiqueta (fundo e texto; desligada, a etiqueta segue a cor da linha) |
| Etiqueta (as duas) | mostrar ou esconder (junto com o preço no eixo), tipo da ordem (`C / V`, `Compra / Venda` ou nada), quantidade e valor total |

- Ficam em `priceChartOrderLines`, valem para todas as moedas e entram nos [layouts](templates.md) pelo prefixo da chave.
- Padrão, limites e estilo final de cada linha: `ORDER_LINE_DEFAULT`, `normalizeOrderLineSettings` e `orderLineOptions`, em `chart/openOrderStyle.js`. O texto da etiqueta é `openOrderTitle`.
- A linha selecionada ou arrastada (modo Negociável) fica contínua, opaca, 1 px mais grossa (até 4) e sempre com a etiqueta, mesmo com ela escondida: é nela que se lê o preço novo.
- A cor da linha também vale para o item "Compras/Vendas abertas" da legenda. A prévia da boleta tem estilo próprio e não muda.

## Legenda (`legend.js`)

- Fica na barra superior do gráfico. Mostra os valores dos médios, com explicação no hover (`AVG_HELP` para os médios dinâmicos, o empate do ciclo e o fixo; texto próprio em `legend.js` para "Médio após compras abertas", "Médio após vendas abertas" e "Médio mensal fixo").
- Itens clicáveis (liga/desliga, guardados em `s.hidden` e salvos em `priceChartLegendHidden` por `readHiddenItems`/`saveHiddenItems`; valem para todas as moedas e entram nos layouts): `avg`, `avgSell`, `breakeven` (médios dinâmicos e empate do ciclo), `myBuys`, `mySells`, `openBuys` e `openSells`. Os três primeiros mantêm a explicação no hover, com o aviso de clique no fim. Escondida, a linha some do gráfico (com a etiqueta) e sai do cálculo do eixo automático; o item continua na legenda, riscado.
- Mostra a nota "● tamanho = valor" quando há 2 ou mais ordens no gráfico.

## Tooltip (`tooltip.js` + crosshair em `createChart.js`)

A prioridade em `subscribeCrosshairMove` é esta:

1. régua ou desenho em andamento: esconde;
2. mouse nos painéis de baixo: esconde (os títulos dos painéis mostram os valores);
3. mouse sobre a **etiqueta** de uma linha de preço médio (lado direito): explicação (`lineHelpTooltipHtml`);
4. mouse sobre um **marcador**: detalhes das suas ordens (par, quantidade, preço, total, taxa, partes, "Hoje: +x%" ou "Preço atual vs. venda");
5. senão: OHLC da vela (ou o preço, no modo linha) mais o resumo das suas ordens naquela vela.

Com o **simulador de compra ligado**, a caixa do simulador (`simTooltipHtml`) aparece embaixo desse conteúdo, depois de um separador (`tt-sep`), e o tooltip ganha as classes `sim <status>`. Fora de uma vela (sem conteúdo padrão), aparece só a caixa do simulador.

`createTooltip(wrap, container)` posiciona o tooltip ao lado do mouse sem sair do gráfico. O texto é escapado (`escapeHtml`).

## Dados e cache

- `loadMyOrders()`: lista de **todas** as moedas, 60 s, uma requisição em andamento por vez. Em erro, devolve a lista anterior ou `[]`.
- `loadOpenOrders(asset)`: 60 s por moeda. Converte o preço para USDT (`price × quotePriceUSDT`) e ignora ordens sem cotação. Em erro sem cache: `{ all: null, error }`. Em erro **com** cache: devolve os dados antigos com `stale: true`, `staleAt` (horário da última carga boa) e `error`. A tabela de ordens abertas mostra um aviso e as linhas do gráfico continuam com esses dados.

## Casos de borda

- As ordens executadas só existem para as moedas **em carteira** (mesma base do P&L).
- Sem preço médio (moeda sem trades, ou P&L ainda carregando): nenhuma linha. O cabeçalho mostra "calculando..." só enquanto o P&L carrega; depois, "sem compras na posição atual" ou, se o cálculo falhou, "não foi possível calcular" (`missingAvgStatus()` em `holding.js`).

## Ativo do Yahoo Finance

Preço médio dinâmico, ordens abertas e ordens realizadas são da conta da Binance: num ativo do Yahoo os três checkboxes ficam desligados com o texto "…: só para moedas da Binance" e o motivo na dica (`lockChip`, em `binanceOnly.js`). A escolha salva não muda e volta a valer na próxima moeda da Binance. Nada é pedido (`reloadMyOrders`/`reloadOpenOrders` voltam logo para id `Y:`). O tooltip da vela mostra os preços na moeda do ativo (`quoteOf`). Ver a [spec](../../specs/acoes-yahoo-finance.md).

## Como verificar

1. Abra uma moeda com trades: aparecem as bolinhas. Ordens de valor parecido têm o mesmo tamanho, que não muda ao trocar o período.
2. Passe o mouse sobre uma bolinha (detalhes) e sobre a etiqueta "Preço médio dinâmico de compra" (explicação).
3. Clique em "Compras realizadas" na legenda: as bolinhas de compra somem.
   - Clique em "Preço médio dinâmico de compra", "de venda" e "Preço de empate do ciclo": cada linha some, o item fica riscado e o eixo se reajusta; outro clique traz de volta. Esconda alguns itens e recarregue a página: continuam escondidos.
   - Troque o tamanho de vela (ex.: 4h → D → S) com volume e indicadores ligados: as bolinhas continuam sobre as velas das datas das ordens, sem precisar clicar na legenda.
4. Com ordens abertas fora da faixa visível, aparece o resumo ↑/↓.
5. Numa moeda com vendas no ciclo atual, aparece a linha turquesa "Preço de empate do ciclo", com o mesmo valor do tooltip do Saldo; numa moeda sem vendas no ciclo, ela não aparece.
6. Em ⚙ Camadas, desmarque "Preço médio dinâmico": as linhas de compra, de venda e de empate (e seus itens na legenda) somem; ao recarregar a página, continua desmarcado.
7. Desmarque "Ordens abertas" e "Ordens realizadas": somem as linhas pontilhadas e as bolinhas (e os itens "Compras/Vendas abertas" e "Compras/Vendas realizadas" da legenda).
8. Na engrenagem de "Ordens abertas", mude cor, espessura e traço das compras: só as linhas de compra mudam. Recarregue a página: continua igual. Com um layout salvo ativo, aparece o ponto amarelo no botão de salvar.

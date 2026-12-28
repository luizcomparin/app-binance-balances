---
titulo: Velas, período e tamanho de vela
resumo: /price-chart devolve velas OHLC+volume em USDT; o front combina período (janela) e tamanho da vela como no TradingView, pagina até 3000 velas, carrega histórico antigo ao arrastar e converte fuso.
arquivos: [server/services/priceChart.js, server/services/yahooChart.js, public/components/price-chart/timeframe.js, public/components/price-chart/candleGrid.js, public/components/price-chart/chartPosition.js, public/components/price-chart/chartData.js, public/components/price-chart/chart/axis.js, public/components/price-chart/chart/createChart.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/yahooAsset.js]
rotas: [GET /price-chart/:asset]
eventos: []
storage: [priceChartMode, priceChartScale, priceChartInvert, priceChartRange, priceChartInterval, priceChartIntervalFavorites, priceChartPosition, priceChartYahooMeta]
---

# Velas, período e tamanho de vela

## O que faz

- **Linha | Velas** (`#price-chart-mode`): troca só o desenho, sem nova requisição.
- **Escala Linear | Log** (`#price-chart-scale`, `view.logScale`): eixo de preço linear ou logarítmico (`PriceScaleMode.Logarithmic` no eixo `right` do painel de preço; os painéis de baixo continuam lineares). Na log, distâncias iguais na tela são a mesma variação em %. Troca sem nova requisição. Quem aplica é `syncPriceScales()` em `createChart.js`, no fim de cada `update`. **Armadilha:** no Lightweight Charts 5.0.8, `priceScale("right", i).applyOptions` também grava as opções como padrão do gráfico, e todo painel criado depois (volume, RSI, liquidações…) nasceria em log. Por isso `syncPriceScales` confere todos os painéis a cada `update` e põe os de baixo em `Normal`, o que também devolve o padrão do gráfico para linear. Tudo que é desenhado sobre o preço passa por `priceToCoordinate`, então segue a escala; os pontos onde a conta depende dela estão em [desenhos-e-regua](desenhos-e-regua.md) (canal e arrasto) e [liquidacoes-reais](liquidacoes-reais.md) (perfil). Médias móveis e Bollinger continuam calculadas sobre o preço, como no TradingView.
- **⇅ Inverter** (`#price-chart-invert`, `view.invertScale`, `toggleInvert()`): inverte o eixo de preço, e as quedas passam a apontar para cima (útil para checar o próprio viés). Usa a opção `invertScale` do Lightweight Charts, então velas, linhas, médias, Bollinger, desenhos, régua, mapa de liquidação e bolhas invertem sozinhos (tudo passa por `priceToCoordinate`/`coordinateToPrice`). As cores das velas não mudam. Também invertem os painéis que seguem a direção do preço: **CVD/Delta, RSI e MACD** (`invertsWithPrice` em `futuresPanes.js`). Volume, OI, long/short, funding, liquidações e Fear & Greed ficam normais, porque não indicam direção do preço. Quem aplica é `syncPriceScales()`, que acerta `invertScale` painel a painel a cada `update`, pelo mesmo vazamento de padrão descrito acima. O resumo de ordens fora da tela troca de lado (ver [sobreposicoes-e-legenda](sobreposicoes-e-legenda.md)). Persistido em `priceChartInvert`; o botão fica aceso enquanto o gráfico está invertido.
- **Tamanho da vela** (Intervalo): um botão só (`#price-chart-interval-btn`, sempre aceso, como o do Período na tela estreita) que mostra a vela escolhida (`#price-chart-interval-label`: "4h", "Diário", "15 min", "3 dias"…, de `INTERVAL_LABELS`) e abre o menu `#price-chart-interval-pop` com todos os tamanhos que a Binance oferece e os montados pelo app, em três grupos. **Segundos e minutos:** 1s, 1m, 3m, 5m, 15m, 30m. **Horas:** 1h, 2h, 4h, 6h, 8h, 12h. **Dias, semanas e meses:** 1d, 3d, 1w, 2w, 3w, 1M, 2M, 3M, 6M, 12M. A vela atual fica destacada no menu (`highlightInterval()`). Escolher uma fecha o menu (clique fora ou Esc também fecham) e redesenha **mantendo a janela de tempo** que está na tela. As de 2 e 3 semanas e de 2, 3, 6 e 12 meses são [montadas pelo app](#velas-montadas-pelo-app); montadas menores que isso (10 min, 2 dias…) não existem (ver [decisoes](../../decisoes.md)). A lista fica em `INTERVAL_MS` (`timeframe.js`) e precisa bater com `CHART_INTERVALS` do server (um teste confere); um tamanho novo entra também no HTML do menu.
- **Velas favoritas:** a estrela ao lado de cada vela do menu Intervalo a coloca no grupo **Favoritos**, no topo da lista (da menor vela para a maior); ela também continua no próprio grupo. Clicar de novo, em qualquer uma das duas linhas, tira. A estrela não fecha o menu nem troca a vela, e sem favoritos o grupo não aparece. Salvo em `priceChartIntervalFavorites`, que entra no [layout](templates.md): favoritar marca o layout ativo como modificado, e trocar de layout troca os favoritos. Código: `parseFavoriteIntervals`/`toggleFavoriteInterval` (`timeframe.js`), `addIntervalStars`/`renderFavoriteIntervals`/`toggleFavorite` (`PriceChartPanel.js`).
- **Período** (`#price-chart-ranges`: 7d · 30d · 90d · 6 meses · 1 ano · 2 anos · Tudo · Personalizado `<n>` dias/meses/anos): mostra essa janela e escolhe a vela recomendada. Em janelas com menos de 1740 px de largura, tudo é recolhido num só botão (`#price-chart-custom-btn`), com o período escolhido como texto (`#price-chart-range-label`); o menu dele traz a lista (`#price-chart-range-list`) e, embaixo, o formulário do personalizado. A troca é só por CSS (`@media`); um período novo entra nas duas listas do HTML.
- **O período acompanha a rolagem:** ao dar zoom (roda do mouse) ou arrastar o gráfico, o período selecionado e o resumo no canto passam a ser os do trecho visível. O tamanho da vela não muda.
- **Ajustar zoom** (`#price-chart-fit`): enquadra todo o período carregado e volta a escala de preço para automática.
- **Arrastar para o passado:** ao chegar perto do início dos dados, a página anterior de velas é carregada.
- O resumo no canto do gráfico mostra, por exemplo, "BTC/USDT · Diário · 1 ano".
- **Tempo até a vela fechar:** no eixo de preço, logo abaixo da etiqueta do último preço, uma contagem regressiva (`mm:ss`, `hh:mm:ss` ou `3d 04:05:06`) até o fechamento da vela atual, na cor da etiqueta (verde/vermelho nas velas, azul na linha). Some quando o último preço sai da faixa visível e enquanto a etiqueta de preço do ponteiro do mouse passa por cima dele (a etiqueta do ponteiro fica na frente). Num ativo do Yahoo não aparece: a vela dele segue o pregão da bolsa, não o relógio UTC (`updateCountdown` em `createChart.js`).

## Server

`GET /price-chart/:asset` → `services/priceChart.js` `buildPriceChart(asset, { range, interval, limit, before })`:

- **USDT** usa o par `USDTBRL` como está na Binance (preço do dólar em reais, sem inverter) e devolve `quote: "BRL"`. É o gráfico "USDT / BRL"; o BRL abre nele (ver [watchlist-e-seletor](watchlist-e-seletor.md)).
- As demais moedas usam o símbolo `<asset>USDT` (`quote: "USDT"`). Se não existir, usa `USDT<asset>` (**invertido**: `1/preço`, com máxima e mínima trocadas). Se nenhum existir, lança `"Não existe par X/USDT na Binance"`.
- Com `interval` explícito (o caso usado pelo front, um dos de `CHART_INTERVALS`: `1s 1m 3m 5m 15m 30m 1h 2h 4h 6h 8h 12h 1d 3d 1w 1M` e as montadas): `/api/v3/klines?symbol&interval&limit&endTime=before-1`.
- Modo compatível por `range`: `CHART_RANGES` (`7d, 30d, 90d, 1y, all`) ou personalizado `<n>[dmy]`, com até cerca de 500 pontos. Com `before`, 500 por página.
- Cada linha vira ponto em `klineRowToPoint` (`server/lib/klines.js`, também usada pelo tempo real). Na página mais recente, a vela em andamento vem do stream quando o tempo real acompanha o par ([tempo-real](../tempo-real.md)).
- Volume em USDT: `k[7]` (volume na moeda de cotação) ou, no par invertido e no USDT/BRL, `k[5]`.
- `buyVolume` (compras agressivas, em USDT, para o CVD/Delta): `k[10]` (*taker buy* na cotação); no par invertido, `volume − k[9]`; no USDT/BRL, `k[9]` (USDT comprado).
- Cache de 60 s por `símbolo:intervalo:limite:before`.

### Velas montadas pelo app

2w, 3w, 2M, 3M, 6M e 12M não existem na Binance nem no Yahoo. `buildPriceChart` as monta das velas `1w` ou `1M` (`buildComposedChart`; plano na [spec](../../specs/velas-montadas.md)):

- Lê o histórico inteiro da vela base (nas criptos, uma página), junta com `composeCandles` e corta por `before`/`limit`, como a Binance pagina. Usa o cache da vela base; não há cache próprio. Vale para criptos e Yahoo.
- **Grade** (`candleGrid.js`, puro, usado pelos dois lados): meses pelo calendário UTC, contados de janeiro (jan-fev, trimestre, semestre, ano); semanas na segunda 00:00 UTC, em grupos contados a partir de 05/01/1970. As semanas não têm um começo natural: outra plataforma pode juntar pares diferentes.
- O primeiro grupo pode estar incompleto (moeda listada no meio dele) e fica com a data de início do grupo.
- Vela ao vivo: o server assina a kline da base e remonta a última vela ([tempo-real](../tempo-real.md)).
- `candleCloseMs` (contagem regressiva e replay), `futureTimes`, a régua, a média com intervalo fixo e `ordersOnChart` usam a mesma grade.
- Não entram como intervalo fixo de média móvel nem nos alertas de indicador.

### Ativo do Yahoo Finance (`Y:<símbolo>`)

Ações, ETFs, índices, futuros e câmbio do Yahoo (ex.: `Y:MSTR`) usam a mesma rota: `buildPriceChart` despacha para `buildYahooChart` (`services/yahooChart.js`) quando `isYahooId(asset)`. A página abre esses ativos pela aba Yahoo da lista de moedas ([watchlist-e-seletor](watchlist-e-seletor.md#aba-yahoo)), pelo seletor do título ou por `openPriceChart("Y:MSTR")` (visão geral em [ativos-yahoo](ativos-yahoo.md); [spec](../../specs/acoes-yahoo-finance.md)). Veja "Página → Ativo do Yahoo" abaixo.

- Só as velas que o Yahoo dá prontas: 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M (`YAHOO_INTERVALS`, `server/lib/yahoo.js`), e as montadas de 1w e 1M. As outras dão 400 na rota.
- Preços na moeda nativa (`quote` = `meta.currency`: MSTR em USD, PETR4.SA em BRL), mais `source: "yahoo"`, `name`, `instrumentType`, `timezone`, `priceHint` e `session` na resposta.
- O Yahoo só pagina por período do calendário, e um pregão de 6,5 h dá poucas velas por dia. Por isso a **série inteira** de cada (símbolo, vela) fica em cache no server e é cortada em páginas (`pageOf`): o front pagina com `before` como nas criptos.
  - Histórico: 1d/1w/1M desde 1900 numa requisição (1 h de cache); intraday dentro da retenção (1h/4h: 729 dias; 5m–30m: 59; 1m: 29, em 5 requisições), 15 min de cache.
  - Velas recentes, 60 s de cache, fundidas por cima: no intraday, os últimos 5 dias na mesma vela; em 1d/1w/1M, 70 dias de velas **diárias**, das quais saem a semana e o mês correntes (`aggregateDaily`, `joinTail`). Pedido direto no 1wk/1mo com início no meio do período, o Yahoo devolve só a vela de hoje.
- Conversão (`chartToPoints`): linhas com `null` saem; 1d/1w/1M às 00:00 UTC da data da bolsa; volume em dinheiro (ações × fechamento), `buyVolume: null`; a última vela intraday fora da grade (a "de agora" ou a marcada no fim do pregão) volta para a vela da grade dela.
- Velas antes de 1970 têm `time` negativo, e `before` negativo é aceito.

## Página

### Ativo do Yahoo (`yahooAsset.js`)

- **Id:** `Y:<símbolo>` (`isYahooAsset`, mesma regex do server). O título e os textos mostram o símbolo sem o prefixo (`assetLabel`) e a moeda nativa: "MSTR / USD" (`pairLabel`/`quoteOf` em `chartQuote.js`).
- **Moeda:** vem do registro de metadados (`priceChartYahooMeta`, `rememberYahooMeta`), alimentado pela resposta das velas (`quote`, `name`, `instrumentType`; `rememberYahooAsset` no `loadChart`). Ativo ainda desconhecido aparece em USD até a primeira resposta; se a moeda for outra (PETR4.SA → BRL), o título é refeito.
- **Menu de velas:** só as 9 do Yahoo e as 6 montadas (`YAHOO_CHART_INTERVALS`). As outras linhas somem (`updateIntervalAvailability`, também nos Favoritos; o grupo Favoritos some se nenhuma favorita existir para o ativo). Vela salva ou recomendada que o Yahoo não tem (2h, 6h, 12h, 3d, 1s…) vira a mais próxima (`nearestYahooInterval`, chamado por `fitIntervalToAsset` no começo do `loadChart`) e é gravada. Voltar a uma cripto mostra o menu inteiro de novo.
- **Sem stream, com atualização periódica:** `loadChart` chama `setLiveChart(null, …)` para ativo do Yahoo (o stream deixa de mandar vela de gráfico) e guarda o pregão da resposta (`view.yahooSession`). Com o "Ao vivo" ligado e o pregão aberto, `refreshYahooLatest()` recarrega a página mais recente a cada 60 s ([tempo-real](../tempo-real.md#ativo-do-yahoo-finance-atualização-periódica), `yahooRefresh.js`).
- **Velas antes de 1970:** o Lightweight Charts 5.0.8 aceita `time` negativo (conferido: `timestampConverter` não valida o sinal; testado no Chrome com velas desde 1927, eixo com "1928"). No front, nada testa `time > 0`; só `before` igual a 0 exato seria lido como "sem before" (`getKlines`/`fetchKlines`), o que não acontece com velas reais.
- **Camadas de conta e de cripto:** desligadas com o motivo e sem pedido com id `Y:` (ver [README](README.md#ativo-do-yahoo-finance)).

### Regras período × vela (`timeframe.js`, funções puras)

- `rangeDays(range)`: presets (`6m` = 182, `all` = ∞) ou `<n>d|m|y` (m = 30, y = 365 dias).
- `INTERVAL_MS`: duração de cada vela (mês ≈ 30 dias), de 1s a 12M; é a lista dos tamanhos aceitos. `isIntraday(i)`: vela menor que 1 dia.
- `recommendedInterval(days)`: a menor vela entre 1h/4h/1d/1w que deixa a janela com até cerca de 500 velas. `all` → 1w. Os demais tamanhos (segundos, minutos, 2h, 6h, 8h, 12h, 3d, 1M e as montadas) nunca são escolhidos sozinhos.
- `sourcePeriod(interval)`: período dos dados de futuros e das liquidações reais para a vela: o maior entre 1h, 4h e 1d que não passa dela (menores que 4h → 1h; 4h a 12h → 4h; D ou maior → 1d).
- `clampWindow(win, interval)`: **encurta** a janela para caber em `MAX_CANDLES = 3000` velas (3 páginas). A vela escolhida nunca é trocada.
- `rangeWindow(range)` → `{ fromMs, toMs: null }`. `fromMs = 0` significa tudo.

### Carga (`PriceChartPanel.loadChart`)

1. `requestId++`. A janela vem de `rangeWindow(range)` ou, com `keepWindow`, de `chart.getVisibleWindow()`, sempre passada por `clampWindow`. Se a troca de vela (`keepWindow`) encurtou a janela, o período passa a ser o dela (`rangeForSpan`) e é salvo.
2. Loop: `getKlines(asset, interval, before)`, páginas de **1000**, de trás para frente, até cobrir `win.fromMs − aquecimento` (o maior período de média móvel visível × duração da vela) ou atingir `MAX_CANDLES + aquecimento`. Uma página incompleta significa o início do histórico (`reachedStart`).
3. `render({ window })` → `createChart.showWindow()` (`setVisibleRange` reaplicado no frame seguinte, porque a biblioteca pode desfazer).

### Histórico sob demanda (`loadOlder`)

- `createChart` assina `subscribeVisibleLogicalRangeChange`. Se a janela anda **para trás**, **por interação da pessoa** (até 1 s depois de pointer, wheel ou touch) e `range.from < 10`, chama `onNeedOlder` → `loadOlder()`.
- `loadOlder` busca a página anterior a `points[0].time` e chama `render({ prepended: n })`. O gráfico desloca o range lógico em `n` para não "pular".
- `ensureWarmup()`: ao adicionar ou aumentar uma média móvel, carrega mais histórico se faltarem velas antes da janela.

### Período acompanha a rolagem (`syncRangeToView`)

- O mesmo listener chama `onUserRange` em toda mudança da janela feita pela pessoa; enquadramentos do próprio app (`showWindow`) não contam, e nada muda enquanto `view.loading`.
- `chart.getVisibleBars()` conta as velas na tela (sem os vazios das pontas) e `rangeForSpan(dias, atual, tudoVisível)` (`timeframe.js`) escolhe o período: o botão mais próximo em proporção; acima de ~2,5 anos, `<n>y` (aparece no Personalizado); "Tudo" só com o histórico inteiro na tela. A até 15% do período atual, ele é mantido.
- Muda só `view.range`, **sem gravar** em `priceChartRange`: senão cada rolagem marcaria o [layout](templates.md) como modificado. O período rolado vai junto com a posição do gráfico (abaixo), então volta no F5. Ele vale ao trocar de moeda e é gravado se a pessoa trocar a vela ou salvar o layout.

### Posição do gráfico (`chartPosition.js`)

A posição na tela (arrasto e zoom nos eixos X e Y) volta no F5 e entra nos [layouts](templates.md).

- `savePosition()` grava `priceChartPosition` 300 ms depois de cada interação e ao sair da página, só se o gráfico saiu do lugar (`samePlace`). Trocar de moeda, período ou vela também grava.
- A primeira carga da página e o botão Atualizar passam a posição a `loadChart({ position })`, que carrega a janela (`positionWindow`) e chama `chart.setPosition()`.
- **Eixo X:** contado em velas a partir da última, com o espaço vazio à direita. Se a última vela estava fora da tela, vale a data da borda direita (`endMs`; carrega até 12.000 velas para alcançá-la, senão mostra a janela mais próxima).
- **Eixo Y:** só com a escala manual. Com a última vela na tela, a faixa acompanha o preço, que fica na mesma altura; olhando o passado, ficam os mesmos preços. Em outra moeda a escala é automática, e trocar de moeda (`chart.clear()`) sempre volta para ela.
- **Armadilha:** em log, `getVisibleRange`/`setVisibleRange` da escala de preço usam valores internos que mudam com a faixa. Por isso a posição guarda preços, e `setPriceWindow()` converte medindo em pixels. Ao trocar Linear/Log com escala manual, `syncPriceScales()` usa o mesmo caminho para manter a faixa.

### Cache (`chartData.getKlines`)

Chave `asset|interval|before`. A página mais recente vale 60 s; as páginas antigas, 10 min. Trocar Linha/Velas nunca refaz a requisição.

### Tempo e fuso (`chart/axis.js`)

- O Lightweight Charts exibe o tempo como UTC. Velas **intradiárias** (menores que 1 dia: `INTRADAY`, de 1s a 12h) são deslocadas pelo fuso local (`toChartTime`) para mostrar a hora local. Diárias e maiores seguem o dia UTC, como na Binance. Na vela de 1s, o eixo e o tooltip também mostram os segundos (`formatChartTime(t, withTime, withSeconds)`; `secondsVisible` do eixo de tempo).
- `fromChartTime` é o inverso (aproximado).
- **Datas futuras no eixo de tempo:** como no TradingView, arrastar o gráfico para a direita mostra as datas depois da última vela. A biblioteca só escreve datas onde há ponto, então `createChart.js` tem uma série sem desenho no painel de preço (`futureSeries`) só com tempos vazios depois da última vela: `setFuture()` a preenche com `futureTimes` (o mesmo de [projetor-de-medias](projetor-de-medias.md); no mensal, dia 1º de cada mês) e `futureBarCount(velas)` (`axis.js`: tantas quanto as velas carregadas, entre 500 e 5.000). A cada vela nova do tempo real (`tick`), ela ganha mais um tempo no fim. O mouse nessa área mostra a data no eixo, sem tooltip. **Armadilha:** o fim da escala de tempo passa a ser o último tempo vazio, não a última vela. Por isso enquadrar usa `fitCandles()` (todas as velas, mais as do projetor, com a folga `RIGHT_OFFSET` de 4 velas), e não `fitContent`, que mostraria também os tempos vazios; e uma vela nova (`tick`, ou o replay em `rangeToKeep`) mantém a tela onde está, andando uma vela só se a última vela estava na tela. **Outra armadilha:** a biblioteca formata o eixo de preço inteiro (marcas e etiquetas) com o formato da série mais ao fundo do painel, que é a `futureSeries`. Por isso `setSeriesData` aplica nela o mesmo `priceFormat` da série principal; sem isso, moedas baratas (SHIB, PEPE) mostram "0.00" no eixo.
- `candleCloseMs(now, interval)` dá o fechamento da vela aberta agora nas fronteiras UTC da Binance (1s a 1d em múltiplos da vela desde 1970; 3 dias com 1 dia de deslocamento, ex.: abre em 07/12, 10/12 e 13/12/2026; semana na segunda 00:00 UTC; mês no dia 1º; conferido na API) e `formatCountdown(ms)` formata o tempo restante. Quem desenha é `updateCountdown()` em `createChart.js`: um `div.lwc-countdown` (HTML, não `priceAxisViews`, que não entram no arranjo anti-sobreposição do eixo) posicionado por `priceToCoordinate(último fechamento)` + 10 px, com a largura do eixo. Roda a cada quadro (o eixo pode ser arrastado sem evento da biblioteca), mas só mexe no DOM quando posição, cor ou texto mudam. Como o `div` fica sobre o canvas, ele é escondido quando o `y` do mouse no painel do preço (`crosshairY`, vindo de `subscribeCrosshairMove`) cai sobre ele.
- `priceFormatFor(price)` define a precisão do eixo pela grandeza do preço (BTC 2 casas, PEPE 8+). `formatAxisPrice` arredonda para evitar resíduos de ponto flutuante.

## Persistência

`priceChartMode`, `priceChartScale` (`"linear"`/`"log"`), `priceChartRange` (validado por `VALID_RANGE`) e `priceChartInterval` (validado por `VALID_INTERVALS`, as chaves de `INTERVAL_MS`). Sem nada salvo, o padrão é **D + 1 ano** (e, num navegador novo, o [layout Padrão](templates.md) já grava velas, linear, D e 1 ano).

## Casos de borda

- `CHART_RANGES` do server não tem `6m`/`2y`, mas o front sempre manda `interval`, então isso não importa.
- Moeda recém-listada: menos de uma página → `reachedStart` na primeira carga.
- **Velas curtas (segundos e minutos):** o limite de `MAX_CANDLES` (3000 velas) encurta a janela (1s ≈ 50 min; 1m ≈ 2 dias). O período mostrado segue as regras de sempre (`rangeForSpan`), então abaixo de 7 dias aparece o botão mais próximo (7d), embora a janela na tela seja menor. Arrastar para o passado continua carregando mais velas.
- **Futuros e liquidações em velas fora de 1h/4h/D:** vêm no período de `sourcePeriod` e são encaixados nas velas (`alignToBars`). Em velas menores que 1h, o valor de cada hora cai na primeira vela da hora; em 6h, 8h e 12h, várias leituras de 4h entram na mesma vela.
- Erro de carga: `#price-chart-error` com a mensagem, e o gráfico é limpo.
- **Ativo do Yahoo, período "Tudo":** a janela de "Tudo" começa em `fromMs = 0` (1970). Num índice com velas desde 1927 (^GSPC), a primeira carga para no limite de velas ou em 1970; o resto chega ao arrastar para o passado.
- **Ativo do Yahoo, intraday antigo:** antes da retenção do Yahoo (1m: 29 dias; 5m–30m: 59; 1h/4h: 729) não há velas; a página vem vazia, o que é o "começo do histórico".

## Como verificar

1. Período "Tudo": a vela vira S. Escolha "2 semanas" e "3 meses (trimestral)": a contagem regressiva vai até o fim do grupo (trimestre: dia 1º de jan/abr/jul/out, 00:00 UTC) e a última vela anda com o **Ao vivo**.
2. Abra o botão do **Intervalo** e escolha "3 dias": o menu fecha, o botão mostra "3 dias", a contagem regressiva vai até a próxima virada da vela de 3 dias (00:00 UTC) e o resumo mostra "· 3 dias ·". Escolha "15 minutos": horas locais no eixo. Escolha "1 segundo": o eixo mostra os segundos e, com o **Ao vivo** ligado, uma vela nova entra a cada segundo. Escolha "1 dia (diário)": o botão mostra "Diário" e, reaberto, o menu destaca essa vela. Recarregue com uma vela do menu: ela continua escolhida. Marque a estrela de "4 horas" e "15 minutos": as duas aparecem em **Favoritos**, no topo, com o menu aberto; tire uma pela estrela do topo e o menu segue aberto. Com um layout salvo ativo, o disquete ganha o ponto amarelo; salve, aplique o Padrão (sem favoritos) e volte: os favoritos voltam.
3. Escolha 1h com "Tudo": a janela encurta para cerca de 125 dias e o período vira 90d. Recarregue: continua em 1h.
4. Arraste para a esquerda: uma borda de carregamento aparece e mais velas chegam.
5. Em D + 1 ano, role a roda do mouse: o botão aceso passa por 6 meses, 90d… (ou, afastando, 2 anos, 3 anos…), a vela segue em D e o layout não fica "modificado".
6. Abaixo da etiqueta do preço atual (eixo direito), a contagem regressiva diminui a cada segundo; em 1h fica abaixo de `60:00`, em D chega a `00:00:00` na meia-noite UTC (21h em Brasília). Arraste o eixo de preço: ela acompanha a etiqueta.
7. Em 1h, a hora do tooltip deve ser local.
8. Com "Tudo" numa moeda que subiu muito (ex.: BTC), clique em **Log**: o começo do histórico deixa de ficar achatado embaixo e o eixo mostra níveis espaçados por %. Recarregue (continua em Log) e volte para **Linear**.
9. Em **Log**, ligue e desligue volume, RSI, MACD, liquidações e os painéis de futuros, e troque de moeda: os painéis de baixo seguem lineares (barras de volume com alturas diferentes, RSI com 30/50/70 igualmente espaçados, liquidações acima e abaixo do zero).
10. Clique em **⇅ Inverter**: o botão acende, os preços maiores ficam embaixo no eixo, e médias, desenhos e régua acompanham. CVD, RSI (70 embaixo, 30 em cima) e MACD invertem; volume, OI, funding, liquidações e Fear & Greed não. Ligue um painel novo com o gráfico invertido: ele nasce no sentido certo. Com ordens abertas fora da tela, as vendas acima aparecem embaixo ("↓ … acima"). Recarregue (continua invertido) e clique de novo para voltar.
11. Arraste o gráfico para a direita, depois da última vela: o eixo de tempo continua com datas futuras (ex.: em D, os meses seguintes e o ano que vem), e o mouse nessa área mostra a data no eixo. Clique em **Ajustar zoom**: todas as velas na tela, com a folga de sempre à direita (sem espaço vazio grande). Em "1 segundo" com o **Ao vivo**, encostado na última vela, a tela acompanha as velas novas; arrastado para o passado, fica parada.
12. Arraste o eixo de preço e o gráfico até deixar espaço à direita e recarregue: volta no mesmo lugar, e também pelo botão Atualizar. Troque Linear/Log: a faixa de preço continua a mesma. Abra outra moeda: escala automática.

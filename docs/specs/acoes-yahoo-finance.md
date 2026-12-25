---
titulo: Ações e outros ativos no gráfico de preço (Yahoo Finance)
status: concluída
etapa-atual: —
criada: 2026-12-24
atualizada: 2026-12-25
docs-relacionados: [docs/funcionalidades/grafico-de-preco/ativos-yahoo.md, docs/funcionalidades/grafico-de-preco/alertas.md, docs/referencia/integracoes-externas.md, docs/referencia/api.md, docs/referencia/cache.md, docs/referencia/armazenamento-local.md, docs/funcionalidades/grafico-de-preco/velas-e-timeframe.md, docs/funcionalidades/grafico-de-preco/watchlist-e-seletor.md, docs/funcionalidades/grafico-de-preco/templates.md, docs/arquitetura/server.md, docs/decisoes.md]
arquivos-previstos: [server/yahoo/client.js, server/lib/yahoo.js, server/services/yahooChart.js, test/server/yahooChart.test.js, server/services/yahooMarket.js, server/services/priceChart.js, server/routes.js, public/api/binance.js, public/components/price-chart/yahooAsset.js, public/components/price-chart/chartQuote.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/watchlistStore.js, public/components/price-chart/watchlistSearch.js, public/components/price-chart/watchlist.js, public/components/price-chart/assetPicker.js, public/components/price-chart/signals/signalsPanel.js, public/components/order-ticket/OrderTicket.js, public/components/price-chart/alerts/alertsMenu.js, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/chartTemplates.js, public/components/price-chart/binanceOnly.js, public/components/price-chart/volatility.js, test/server/yahoo.test.js, test/server/yahooMarket.test.js, test/public/yahooAsset.test.js, test/public/binanceOnly.test.js, test/public/watchlistStore.test.js, public/components/price-chart/chart/chart.css, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/yahooRefresh.js, test/public/yahooRefresh.test.js, server/alerts/yahooFeed.js, server/alerts/engine.js, server/alerts/model.js, server/services/alerts.js, public/components/price-chart/alerts/alertForm.js, public/core/alertLink.js, test/server/yahooFeed.test.js]
---

# Spec: ações e outros ativos no gráfico de preço (Yahoo Finance)

> **Situação (25/12/2026):** **concluída** (primeira entrega: E0 a E5 e E7; depois, a E6: alertas de preço para ativos do Yahoo). Ações, ETFs, índices, futuros e câmbio do Yahoo Finance abrem no gráfico de preço pela aba **Yahoo** da lista de moedas (ou pelo seletor do título), com histórico longo, moeda nativa, só as 9 velas do Yahoo, tudo que é de conta, futuros ou cripto desligado com o motivo e a última vela atualizada a cada 60 s com o pregão aberto. Alertas de preço (sobe até, cai até, cruza) também valem para esses ativos, lidos pelo server a cada minuto com o pregão aberto (E6). Como funciona no dia a dia: [ativos-yahoo.md](../funcionalidades/grafico-de-preco/ativos-yahoo.md). **Pendências, sem código:** conferir num dia de pregão a MSTR em 1m contra outra fonte, o atraso da B3 e um alerta de preço da MSTR disparando de verdade (ver "Riscos"; E5, E6 e E7 foram feitas no feriado de 25/12). **Próximo passo:** nenhuma etapa planejada; só essa conferência num pregão. Quem executa é sempre um agente: a cada progresso, atualize esta spec (checklist, histórico, "Situação", `status`/`etapa-atual`) e a memória do projeto.

## Objetivo

Abrir no gráfico de preço ativos que não estão na Binance, começando pela **MSTR** (Strategy, antiga MicroStrategy), com **histórico longo** (a MSTR tem velas diárias desde 1998). O mesmo caminho serve para:

- ações dos EUA (`MSTR`, `COIN`, `TSLA`) e do Brasil (`PETR4.SA`);
- ETFs (`SPY`, `GLD`, `BOVA11.SA`);
- índices (`^GSPC`, `^BVSP`);
- commodities, via contratos futuros (`GC=F` ouro, `CL=F` petróleo);
- câmbio (`USDBRL=X`, `EURUSD=X`).

A lista de moedas ao lado do gráfico ganha duas abas no topo, **Binance Spot** e **Yahoo**. Na aba Yahoo, quem usa procura o ativo no "+", adiciona e abre o gráfico com velas, médias móveis, Bollinger, RSI, MACD, desenhos, régua, replay e templates, como já faz com as criptos.

**Fora do escopo:**

- Saldo, P&L, preço médio, ordens e negociação desses ativos: o app só tem a conta da Binance.
- Painéis e camadas que só existem para cripto: open interest, funding, long/short, liquidações, mapa de liquidação, Fear & Greed (cripto), custo de mineração.
- Tempo real "de verdade" (WebSocket). Na E5 há atualização periódica.
- Alertas para esses ativos: ficaram como etapa opcional (E6), fora da primeira entrega; feita depois, só de preço (indicador e ordem executada continuam só para a Binance).

## Decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Fonte dos dados | **Yahoo Finance** (endpoints públicos `query1.finance.yahoo.com`) | Decidido com a pessoa em 24/12/2026. Ponto decisivo: o **histórico**. Os perpétuos TradFi da Binance (`MSTRUSDT` na fapi) só existem desde 09/02/2026; o Yahoo tem a MSTR desde 1998, e muito mais ativos (ações do Brasil, índices, câmbio, futuros) |
| Onde o Yahoo é chamado | **Só no server**, por um cliente novo `yahooGet` (`server/yahoo/client.js`) com `createRateLimiter`, como os outros clientes | Regra 4 do AGENTS.md: toda API externa passa por um cliente com limitador; o navegador nunca chama fora |
| Rota das velas | A mesma `GET /price-chart/:asset`, que despacha para o Yahoo quando o id é de ativo Yahoo | Toda vela do front passa por `getKlines` → `fetchKlines` → `/price-chart/:asset` (gráfico, sinais, replay, volatilidade, DCA, histórico antigo). Mantendo a rota e o formato dos pontos, quase todo o gráfico funciona sem mudança |
| Identidade do ativo | Id com prefixo, **`Y:<símbolo>`** (ex.: `Y:MSTR`, `Y:PETR4.SA`, `Y:^GSPC`) | Evita colisão com moedas da Binance (ex.: um ticker de ação igual ao de uma cripto) em tudo que é guardado por moeda: desenhos, caches, watchlist, templates. O `:` nunca aparece em moeda da Binance |
| Moeda de cotação | A **moeda nativa** do ativo, que vem no `meta.currency` do Yahoo (MSTR em USD, PETR4 em BRL) | É o preço que se vê em qualquer corretora. Converter para USDT misturaria a variação do câmbio no gráfico |
| Tamanhos de vela | Só os que o Yahoo dá prontos: **1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M**. Os demais ficam ocultos para ativos Yahoo | Montar velas de 6h, 8h ou 12h num pregão de 6,5h não tem leitura útil. 3m, 2h e 3d dá para montar depois, se fizer falta |
| Cripto no Yahoo (`BTC-USD`) | Fora da busca | A Binance já cobre, com tempo real e dados de futuros |
| Lista de moedas | Duas abas no topo da lista: **Binance Spot** e **Yahoo**. Cada aba tem a sua lista, com o mesmo funcionamento da atual: pesquisa na lista, "+" para buscar e adicionar, remover, ordem salva, cor de indicação | Pedido da pessoa em 24/12/2026: separar o que é da Binance do que é do Yahoo |
| Atualização da última vela | A cada 60 s, só com o pregão aberto e a aba visível (E5) | Sugestão aceita em 24/12/2026 |
| Alertas para ativos Yahoo | Depois da primeira entrega (E6, opcional) | Sugestão aceita em 24/12/2026 |
| Alertas na E6 | **Só de preço**, com as **velas de 1 min** lidas a cada 60 s pela cauda do gráfico (não a cotação do spark), **só com o pregão aberto** (`yahooRefreshDue`); indicador e ordem executada continuam só para a Binance | Pedido da pessoa em 25/12/2026 (alertas de preço, polling de 60 s pelo `yahooGet` com cache, só com o pregão aberto). As velas de 1 min mantêm as regras dos alertas (pavios, recuperação) e a cauda é dividida com o gráfico |
| Aba da lista ao carregar a página | Fica a **aba salva** (`priceChartWatchlistTab`), mesmo que a moeda aberta seja da outra; abrir um ativo depois (lista, seletor, `openPriceChart`) ou aplicar um layout com 📌 seleciona a aba dele | Decidido na E4 (25/12/2026): seguir a moeda aberta também no carregamento desfaria a aba escolhida a cada recarga, contra o critério "a aba ativa continua" |
| Execução | Sempre por um agente, uma etapa por vez. A cada progresso, a spec **e** a memória do projeto são atualizadas para o próximo agente | Pedido da pessoa em 24/12/2026 (virou regra do padrão de specs) |

## Perguntas em aberto

Nenhuma. As cinco perguntas iniciais (prefixo `Y:`, moeda nativa, só velas nativas, atualização a cada 60 s, alertas depois) foram respondidas em 24/12/2026 com "as sugestões servem" e estão na tabela de decisões.

## Achados da investigação (24/12/2026)

Testes feitos com `curl` direto nos endpoints, nesta data. Os limites não são documentados pelo Yahoo e podem mudar sem aviso.

### Endpoints

| Endpoint | Para quê | Resultado do teste |
|---|---|---|
| `GET /v8/finance/chart/{símbolo}?interval=…&period1=…&period2=…` | Velas OHLCV + `meta` | ✅ sem chave, sem cookie |
| `GET /v1/finance/search?q=…&quotesCount=…&newsCount=0` | Busca por nome ou ticker | ✅ "MSTR" → MSTR (EQUITY) e ETFs da MSTR; "petrobras" → PBR, PETR4.SA…; "gold" → GC=F, GLD; "ibovespa" → ^BVSP. Não acha nome antigo ("micro strategy" → 0 resultados; "strategy" acha) |
| `GET /v7/finance/spark?symbols=A,B,C&range=1d&interval=1d` | Cotação de vários de uma vez (watchlist) | ✅ traz `meta.regularMarketPrice` e `chartPreviousClose` de cada símbolo |
| `GET /v7/finance/quote?symbols=…` | Cotação detalhada | ❌ **401 Unauthorized** (exige cookie + "crumb"). Não usar |

- **User-Agent é obrigatório:** sem ele, a resposta é `429 Too Many Requests` ("Edge: Too Many Requests"). Com `User-Agent: Mozilla/5.0` funciona.
- **Rajada:** 40 requisições seguidas ao `/chart` voltaram todas 200. O limite real é desconhecido; vamos usar um teto conservador.
- Erro de período inválido vem como **HTTP 422**, com `chart.error.description` explicando, por exemplo: "1h data not available… The requested range must be within the last 730 days."

### Histórico disponível por tamanho de vela

| Vela | Retenção | Limite por requisição | Observação |
|---|---|---|---|
| 1m | últimos **30 dias** | **8 dias** | o app usa 29 dias em fatias de 7: 5 requisições (~7.400 velas da MSTR) |
| 5m, 15m, 30m | últimos **60 dias** | a janela inteira | 60 dias exatos dão 422: usar 59 |
| 1h (`60m`), 4h | últimos **730 dias** | a janela inteira | 1h em 2 anos = ~3.500 velas numa resposta |
| 1d, 1wk, 1mo | **tudo** (MSTR desde 11/06/1998) | a janela inteira | 1d da MSTR inteira = 7.180 velas numa resposta |

- ⚠️ **`range=max&interval=1d` devolve velas mensais** (`dataGranularity: 1mo`, 343 velas). Para o histórico inteiro, usar `period1`/`period2`, que respeitam o intervalo.
- ⚠️ **`period1=0` corta em 1970:** o ^GSPC tem velas desde 1927, mas com `period1=0` só vêm as de 1970 em diante (14.368 contra 24.864). O app usa `period1=-2208988800` (01/01/1900, `HISTORY_START`). Período negativo é aceito.
- 4h é aceito (`interval=4h`), embora não esteja na lista "oficial" de intervalos.

### Formato e particularidades dos dados

- **Vela diária em andamento sem fechamento:** durante (e logo depois) do pregão, a última vela do 1d vem com `close`/`high`/`low` nulos e só `open` e `volume`. `chartToPoints` completa essa última com `meta.regularMarketPrice`.
- **Última vela intraday nem sempre bate entre tamanhos de vela:** no pregão curto de 24/12/2026, o fechamento do 1m era 65,90 e o do 1h, 64,70. É o Yahoo consolidando; a cauda recente (E1) se atualiza a cada 60 s.
- **Ativo inexistente:** HTTP 404 com "No data found, symbol may be delisted".
- Velas paralelas: `timestamp[]` (segundos) e `indicators.quote[0].{open,high,low,close,volume}[]`. **Há `null` no meio** (ex.: 1 nulo nas diárias da MSTR, 29 em 5 dias de `USDBRL=X` em 1h). Linhas com `null` precisam sair.
- **Splits já vêm ajustados** no OHLC: a MSTR fez split 10:1 em 08/08/2024, e julho de 2024 aparece a ~136, não a ~1.360. Dividendos não são ajustados no OHLC (`adjclose` à parte); para o gráfico, isso é o correto.
- **Vela diária com horário de abertura do pregão**, não meia-noite: MSTR às 14:30 UTC, PETR4 às 13:00 UTC. Semanal e mensal às 04:00/03:00 UTC (meia-noite no fuso da bolsa). A Binance usa 00:00 UTC.
- ⚠️ **Vela duplicada no fim do 1wk/1mo:** o Yahoo acrescenta uma vela "agora" (ex.: `2026-12-23T21:05`) além da vela da semana/mês corrente (`2026-12-21T03:00`), com o mesmo fechamento. Precisa ser fundida na vela do período.
- **Volume em quantidade de ações**, não em dinheiro. A Binance dá volume em USDT (`klineRowToPoint` usa `k[7]`). Índices (`^BVSP`) e câmbio (`EURUSD=X`) vêm com **volume 0**.
- **Sem "taker buy volume":** o CVD/Delta não tem como ser calculado.
- `meta` traz: `currency`, `instrumentType` (EQUITY, ETF, INDEX, FUTURE, CURRENCY, CRYPTOCURRENCY), `exchangeTimezoneName`, `firstTradeDate`, `regularMarketPrice`, `chartPreviousClose`, `currentTradingPeriod` (pre/regular/post com início e fim), `longName`/`shortName`, `priceHint` (casas decimais).
- `includePrePost=true` inclui pré e pós-mercado (muitas velas com volume 0).
- Lacunas: fins de semana, feriados e noites não têm velas. O Lightweight Charts posiciona por índice, então o gráfico não mostra buracos.

### Achados da E1 (24/12/2026, contra o Yahoo de verdade)

- ⚠️ **1wk/1mo com `period1` no meio do período devolvem só a vela de hoje** (ex.: 1mo de 14/12 a 24/12 → uma vela com a abertura de hoje), não a do período inteiro. Uma cauda curta direto em 1wk/1mo estragaria a vela corrente; por isso ela sai das diárias.
- ⚠️ **Última vela intraday fora da grade:** com o mercado aberto, o Yahoo marca a última com o horário de agora (USDBRL=X 15m: 00:35:41); com o pregão de hoje já encerrado, marca o último trecho com o horário do fim (MSTR/^GSPC em 24/12, fim às 18:00: vela de 4h às 18:00, "dentro" da das 14:30; no 1h, a das 17:30 vem vazia e o trecho dela vem às 18:00). `chartToPoints` devolve essa última vela à vela da grade (`sessionEndSlot`, `gridSlot`). Os dias anteriores não têm isso.
- **Velas antes de 1970 têm `time` negativo** (^GSPC 1d e 1w desde 1927). A rota recusava `before <= 0` e a paginação voltava para a página mais recente em laço; agora aceita negativo para id Yahoo.
- O 1mo do ^GSPC começa em 1985 (o 1d vai a 1927): é o que o Yahoo tem.
- Futuros e câmbio negociam quase 24 h: o 1m do GC=F tem ~25.600 velas em 29 dias (26 páginas) e o do USDBRL=X, ~13.400.
- Varrer 5 ativos × 7 velas seguidos estoura o teto local de 60 requisições por minuto (o 1m custa 6). Em uso normal (um ativo aberto) não chega perto.

### Achados da E2 (25/12/2026, no Chrome contra o Yahoo de verdade)

- ✅ **O Lightweight Charts 5.0.8 aceita `time` negativo:** `timestampConverter` só confere se é número; testado no Chrome headless com 20.000 velas desde 1927 (eixo mostra "1928", `timeToCoordinate` e `update` normais) e no app com o ^GSPC semanal até 30/12/1927 (17,66). Nada no front testa `time > 0`; nenhum corte antes de 1970 foi preciso.
- **Período "Tudo" começa em `fromMs = 0`** (`rangeWindow`): num índice com velas antes de 1970, a primeira carga para no limite de velas ou em 1970, e o resto vem arrastando. Aceitável; não mudado.
- **Ainda pedindo dados com id `Y:` (E3):** ao abrir a MSTR saem `/orders/Y:MSTR` (ordens abertas), `/futures-data/Y:MSTR` (sinais e painéis), `/liquidations/Y:MSTR` (1d e 1h: sinais e liquidações por hora), todas com 400 e sem erro de JavaScript. A boleta (`CHART_ASSET_CHANGED`) também recebe o id.
- **Também para a E3:** a contagem regressiva da vela aparece no ativo do Yahoo (conta até 00:00 UTC, não o pregão); a legenda do painel de volume mostra o total em notação de cripto (ex.: "113109,3B" no ^GSPC, volume em dinheiro); o painel de Fear & Greed (cripto) continua ligado.
- **Registro de metadados fora dos layouts:** `priceChartYahooMeta` começa com `priceChart` e entraria nos layouts pela captura por prefixo (marcando o layout como modificado a cada ativo novo). Foi para `EXCLUDED_KEYS` (`chartTemplates.js`).
- **Ciclo de importação a evitar:** `yahooAsset.js` não pode importar `timeframe.js` (`timeframe.js` → `chartData.js` → `chartQuote.js` → `yahooAsset.js`); a duração das velas para a "mais próxima" fica numa tabela própria, e um teste confere que toda vela de `INTERVAL_MS` tem correspondente.

### Achados da E3 (25/12/2026, no Chrome contra o Yahoo de verdade)

- **A boleta já estava protegida:** `ticketAssetFor("Y:MSTR")` devolve `null` (a regex não aceita `:`), então a boleta ficava no par anterior, como no USDT/BRL. Só a mensagem mudou.
- **`loadMyOrders` não leva o id:** é a lista de todas as ordens executadas da conta. Mesmo assim, num ativo do Yahoo nem ela é pedida (`reloadMyOrders` volta logo).
- **Replay:** `loadReplayPosition` pedia `/position-history/Y:MSTR`; e, sem nada no lugar, `r.position` ficaria com a posição da moeda anterior (e desenharia o médio dela). Agora marca `{ steps: [] }`.
- **Sinais em velas de pregão:** tendência, MACD, RSI, divergência e esticagem usam `lastClosedIndex` (vela fechada = `time + 1 dia ≤ agora`), que vale para as velas diárias do Yahoo (00:00 UTC da data da bolsa); as médias de 50/200 ficam em pregões, a convenção das ações. O semanal do Yahoo começa na segunda, como o da Binance. O placar fica com 3 famílias disponíveis ("de 3 disponíveis") em vez de 5, o que deixa a região mais exigente; aceitável e documentado em `docs/sinais/README.md`.
- **^BVSP veio com volume** no Yahoo (o achado de 24/12 dizia 0); o câmbio (`USDBRL=X`) vem com 0 em tudo e cai no "este ativo não tem volume". A regra é por dado (`hasVolume`), não por tipo.
- **Variação do topo:** a resposta das velas não traz o fechamento anterior de forma confiável (`chartPreviousClose` depende do período pedido), então `yahooChange` usa as próprias velas: a anterior no 1d/1w/1M, ou a última de um dia (UTC) anterior nas intraday.

### Achados da E4 (25/12/2026, contra o Yahoo de verdade)

- ⚠️ **O `/v7/finance/spark` aceita no máximo 20 símbolos por requisição** (21+ dá 400 "Number of symbols needs to be less than or equal to 20"). `/yahoo/quotes` divide os até 50 ids em grupos de 20 (`SPARK_MAX_SYMBOLS`), cada grupo em cache por 60 s. Símbolo inexistente some da resposta; sozinho, 404.
- ⚠️ **A busca não acha o próprio ticker de câmbio:** "USDBRL=X" → nada (o canônico é `BRL=X`; "USDBRL" acha `BRL=X` e um derivativo cripto). Termo com forma de ticker que a busca não trouxe é conferido no spark (`tickerResult`) e entra em primeiro, se existir e não for cripto. O chart aceita `USDBRL=X` normalmente.
- **`chartPreviousClose` no spark (`range=1d`) às vezes repete o preço de agora** (GC=F: 3646,7 e 3646,7), dando 0%. A variação vem de `regularMarketChangePercent` (bate com o "+7,31%" da MSTR no painel de informações); o cálculo pelo fechamento anterior só entra sem ela.
- A busca traz `longname`/`shortname`, `quoteType`, `exchDisp`, mas **não a moeda**: a moeda chega com a primeira cotação (spark `meta.currency`) e vai para o registro. Até lá a linha mostra USD (padrão) e é refeita quando a moeda muda (a chave da linha inclui a moeda).
- Tipos na busca: EQUITY, ETF, INDEX, FUTURE, CURRENCY, MUTUALFUND ficam; CRYPTOCURRENCY, OPTION e outros saem.
- Verificação no Chrome headless: matar o Chrome logo depois de gravar no `localStorage` pode perder a gravação (ele grava em disco com atraso). Feche com `Browser.close` antes de reabrir o mesmo perfil.

### Achados da E5 (25/12/2026, contra o Yahoo de verdade)

- ⚠️ **`currentTradingPeriod` fica no último pregão até o próximo começar:** às 03:54 UTC de 25/12 (feriado nos EUA), a MSTR e o GC=F ainda traziam o pregão de 24/12 (14:30–18:00) e a PETR4.SA o de 23/12. Uma página aberta de um dia para o outro nunca saberia do pregão novo só olhando a `session`. Por isso, com o pregão encerrado, `yahooRefreshDue` confere no **horário dele nos dias seguintes**, a cada 15 min (`YAHOO_PROBE_MS`); fora desse horário, nenhum pedido.
- **Câmbio tem "pregão" de quase 24 h** (`USDBRL=X`: 00:00–23:59 UTC de 25/12, mesmo no Natal): conta como aberto o dia todo, e a recarga roda a cada minuto mesmo com o preço parado (o último negócio era das 00:35). A recarga sem mudança não redesenha nada (`mergeLatestPage` devolve o mesmo array).
- **A vela final do pregão** é buscada um minuto depois do fim: antes disso, a cauda do server (60 s) ainda seria a do pregão aberto.

### Achados da E6 (25/12/2026)

- **O motor de alertas já tinha o caminho certo para polling:** `catchUp` (a recuperação de buraco) lê as velas desde a última conferida e avalia todas com as regras de sempre. Ler o Yahoo é chamar o mesmo `catchUp` a cada minuto (`pollPrices`), com o mercado fora do stream (`market.polled`).
- **A cauda de 1 min do gráfico (5 dias, 60 s) serve aos alertas** (`yahooRecentCandles`): um alerta num ativo com o gráfico aberto não custa requisição a mais. Só um buraco de mais de 4 dias (server desligado) pagina a série inteira de 1 min (`buildYahooChart`, 5 requisições, 15 min de cache).
- **O pregão no server sai da mesma `session` das velas** (`chartMeta` → `meta.session`), e a regra do gráfico (`yahooRefreshDue`, em `public/`) foi reaproveitada no server, como `model.js` já faz com `core/format.js`.
- **A moeda vai no `market` do alerta** (`quote`, de quando foi ligado): `describeAlert` e `priceEventText` escrevem "MSTR/USD" e "PETR4.SA/BRL". O `state()` agora passa o `market` para o `describeAlert`, mas continua sem devolvê-lo à página.
- Contra o Yahoo de verdade (feriado, mercados fechados): `POST /alerts` com `Y:MSTR` e `Y:PETR4.SA` ligou com a última vela de 1 min do pregão anterior (`position` certa: MSTR abaixo de 500, PETR4 acima de 10); `Y:ZZZZQQ` → `502` "Ativo não encontrado no Yahoo Finance"; indicador com `Y:MSTR` → `400`.

### O que no app já está pronto para isso

- **Um único funil de velas no front:** `getKlines` (`chartData.js`) → `fetchKlines` (`api/binance.js`) → `GET /price-chart/:asset`. Usam esse funil o gráfico (`loadChart`, `loadOlder`), os sinais (`signalsPanel.js`), o replay (`fetchReplay`), a volatilidade (`loadVolatility`), o DCA (`loadDca`) e as liquidações por hora (`loadLiqHourly`).
- **Paginação:** o front pede páginas de `KLINES_PAGE` = 1000 velas com `before`, e entende **página com menos de 1000 = começo do histórico** (`reachedStart`).
- **Ponto do gráfico:** `{ time (ms), open, high, low, close, volume, buyVolume }` (`klineRowToPoint`, `server/lib/klines.js`).
- **Validação:** `validAsset` (`routes.js`) e `CHART_ASSET` (`watchlistStore.js`) só aceitam `^[A-Z0-9]{1,20}$`. Um id `Y:…` é recusado (400) em todas as rotas de conta e de futuros, o que é desejável. A rota de velas e a watchlist precisam aceitá-lo.
- **Tempo real:** `/live?chart=…` e `?watch=…` filtram pelo mesmo padrão, então um id `Y:…` seria ignorado sem erro. Mesmo assim, o front não deve pedi-lo.
- **A cotação do gráfico** é decidida por `quoteOf(asset)` (`chartQuote.js`): `USDT`, ou `BRL` para o USDT. É usada no título (`pairLabel`), na watchlist, no seletor, no tooltip da vela (`createChart.js`), no painel de informações e nos desenhos (`orderAvgText`).
- **Disponibilidade por camada** já existe para casos parecidos (ex.: `updateMiningAvailability`: "só no BTC"). Esse é o padrão para desligar camadas em ativo Yahoo.

## Plano técnico

### Server

1. **`server/yahoo/client.js`:** `yahooGet(pathAndQuery)`, no molde de `alternativeGet`.
   - Base `https://query1.finance.yahoo.com`, cabeçalho `User-Agent`.
   - `createRateLimiter({ name: "Yahoo Finance", maxRequests: 60, windowMs: 60000 })`.
   - Timeout.
   - Erro claro: 422 vira "período indisponível no Yahoo" com a descrição dele; 429 vira um `RateLimitError` com espera; outros viram "Yahoo Finance respondeu N".
2. **`server/lib/yahoo.js`:** funções puras, com testes.
   - `parseYahooId("Y:MSTR") → "MSTR"` | null, e `isYahooId`. Formato aceito: `^Y:[A-Z0-9.^=\-]{1,20}$`, em maiúsculas.
   - `YAHOO_INTERVALS`: vela do app → `{ yahoo: "60m", retentionDays, maxSpanDays }`.
   - `chartToPoints(result, interval)`:
     - tira as linhas com `null`;
     - normaliza 1d/1w/1M para **00:00 UTC da data da bolsa** (pelo `gmtoffset`/fuso);
     - funde a vela duplicada do fim;
     - volume = ações × preço de fechamento (volume em dinheiro, na moeda do ativo);
     - `buyVolume: null`.
   - `pageOf(points, before, limit)`: as `limit` velas mais recentes que terminam antes de `before`.
3. **`server/services/yahooChart.js`:** `buildYahooChart(id, { interval, limit, before })`. *(Como ficou na E1.)*
   - **Série inteira por (símbolo, vela)**, cortada em páginas no server (`pageOf`):
     - histórico: 1d/1w/1M numa requisição desde 1900 (`HISTORY_START`), em cache por **1 h**; intraday, a janela de retenção inteira (`chartWindows`: 1h/4h 729 dias numa requisição; 5m/15m/30m 59 dias; 1m 5 requisições de até 7 dias), em cache por **15 min**;
     - "cauda" recente, em cache por **60 s**, fundida por cima (`joinTail`): no intraday, os últimos 5 dias na mesma vela; em 1d/1w/1M, **70 dias de velas diárias** (uma busca só, dividida pelas três), das quais saem a semana e o mês correntes (`aggregateDaily`). Em 1w/1M só substituem a partir do período da última vela do histórico, e nunca a primeira montada (pode estar incompleta).
   - Assim, a paginação do front (páginas de 1000 com `before`) funciona sem mudar: quando acaba a série, a página vem com menos de 1000 e o front marca o começo.
   - Resposta no formato de `buildPriceChart`, mais `{ source: "yahoo", quote: meta.currency, name, instrumentType, timezone, priceHint }`.
4. **`buildPriceChart`** (`priceChart.js`) despacha para `buildYahooChart` quando `isYahooId(asset)`.
   - A rota `/price-chart/:asset` troca `validAsset` por um `validChartAsset` que aceita os dois formatos.
   - O intervalo pedido tem de estar em `YAHOO_INTERVALS`; senão, 400 "Tamanho de vela indisponível para este ativo".
5. **`server/services/yahooMarket.js`** (E4):
   - `searchYahoo(q)`: `/v1/finance/search`, filtrando os tipos aceitos e devolvendo `{ id, symbol, name, type, exchange }`; cache de 10 min por termo.
   - `yahooQuotes(ids)`: `/v7/finance/spark` com até 50 símbolos, devolvendo `{ id: { price, change24hPct, currency } }`; cache de 60 s.
   - Rotas `GET /yahoo/search?q=` e `GET /yahoo/quotes?ids=`.

### Front

1. **`public/components/price-chart/yahooAsset.js`:** funções puras, com testes.
   - `isYahooAsset(id)`, `yahooSymbol(id)`, `assetLabel(id)` (sem o prefixo).
   - Registro de metadados por id (`currency`, `name`, `type`), alimentado pela busca e pela resposta das velas, e guardado em `localStorage` (`priceChartYahooMeta`), para a watchlist mostrar "PETR4 · BRL" antes de abrir.
   - `YAHOO_CHART_INTERVALS`.
2. **`chartQuote.js`:** `quoteOf(id)` devolve a moeda do registro (padrão USD) para ativo Yahoo. `pairLabel` mostra "MSTR / USD".
3. **`PriceChartPanel.js`:**
   - Um `isYahooAsset(view.asset)` decide a disponibilidade das camadas e painéis que dependem da conta ou de cripto (lista na E3), no padrão de `updateMiningAvailability`.
   - Esconde os tamanhos de vela fora de `YAHOO_CHART_INTERVALS` e troca para o mais próximo se a vela salva não existir.
   - Não chama `setLiveChart` para ativo Yahoo.
   - Não carrega ordens, histórico nem trades.
4. **Watchlist, busca e seletor** (`watchlistStore.js`, `watchlistSearch.js`, `watchlist.js`, `assetPicker.js`, `PriceChartPanel.html`):
   - **duas abas no topo da lista: "Binance Spot" e "Yahoo".** A aba Binance Spot é a lista de hoje, sem mudança. A aba Yahoo tem o mesmo funcionamento: "Pesquisar na lista…", "+" para buscar e adicionar, remover, arrastar para ordenar, cor de indicação, cabeçalho Símbolo/Preço/Var%;
   - o "+" da aba Yahoo busca no Yahoo (`/yahoo/search`, com debounce); o da aba Binance continua no catálogo da Binance;
   - **armazenamento:** os ids Yahoo adicionados ficam num campo novo `yahoo: [id]` dentro de `priceChartWatchlistAssets` (assim entram nos layouts sem mudar `chartTemplates.js`), com limite próprio de 50. A ordem e as cores usam as chaves de hoje (`priceChartWatchlistOrder`, `priceChartWatchlistColors`), já que os ids `Y:` não colidem. A aba ativa fica em `priceChartWatchlistTab` (`"binance"` | `"yahoo"`);
   - abrir um ativo (pelo seletor do título, por um layout, ao subir) seleciona a aba dele;
   - o seletor do título lista as duas listas, em grupos (Binance Spot, Yahoo);
   - a cotação das linhas Yahoo vem de `/yahoo/quotes` (a cada 60 s com a aba visível), nunca do `/live`.

## Etapas

Cada etapa termina num commit que deixa o app funcionando (regra 9), com testes e docs da etapa no mesmo commit.

### E0. Cliente e conversão (server, sem rota nova)

Objetivo: o server já sabe buscar e converter velas do Yahoo, com testes.

- [x] `server/yahoo/client.js` (`yahooGet`, limitador de 60/min, User-Agent, timeout de 15 s, erros 422/404/rede em PT-BR; 429 pelo `limitedFetch`)
- [x] `server/lib/yahoo.js`: `parseYahooId`, `isYahooId`, `yahooId`, `YAHOO_INTERVALS`, `HISTORY_START`, `chartWindows`, `chartPath`, `chartToPoints`, `chartMeta`, `mergeSeries`, `pageOf`, `chartErrorMessage`
- [x] `test/server/yahoo.test.js` com respostas reais gravadas (pequenas), cobrindo:
  - `null` no meio;
  - vela duplicada no fim do 1wk/1mo;
  - normalização de 1d em NY e em São Paulo;
  - volume 0 em índice;
  - split já ajustado;
  - id inválido (`Y:`, `Y:../x`, minúsculas, mais de 20 caracteres)
- [x] Docs: `integracoes-externas.md` (Yahoo: endpoints, limites conhecidos, User-Agent, riscos), `arquitetura/server.md`, AGENTS.md e cobertura (`node docs/verificar-cobertura.mjs`)

Como verificar: `npm test`; um script descartável que chama `yahooGet` para a MSTR.

**Concluída em 24/12/2026.** Para a E1: `chartWindows(interval, agora)` dá as janelas da série inteira; para cada uma, `yahooGet(chartPath(símbolo, interval, janela))` → `chartToPoints(result, interval)` → `mergeSeries`. O `meta` sai de `chartMeta(result)`. O id da rota vira símbolo com `parseYahooId`.

### E1. Velas do Yahoo na rota do gráfico

Objetivo: `GET /price-chart/Y%3AMSTR?interval=1d&limit=1000` devolve as velas, com paginação por `before`.

- [x] `server/services/yahooChart.js` com série inteira + cauda recente em cache (`cached`), como no plano técnico
- [x] `buildPriceChart` despacha para o Yahoo; `validChartAsset` na rota; 400 para vela não suportada
- [x] Resposta com `source`, `quote` (moeda), `name`, `instrumentType`, `timezone`, `priceHint` (e `session`, para a E5)
- [x] Testes do serviço (`test/server/yahooChart.test.js`: série inteira + cauda, paginação com `before` até o começo, 1w montado das diárias, 1m em 5 janelas, erros); `pageOf` já tem testes desde a E0
- [x] Docs: `api.md` (rota `/price-chart` aceita id Yahoo), `cache.md` (TTLs novos), `velas-e-timeframe.md`, `integracoes-externas.md`, `arquitetura/server.md`
- [x] Extra (achado na verificação): `before` negativo aceito para id Yahoo (velas antes de 1970); última vela intraday fora da grade volta para a vela da grade (`chartToPoints`); `aggregateDaily` em `server/lib/yahoo.js`

Como verificar: `curl` local nas velas 1d, 1w, 1M, 1h, 4h, 15m e 1m da MSTR, PETR4.SA, ^GSPC, GC=F e USDBRL=X; paginar com `before` até o começo e conferir que a última página vem com menos de 1000.

**Concluída em 24/12/2026.** Para a E2: a resposta de `fetchKlines("Y:MSTR", vela)` já traz `quote` (moeda), `name`, `instrumentType`, `timezone`, `priceHint` e `session`, que alimentam o registro de metadados (`priceChartYahooMeta`). O id na URL vai com `encodeURIComponent` (`fetchKlines` já faz). Vela fora de `YAHOO_INTERVALS` dá 400, então o menu de velas precisa esconder as outras antes de pedir.

### E2. Abrir o gráfico de um ativo Yahoo (front mínimo)

Objetivo: `openPriceChart("Y:MSTR")` (pelo console, ainda sem busca) mostra o gráfico com velas, médias, Bollinger, RSI, MACD, desenhos e régua.

- [x] `yahooAsset.js` + testes (`isYahooAsset`, `yahooSymbol`, `assetLabel`, `nearestYahooInterval`, registro de metadados com `try/catch`: `parseYahooMeta`, `withYahooMeta`, `rememberYahooMeta`, `yahooCurrency`)
- [x] `quoteOf`/`pairLabel` cientes do ativo Yahoo; título "MSTR / USD" (refeito se a moeda da resposta for outra)
- [x] Menu de velas: só `YAHOO_CHART_INTERVALS` (`updateIntervalAvailability`, também nos Favoritos); vela salva indisponível → a mais próxima (`fitIntervalToAsset` no começo do `loadChart`)
- [x] Nada de `setLiveChart` para ativo Yahoo (`setLiveChart(null, …)`)
- [x] Docs: `armazenamento-local.md` (`priceChartYahooMeta`), `velas-e-timeframe.md`, `templates.md`, `watchlist-e-seletor.md`, `tempo-real.md`, README do gráfico
- [x] Extra: `time` negativo conferido no Lightweight Charts (aceita); `priceChartYahooMeta` em `EXCLUDED_KEYS` dos layouts

Como verificar (`npm run dev`):

- abrir pelo console;
- trocar de vela e arrastar para o passado até 1998 no 1d;
- conferir que desenhos salvos na MSTR não aparecem em outra moeda;
- conferir que o console não mostra erros.

**Concluída em 25/12/2026.** Para a E3: `isYahooAsset(view.asset)` (de `yahooAsset.js`) é o teste para desligar cada camada. Os pedidos que hoje saem com id `Y:` estão em "Achados da E2". `openPriceChart` chama, sem filtro, `loadVolatility`, `loadDca`, `loadLiquidation`, `setHistoryAsset`/`setTradesAsset`, `loadSignals`, `reloadMyOrders` e `reloadOpenOrders`, e emite `CHART_ASSET_CHANGED` (boleta).

### E3. Desligar o que não se aplica

Objetivo: nenhuma parte do gráfico tenta buscar dado de conta ou de cripto para um ativo Yahoo, e cada controle desligado diz por quê ("Só para moedas da Binance").

- [x] Camadas e painéis: preço médio e linhas de ordem (`updateAvgAvailability`, `updateOrdersAvailability`), preços médios projetados e simulador de compra (`updateProjectedAvailability`, `updateSimAvailability`), DCA, mapa de liquidação, painéis de futuros OI/long-short/funding (`updateFuturesAvailability`), CVD (sem `buyVolume`), liquidações reais (`updateLiquidationsAvailability`), Fear & Greed (`updateFearGreedAvailability`), custo de mineração (já é "só no BTC"). Todos por `lockChip` (`binanceOnly.js`), chamados juntos em `updateAssetAvailability()`; as cargas voltam logo para id `Y:`
- [x] Painel de informações (`renderInfo` → `yahooInfoHtml`): preço, variação (`yahooChange`: no dia / na semana / no mês) e fonte "Yahoo Finance"; sem posição/P&L
- [x] Abas abaixo do gráfico (ordens abertas, histórico, trades): o motivo (`binanceOnlyReason`) em vez de requisição
- [x] Boleta (`OrderTicket.js`, em `CHART_ASSET_CHANGED`): "Ativo fora da Binance: MSTR (Yahoo Finance) não é negociável. A boleta continua em …/USDT." (`ticketAssetFor` já devolvia `null` para id `Y:`: nenhum `/trading/*` saía)
- [x] Alertas (`alertsMenu.js`): criar alerta desligado para ativo Yahoo, com o motivo (`yahooBlocked`); editar/pausar/excluir os existentes continua
- [x] Sinais (`signalsPanel.js`): sem funding, liquidações e Fear & Greed (cripto) para ativo Yahoo (`{ reason: "binance-only" }`, sem pedido); os restantes conferidos em velas de pregão (ver "Achados da E3")
- [x] Volatilidade (`volatility.js`): anualizar com **252 dias de pregão** e contar a faixa em pregões para ativo Yahoo + testes
- [x] Volume: rótulo na moeda do ativo ("Volume (USD)", com "T" nos trilhões); ativo com volume 0 → painel de volume indisponível ("Volume: este ativo não tem volume")
- [x] Docs: cada doc de camada afetada ganha a seção "Ativo do Yahoo Finance", e `decisoes.md` registra o porquê
- [x] Extra: contagem regressiva da vela escondida no ativo do Yahoo (`createChart.js`); replay sem `/position-history` com id `Y:` (`loadReplayPosition`)

Como verificar: abrir a MSTR com todas as camadas ligadas; no DevTools → Rede, nenhuma chamada a `/futures-data`, `/liquidation-map`, `/liquidations`, `/order-history`, `/trade-history`, `/trading/*` com id `Y:`; voltar a uma cripto e tudo volta.

**Concluída em 25/12/2026.** Para a E4: a disponibilidade já segue a moeda aberta (`updateAssetAvailability()` em `openPriceChart`), então abrir um ativo pela lista ou pelo seletor não precisa de mais nada para as camadas. O registro `priceChartYahooMeta` (moeda, nome, tipo) é onde a busca deve gravar o que achar (`rememberYahooMeta`), para a lista mostrar "PETR4 · BRL" antes de abrir. A watchlist ainda recusa id `Y:` (`CHART_ASSET` em `watchlistStore.js`) e as cotações dela vêm do `/live`, que ignora `Y:` sem erro.

### E4. Busca, watchlist e seletor

Objetivo: achar "MSTR" ou "petrobras" no "+" da lista, adicionar, ver a cotação na lista e trocar pelo seletor do título.

- [x] `server/services/yahooMarket.js` + rotas `GET /yahoo/search?q=` e `GET /yahoo/quotes?ids=` (validação: termo de 1 a 40 caracteres, no máximo 50 ids)
- [x] `public/api/binance.js`: `fetchYahooSearch`, `fetchYahooQuotes`
- [x] Abas **Binance Spot** | **Yahoo** no topo da lista (`PriceChartPanel.html` + CSS da lista), com a aba ativa salva em `priceChartWatchlistTab`; a aba Binance Spot fica exatamente como hoje
- [x] `watchlistStore.js`: campo `yahoo: [id]` em `priceChartWatchlistAssets` (regex própria, limite próprio de 50), `withAdded`/`withRemoved` para ids Yahoo; cotações Yahoo no `quotes`
- [x] "Pesquisar na lista…", ordem (arrastar) e cor de indicação funcionando na aba Yahoo, com as chaves de hoje
- [x] Abrir um ativo seleciona a aba dele (seletor do título, lista, layout com 📌); ao carregar a página fica a aba salva (ver decisões)
- [x] `watchlistSearch.js`: na aba Yahoo, o "+" busca no Yahoo com debounce (≥ 300 ms, mínimo 2 caracteres), tipo e bolsa em cada linha, cripto fora; dica "busque pelo ticker" quando não achar
- [x] `watchlist.js` / `assetPicker.js`: rótulo sem prefixo e moeda nativa; o seletor do título mostra as duas listas em grupos e acha pelo símbolo sem prefixo
- [x] Cotações da watchlist Yahoo: atualizar a cada 60 s com a aba visível (sem `/live`)
- [x] Testes: regex/parse da watchlist com ids Yahoo; filtro e montagem dos resultados da busca
- [x] Docs: `api.md`, `watchlist-e-seletor.md`, `armazenamento-local.md` (watchlist aceita `Y:`), `templates.md` (layouts levam ids Yahoo)
- [x] Extra (achado na verificação): spark em grupos de 20; ticker que a busca não acha conferido no spark (`tickerResult`, ex.: USDBRL=X); 📌 do layout mostra o ativo sem prefixo e grava a aba dele; linha refeita quando a moeda chega

Como verificar: trocar entre as abas (a Binance Spot igual a antes); na aba Yahoo, adicionar MSTR, PETR4.SA, ^GSPC, GC=F e USDBRL=X, pôr cor, reordenar e pesquisar na lista; recarregar a página (a lista, a ordem, as cores e a aba ativa continuam); aplicar um layout salvo; remover.

**Concluída em 25/12/2026.** Para a E5: a resposta das velas já traz `session` (`{ startMs, endMs }` do pregão regular de hoje, de `currentTradingPeriod`), que diz se o pregão está aberto; o server guarda a cauda por 60 s (`yahoo:tail:*`), então recarregar a página mais recente a cada 60 s custa no máximo 1 requisição ao Yahoo por minuto. A vela ao vivo das criptos vem de `onLiveCandle` (`CANDLE_UPDATED`); para o Yahoo não há stream: o timer precisa recarregar só a página mais recente (`invalidateLatestKlines` em `chartData.js`) e respeitar o interruptor "Ao vivo", o replay e a aba visível. O timer de 60 s das cotações da lista (`reloadYahooQuotes` em `watchlist.js`) é um bom modelo de "só com a tela visível".

### E5. Atualização periódica da última vela

Objetivo: com o pregão aberto, a última vela do ativo Yahoo aberto se atualiza sozinha.

- [x] Timer no front, a cada 60 s: só com a aba do gráfico visível, fora do replay e com o pregão aberto (`currentTradingPeriod` da resposta); invalida e recarrega só a página mais recente (`invalidateLatestKlines`) — `refreshYahooLatest` (`PriceChartPanel.js`), regras puras em `yahooRefresh.js` (`sessionState`, `yahooRefreshDue`, `mergeLatestPage`) + `test/public/yahooRefresh.test.js` (8 testes)
- [x] Respeita o interruptor "Ao vivo" (desligado → sem timer)
- [x] Docs: `tempo-real.md` (ativos Yahoo: atualização periódica, não stream), `velas-e-timeframe.md`, README do gráfico
- [x] Extra (achado na verificação): com o pregão encerrado, uma última recarga 1 min depois do fim (vela final) e conferência do pregão novo no horário dele nos dias seguintes, a cada 15 min (ver "Achados da E5"); página que não emenda nas carregadas → `resyncLatest`

Como verificar: com o mercado dos EUA aberto, deixar a MSTR em 1m por 3 minutos e comparar com outra fonte; com o mercado fechado, conferir que nenhuma requisição sai.

**Concluída em 25/12/2026.** Para a E7 (e a E6, se for feita): a atualização da vela não depende de nada novo no server (usa a cauda de 60 s da E1). Para a E6, `yahooRefreshDue`/`sessionState` (`yahooRefresh.js`) já dizem se o pregão está aberto a partir da `session` das velas; o motor de alertas, no server, teria de obter a `session` pelo `chartMeta` do Yahoo.

### E6 (opcional, depois da primeira entrega). Alertas de preço para ativos Yahoo

Objetivo: alertas de preço (sobe até, cai até, cruza) num ativo do Yahoo, vigiados pelo server como os das criptos.


- [x] Motor de alertas (`server/alerts/*`): `resolveMarket` sem `resolveChartSymbol` para id Yahoo (`createYahooFeed` em `server/alerts/yahooFeed.js`); preço por *polling* a cada 60 s (`pollPrices`/`POLL_MS` em `engine.js`), das velas de 1 min pela cauda do gráfico (`yahooRecentCandles` → `yahooGet`, cache de 60 s), não do spark (ver decisões); só com o pregão aberto (`pollDue` → `yahooRefreshDue` com a `session` das velas)
- [x] `parseAlertInput` aceita `Y:` só no tipo preço; textos na moeda do ativo ("MSTR/USD"); falha de leitura tentada de novo em 60 s
- [x] Front: "Criar alerta" religado para id `Y:` (`yahooPriceOnly` no lugar de `yahooBlocked` em `alertsMenu.js`), só o tipo Preço, com o aviso (`YAHOO_ALERT_KINDS`, `yahooAlertNote` em `alertForm.js`); link da notificação aceita `?moeda=Y:…` (`core/alertLink.js`)
- [x] Testes: `test/server/yahooFeed.test.js` (5), 2 no `alertEngine.test.js`, 1 no `alertRules.test.js`, 1 no `yahooChart.test.js`, 1 e o link no `test/public/alerts.test.js`
- [x] Docs: `alertas.md`, `ativos-yahoo.md`, `api.md`, `cache.md`, `integracoes-externas.md`, `arquitetura/server.md`, `decisoes.md`, AGENTS.md, `docs/README.md`
- [ ] Num dia de pregão: um alerta de preço da MSTR disparando (pendência sem código, junto com a conferência da E7)

Como verificar: `npm test`; numa instância própria, criar alertas de preço `Y:MSTR`/`Y:PETR4.SA` pelo `POST /alerts` e pela janela (só o tipo Preço com a MSTR aberta); num pregão, um "Cruzar" perto do preço dispara em até ~1 min.

**Concluída em 25/12/2026.**

### E7. Fechamento

- [x] Doc da funcionalidade `docs/funcionalidades/grafico-de-preco/ativos-yahoo.md` (modelo do docs/README.md), apontando para esta spec
- [x] Linha na tabela do AGENTS.md e no docs/README.md
- [x] `node docs/verificar-cobertura.mjs` OK, `npm test` OK
- [x] Esta spec: status `concluída`, histórico final
- [x] Extra: marcas "em construção"/"em andamento" tiradas dos docs (`velas-e-timeframe.md`, `integracoes-externas.md`, README do gráfico, AGENTS.md, `docs/README.md`, `specs/README.md`) e a nota velha "Ainda não desligado (E3)" de `velas-e-timeframe.md` trocada pelo estado atual
- [ ] Num dia de pregão: MSTR em 1m contra outra fonte e atraso da B3 (não deu: 25/12/2026 foi feriado; fica como pendência, sem código)

**Concluída em 25/12/2026.** Para a E6 (se a pessoa pedir): ver o "para a E6" no fim da E5; o motor de alertas está em `server/alerts/*` ([alertas.md](../funcionalidades/grafico-de-preco/alertas.md)) e hoje o front desliga "Criar alerta" para id `Y:` (`yahooBlocked` em `alertsMenu.js`).

## Critérios de aceite

1. A lista de moedas tem as abas **Binance Spot** e **Yahoo**; a Binance Spot funciona como antes. Na aba Yahoo, buscar "MSTR" no "+" mostra a Strategy Inc; adicioná-la e clicar abre o gráfico "MSTR / USD". Pesquisa na lista, remover, ordem e cor funcionam igual às da Binance e ficam salvas.
2. Velas 1d da MSTR desde 1998 ao arrastar para o passado, sem buracos falsos e com o split de 2024 ajustado.
3. 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w e 1M funcionam; as outras velas não aparecem para ativo Yahoo.
4. Médias móveis, Bollinger, RSI, MACD, volume, desenhos, régua, replay, templates e projetor de médias funcionam num ativo Yahoo.
5. Camadas e abas que dependem da conta ou de cripto ficam desligadas com o motivo, e **nenhuma requisição** de conta, futuros ou negociação sai com id Yahoo.
6. PETR4.SA aparece em BRL, ^GSPC sem volume, GC=F e USDBRL=X abrem.
7. Desenhos e caches de um ativo Yahoo nunca se misturam com os de uma moeda da Binance.
8. Yahoo fora do ar ou com limite estourado → mensagem clara no gráfico ("Yahoo Finance indisponível: …"), sem afetar as criptos.
9. `npm test` e `node docs/verificar-cobertura.mjs` passam; docs de referência atualizados.

## Armadilhas

- **`range=max` troca a vela para mensal.** Sempre `period1`/`period2`.
- **Paginação pelo calendário engana:** pedir "1000 velas de 1h" como 1000 horas corridas devolve ~290 velas (pregão de 6,5 h, 5 dias por semana), e o front acharia que chegou ao começo. Por isso, a série inteira é cortada em páginas no server.
- **Retenção do intraday:** 1h/4h até 730 dias, 5m–30m até 60 dias (59 na prática), 1m até 30 dias e 8 por requisição. Pedir além disso dá 422. O replay e o "voltar a uma posição" numa vela intraday antiga ficam sem velas: tratar como começo do histórico, sem erro.
- **Vela duplicada no fim do 1wk/1mo** e **`null`s no meio** das séries.
- **Horário das velas diárias** (abertura do pregão, não 00:00 UTC): sem normalizar, o DCA, os sinais e o eixo de datas desalinham.
- **Volume em ações, não em dinheiro;** índice e câmbio sem volume; sem `buyVolume` (CVD).
- **Cotação nativa:** todo texto que hoje escreve "USDT" fixo (tooltip, painel de informações, volume, `formatUsdShort`) precisa passar por `quoteOf`.
- **Volatilidade e faixa estatística** assumem 365 dias por ano e uma vela por dia corrido. Ação tem ~252 pregões.
- **Datas futuras no eixo e projetor de médias** (`futureTimes`) andam em passos corridos e incluem fins de semana. Aceitável na primeira entrega; registrar em `debitos-tecnicos.md` se incomodar.
- **`time` negativo (velas antes de 1970, E2):** conferir se o Lightweight Charts aceita `time` negativo e se nada no front testa `time > 0` ou usa `before` como booleano (`getKlines` faz `before || ""`, `fetchKlines` faz `before ? …`: só o 0 exato engana). Se o gráfico não aceitar, cortar as velas antes de 1970 no front e registrar a decisão. **Conferido na E2: aceita** (ver "Achados da E2").
- **Dados intraday do Yahoo no fechamento são inconsistentes entre tamanhos de vela** (o fechamento do 4h e do 1h de hoje pode diferir do 1m). Não "corrigir" no app; a cauda se atualiza a cada 60 s.
- **Validação:** o id Yahoo tem `^`, `=`, `.`, `-` e `:`. Vai por `encodeURIComponent` na URL e entra em seletores CSS só entre aspas. Manter a regex fechada (sem aspas, `<`, `>`, espaço) e o limite de 20 caracteres.
- **Rotas de conta e futuros continuam recusando id Yahoo (400).** Isso é desejado: o front não deve chamá-las, e o 400 é a rede de segurança.
- **`getPerpetualFor("MSTR")` acharia o perpétuo TradFi `MSTRUSDT` da Binance.** Nunca passar o símbolo Yahoo sem o prefixo para os serviços de futuros.
- **Busca por nome antigo** ("micro strategy") não acha nada; a interface deve sugerir buscar pelo ticker.

## Riscos

- **API não oficial:** o Yahoo pode mudar o formato, exigir cookie/crumb (como já faz no `/v7/finance/quote`) ou bloquear. Mitigação: tudo isolado em `server/yahoo/` e `server/lib/yahoo.js`, testes com respostas gravadas, erro claro na tela. Plano B: Twelve Data (oficial, chave grátis, ~800 chamadas/dia, histórico menor no plano grátis) ou, só para cripto-ações, os perpétuos TradFi da Binance.
- **Termos de uso:** o Yahoo não autoriza formalmente o uso automatizado. Aceitável para um dashboard local e pessoal, com cache e limitador; nunca redistribuir os dados.
- **Atraso:** ações dos EUA costumam vir em tempo real no Yahoo; B3 e outras bolsas podem ter ~15 min de atraso. Mostrar "dados do Yahoo Finance" no painel de informações. *(Não conferido na E5 nem na E7: as duas foram feitas no feriado de 25/12/2026, com os mercados fechados. Fica como pendência para um dia de pregão: na E7, a última vela 1m da PETR4.SA era a das 19:59 UTC de 23/12, o fim do pregão, o que não diz nada sobre o atraso durante o pregão.)*

## Histórico de progresso

### 24/12/2026: investigação e plano

- Levantamento inicial (sessão anterior): perpétuos TradFi da Binance × Yahoo. A pessoa escolheu o **Yahoo** pelo histórico.
- Testados com `curl`: `/v8/finance/chart` (intervalos, retenção, `period1`, splits, vela duplicada, `null`s, vários tipos de ativo), `/v1/finance/search`, `/v7/finance/spark` (ok), `/v7/finance/quote` (401), comportamento sem User-Agent (429) e rajada de 40 requisições (ok).
- Mapeado no código: funil único de velas (`getKlines` → `/price-chart/:asset`), paginação por `before` com `reachedStart`, validações de id, `quoteOf`, padrão de disponibilidade de camadas, pontos de contato (boleta, alertas, sinais, tempo real, watchlist).
- Criada esta spec e o padrão de specs ([README.md](README.md)).
- **Nenhum código alterado.** Pendente: respostas às perguntas em aberto e início da E0.

### 24/12/2026: decisões confirmadas e E0 concluída

- A pessoa aceitou todas as sugestões das perguntas em aberto e pediu duas coisas, que entraram no plano:
  - abas **Binance Spot** | **Yahoo** no topo da lista de moedas (E4 e plano técnico);
  - execução sempre por agente, com spec e memória atualizadas a cada progresso. Isso entrou no padrão ([README.md](README.md)) e no AGENTS.md.
- E0 feita:
  - `server/yahoo/client.js`;
  - `server/lib/yahoo.js`;
  - `test/server/yahoo.test.js` (15 testes, com trechos reais de resposta);
  - docs `integracoes-externas.md`, `arquitetura/server.md`, `docs/README.md` e AGENTS.md.
- Achados novos (já nos achados acima): `period1=0` corta em 1970 (usar 1900); vela diária em andamento vem sem fechamento; 404 para ativo inexistente; última vela intraday pode divergir entre tamanhos.
- **Verificado:**
  - `npm test`: 796 testes ok;
  - `node docs/verificar-cobertura.mjs`: ok;
  - script descartável contra o Yahoo de verdade com o cliente e as conversões: MSTR em todas as 9 velas (1d desde 11/06/1998, 7.180 velas; 1m com 7.442 velas em 5 janelas); PETR4.SA (BRL) em 1d/1w/1h; ^GSPC 1d desde 1927; GC=F 4h; USDBRL=X 15m; erros 404 e 422 com mensagem em PT-BR.
- **Não verificado:** nada na interface (a E0 não tem interface); comportamento sob 429 real (não aconteceu).
- **Próximo passo: E1.**

### 24/12/2026: E1 concluída

- Feito:
  - `server/services/yahooChart.js` (`buildYahooChart`, `isYahooInterval`, `joinTail`): série inteira + cauda em cache, páginas cortadas no server;
  - `buildPriceChart` despacha para o Yahoo; rota `/price-chart/:asset` com `validChartAsset`, 400 "Tamanho de vela indisponível para este ativo" e `before` negativo para id Yahoo;
  - `server/lib/yahoo.js`: `aggregateDaily` e o ajuste da última vela intraday fora da grade em `chartToPoints`;
  - testes: `test/server/yahooChart.test.js` (8) e 3 novos em `test/server/yahoo.test.js`;
  - docs: `api.md`, `cache.md`, `velas-e-timeframe.md`, `integracoes-externas.md`, `arquitetura/server.md`, AGENTS.md.
- Achados novos: na seção "Achados da E1" acima (1wk/1mo no meio do período, vela intraday fora da grade, `time` negativo antes de 1970).
- **Verificado:**
  - `npm test`: 807 testes ok; `node docs/verificar-cobertura.mjs`: ok;
  - server local (instância própria em outra porta) contra o Yahoo de verdade: MSTR, PETR4.SA, ^GSPC, GC=F e USDBRL=X em 1d, 1w, 1M, 1h, 4h, 15m e 1m, paginando com `before` até a página curta, sem velas repetidas entre páginas. MSTR 1d desde 11/06/1998 (7.180 velas, 8 páginas); ^GSPC 1d desde 30/12/1927 (24.864 velas, 25 páginas); PETR4.SA em BRL; USDBRL=X e ^GSPC 1d com volume 0/em dinheiro conforme o Yahoo;
  - casos de borda: `2h` → 400; `Y:mstr` → vira `Y:MSTR`; `Y:../x` → 400; `range=90d` → velas 1d; símbolo inexistente → 500 "Ativo não encontrado no Yahoo Finance"; `/futures-data/Y:MSTR` continua 400; BTC continua igual.
- **Não verificado:** nada na interface (a E1 não tem interface); a cauda de 60 s com o pregão aberto (o mercado dos EUA estava fechado; só o câmbio estava aberto); 429 real do Yahoo (não aconteceu; o teto local de 60/min, sim).
- **Próximo passo: E2.**

### 25/12/2026: E2 concluída

- Feito:
  - `public/components/price-chart/yahooAsset.js` (id, velas do Yahoo, vela mais próxima, registro `priceChartYahooMeta`) e `test/public/yahooAsset.test.js` (8 testes);
  - `chartQuote.js`: `quoteOf` na moeda nativa e `pairLabel` sem o prefixo;
  - `PriceChartPanel.js`: `fitIntervalToAsset`, `updateIntervalAvailability`, `rememberYahooAsset`, `setLiveChart(null, …)` para ativo Yahoo; CSS `.pc-interval-row[hidden]`;
  - `chartTemplates.js`: `priceChartYahooMeta` fora dos layouts;
  - docs: `velas-e-timeframe.md`, `armazenamento-local.md`, `templates.md`, `watchlist-e-seletor.md`, `tempo-real.md`, README do gráfico.
- Achados: na seção "Achados da E2" acima (`time` negativo aceito, "Tudo" a partir de 1970, pedidos com id `Y:` que a E3 corta).
- **Verificado:**
  - `npm test`: 815 testes ok; `node docs/verificar-cobertura.mjs`: ok;
  - Lightweight Charts 5.0.8 com `time` negativo num HTML de teste no Chrome headless;
  - app numa instância própria (porta 3917) aberto no Chrome headless por DevTools Protocol, com perfil novo: com a vela 2h salva, `openPriceChart("Y:MSTR")` mostrou "MSTR / USD", preço em USD, vela trocada para 1h (e gravada), menu só com as 9 velas, registro `{"Y:MSTR":{"currency":"USD","name":"Strategy Inc","type":"EQUITY"}}`; no diário, arrastando para o passado, as páginas desceram com `before` até a curta e o eixo chegou a 11/06/1998; ^GSPC semanal com `before` negativo até 30/12/1927 (17,66); voltando ao BTC, "BTC / USDT" e o menu inteiro; nenhum erro de JavaScript no console (só os 400 esperados da E3 e o favicon).
- **Não verificado:** desenhos de verdade numa ação (o isolamento é estrutural: `price-chart-drawings` é guardado por id, e `Y:MSTR` não colide com moeda da Binance); RSI/MACD/Bollinger ligados um a um (as médias e o RSI apareceram nas capturas); PETR4.SA na interface (BRL no título depois da primeira resposta: coberto por teste); a interface do jeito da pessoa (perfil e servidor dela).
- **Próximo passo: E3.**

### 25/12/2026: E3 concluída

- Feito:
  - `public/components/price-chart/binanceOnly.js` (textos "só para moedas da Binance" e `lockChip`) e `test/public/binanceOnly.test.js`;
  - `PriceChartPanel.js`: `onYahoo`, `noVolume`, `lockForYahoo`, `updateStaticAvailability`, `updateAssetAvailability`, `yahooInfoHtml`; guardas em `loadDca`, `loadLiquidation`, `loadFutures`, `futuresForChart`, `loadLiquidations`, `loadLiqHourly`, `liqRealData`, `fearGreedForChart`, `reloadMyOrders`, `reloadOpenOrders`, `renderOrdersTable`, `loadReplayPosition`, `onAccountChanged`, `refreshLayers`; CVD e volume em `render()`; volatilidade com 252 pregões e textos em pregões;
  - `PriceChartPanel.html`: ids nos textos do DCA, do mapa, do volume e do CVD, e `#price-chart-stats-unit`; CSS esconde a engrenagem de um checkbox travado;
  - `buySimulator.js`, `orderHistoryTable.js`, `tradeHistoryTable.js`, `alerts/alertsMenu.js`, `order-ticket/OrderTicket.js`, `signals/signalsPanel.js`, `signals/signals.js` (`fearGreedSignal` aceita `{ reason }`, `"binance-only"` em `SOURCE_PROBLEMS`), `signals/signalHistory.js` (`inputAsOf`);
  - `volatility.js` (`CRYPTO_DAYS_PER_YEAR`, `TRADING_DAYS_PER_YEAR`, `daysPerYear`), `yahooAsset.js` (`yahooChange`, `hasVolume`), `chart/futuresPanes.js` (`setVolumeQuote`, "Volume (USD)", "T"), `chart/createChart.js` (sem contador no Yahoo), `chart/overlays.js` (etiqueta "Faixa N preg.");
  - testes novos em `binanceOnly`, `yahooAsset`, `volatility`, `signals`, `signalHistory`;
  - docs: README do gráfico (seção "Ativo do Yahoo Finance" e topo), `sobreposicoes-e-legenda`, `simulador-e-projecoes`, `comparacao-dca`, `mapa-de-liquidacao`, `paineis-de-futuros`, `liquidacoes-reais`, `fear-and-greed`, `custo-de-mineracao`, `faixa-estatistica`, `abas-de-ordens`, `alertas`, `replay`, `velas-e-timeframe`, `negociacao.md`, `sinais/README.md`, `decisoes.md`.
- Achados: na seção "Achados da E3" acima.
- **Verificado:**
  - `npm test`: 823 testes ok; `node docs/verificar-cobertura.mjs`: ok; `node --check` nos módulos do front alterados;
  - app numa instância própria (porta 3918) no Chrome headless por DevTools Protocol: com todas as camadas ligadas no BTC, `openPriceChart("Y:MSTR")` e depois as abas Histórico e Trades, o Atualizar do topo e a janela de Alertas → **nenhum pedido com `Y%3A` fora de `/price-chart`**; os 14 checkboxes de conta/cripto dizem "…: só para moedas da Binance" (mineração: "só no BTC"); topo "Preço atual 65,90 USD · Variação no dia +7,31% · Fonte Yahoo Finance"; faixa "252 pregões: 86% ao ano · 5,4% por pregão"; painéis só Volume (USD), RSI e MACD; contador escondido; as três abas e o formulário de alertas com o motivo e "Criar alerta" desligado; sinais com Fear & Greed/Funding/Liquidações "só para moedas da Binance" e os outros calculados; replay aleatório na MSTR sem `/position-history` e sem erro; `USDBRL=X` com "Volume: este ativo não tem volume"; PETR4.SA e ^BVSP em BRL; de volta ao BTC, todos os checkboxes, o saldo e o preço médio voltaram; nenhum erro de JavaScript (só o 404 do favicon).
- **Não verificado:** a boleta com a negociação ligada (a mensagem nova só aparece com o modo Negociável; o caminho sem pedido já existia e está coberto pelo `ticketAssetFor`); a interface do jeito da pessoa (perfil e servidor dela).
- **Próximo passo: E4.**

### 25/12/2026: E4 concluída

- Feito:
  - server: `server/services/yahooMarket.js` (`searchYahoo`, `yahooQuotes`), rotas `GET /yahoo/search` e `GET /yahoo/quotes` em `routes.js`, puras novas em `server/lib/yahoo.js` (`parseSearchTerm`, `searchPath`, `searchResults`, `parseYahooIds`, `sparkPath`, `sparkQuotes`, `tickerResult`), erro do spark em PT-BR no cliente;
  - front: `fetchYahooSearch`/`fetchYahooQuotes` (`api/binance.js`); `watchlistStore.js` (campo `yahoo`, `MAX_YAHOO`, `buildYahooWatchlist`, `loadYahooQuotes`, filtro pelo símbolo sem prefixo); `watchlist.js` (abas, `yahooWatchlistAssets`, `watchlistTabOf`, `showTabOf`, timer de 60 s); `watchlistSearch.js` (busca no Yahoo com debounce); `assetPicker.js` (grupos); `yahooAsset.js` (`yahooTypeLabel`); `PriceChartPanel.js` (`openPriceChart(asset, { initial })`); `chartTemplates.js` (aba fora dos layouts, 📌 grava a aba e mostra sem prefixo); HTML e CSS das abas, dos resultados e dos grupos;
  - testes: `test/server/yahooMarket.test.js` (8) e novos em `watchlistStore.test.js` (5) e `yahooAsset.test.js` (1);
  - docs: `api.md`, `cache.md`, `integracoes-externas.md`, `arquitetura/server.md`, `armazenamento-local.md`, `watchlist-e-seletor.md` (seção "Aba Yahoo"), `templates.md`, `velas-e-timeframe.md`, `decisoes.md`, AGENTS.md.
- Achados: na seção "Achados da E4" acima.
- **Verificado:**
  - `npm test`: 837 testes ok; `node docs/verificar-cobertura.mjs`: ok;
  - rotas numa instância própria (porta 3919) contra o Yahoo de verdade: busca "petrobras", "MSTR", "micro strategy" (vazio); cotações de MSTR, PETR4.SA (BRL), ^GSPC, GC=F e USDBRL=X; 400 para `ids=BTC` e `q=` vazio;
  - app no Chrome headless por DevTools Protocol, perfil novo: abas "Binance Spot" (igual a antes, 40 moedas) e "Yahoo" (vazia com a dica); no +, "MSTR" → Strategy Inc · Ação · NASDAQ; "petrobras" → PETR4.SA; "^GSPC" → S&P 500 · Índice; "gold" → GC=F · Futuro; "USDBRL=X" → USD/BRL · Câmbio (pela conferência no spark); lista com preço e variação (PETR4.SA e USDBRL=X em BRL); cor, arraste (^GSPC para cima) e pesquisa "petr" funcionando; depois de recarregar, aba Yahoo, lista, ordem e cor mantidas; clicar na MSTR abriu "MSTR / USD"; seletor com os grupos Binance Spot e Yahoo Finance e busca "petr" só com PETR4.SA; escolher BTC voltou para a aba Binance Spot e PETR4 para a Yahoo; × removeu USDBRL=X; layout com 📌 MSTR aplicado a partir do BTC abriu "MSTR / USD" na aba Yahoo, com os ativos do Yahoo do layout; **nenhum pedido com id `Y:` fora de `/price-chart` e `/yahoo/`**, `/live` só com moedas da Binance; nenhum erro de JavaScript.
- **Não verificado:** o timer de 60 s em uso longo (o código só pede com a lista do Yahoo visível; os pedidos ao abrir a aba e ao adicionar foram vistos); o limite de 50 ativos na tela (coberto por teste); a interface do jeito da pessoa (perfil e servidor dela).
- **Próximo passo: E5.**

### 25/12/2026: E5 concluída

- Feito:
  - `public/components/price-chart/yahooRefresh.js` (`YAHOO_REFRESH_MS`, `YAHOO_PROBE_MS`, `sessionState`, `yahooRefreshDue`, `mergeLatestPage`) e `test/public/yahooRefresh.test.js` (8 testes);
  - `PriceChartPanel.js`: `view.yahooSession`/`view.yahooFetchedAt`, `rememberYahooSession` no `loadChart`, `refreshYahooLatest` (seção "ativo do Yahoo") num `setInterval` de 60 s, no `visibilitychange` e no `TAB_CHANGED`;
  - docs: `tempo-real.md` (seção "Ativo do Yahoo Finance: atualização periódica", caso de borda e "Como verificar"), `velas-e-timeframe.md`, README do gráfico.
- Achados: na seção "Achados da E5" acima.
- **Verificado:**
  - `npm test`: 845 testes ok; `node docs/verificar-cobertura.mjs`: ok; `node --check` no `PriceChartPanel.js`;
  - app numa instância própria (porta 3920) no Chrome headless por DevTools Protocol, às 04:00 UTC de 25/12 (EUA fechados, câmbio "aberto"): `Y:USDBRL=X` em 1m → `/price-chart/…?interval=1m` de novo aos 114 s e aos 174 s (um por minuto; o primeiro tique caiu antes dos 55 s da carga); `Y:MSTR` em 1m por 150 s → nenhuma recarga; `Y:USDBRL=X` com o "Ao vivo" desligado por 150 s → nenhuma recarga; com a resposta da recarga interceptada (uma vela nova com fechamento 9,99), o topo foi de "Preço atual 5,64 BRL" para "9,99 BRL" sem recarregar o gráfico; nenhum pedido com `Y:` fora de `/price-chart` e `/yahoo/`, nenhum erro de JavaScript.
- **Não verificado:** a MSTR com o mercado dos EUA aberto comparada com outra fonte (feriado; vale fazer na E7 num dia de pregão); a recarga no replay e com a aba do gráfico escondida (as guardas são as do código: `view.replay`, `isOpen()`, `visibilityState`); a conferência do pregão novo no dia seguinte (coberta por teste); a interface do jeito da pessoa (perfil e servidor dela).
- **Próximo passo: E7** (fechamento). E6 (alertas) só se a pessoa pedir.

### 25/12/2026: E7 concluída (fechamento da primeira entrega)

- Feito:
  - `docs/funcionalidades/grafico-de-preco/ativos-yahoo.md` (novo, modelo do docs/README.md): o que faz, página, server, fluxo, regras, cache e estado, casos de borda, checklist, como verificar; aponta para os docs de cada parte e para esta spec;
  - linha no AGENTS.md (tabela "quero mexer em…" e mapa do repositório) e no `docs/README.md` (lista de docs, spec concluída, arquivo → doc); `docs/specs/README.md` com a spec concluída;
  - marcas "em construção" tiradas de `velas-e-timeframe.md`, `integracoes-externas.md` e do README do gráfico, que agora apontam para o doc novo;
  - esta spec: status `concluída`, `etapa-atual: —`.
- **Verificado:**
  - `npm test`: 845 testes ok; `node docs/verificar-cobertura.mjs`: ok (222 arquivos);
  - rotas numa instância própria (porta 3921) contra o Yahoo de verdade, às 04:15 UTC de 25/12: `/price-chart/Y%3AMSTR` 1d (USD, 1000 velas, última de 24/12 a 65,90, com `session`), `/price-chart/Y%3APETR4.SA` 1m (BRL), `/yahoo/search?q=MSTR` (Strategy Inc em primeiro), `/yahoo/quotes` com MSTR, PETR4.SA e USDBRL=X.
- **Não verificado:** a MSTR em 1m com o pregão aberto contra outra fonte e o atraso da B3 (feriado de Natal: mercados fechados); a interface (a E7 só mexeu em docs; a interface foi verificada nas E2 a E5).
- **Próximo passo:** nenhum obrigatório. A E6 (alertas para ativos do Yahoo) só se a pessoa pedir; a conferência num dia de pregão pode ser feita a qualquer momento, sem código.

### 25/12/2026: E6 concluída (alertas de preço para ativos do Yahoo)

- Feito:
  - server: `server/alerts/yahooFeed.js` (`createYahooFeed`: `resolveMarket`, `fetchCandles`, `pollDue`); `engine.js` com mercado sem stream (`market.polled`, `POLL_MS`, `pollPrices`, fora do `setStreams`, nova tentativa em 60 s); `model.js` (`Y:` só no tipo preço, `pairLabel` com a moeda do `market`); `services/alerts.js` liga o feed; `services/yahooChart.js` ganha `yahooRecentCandles`;
  - front: `alertsMenu.js` (`yahooPriceOnly`: só Preço, aviso, criar e mira ligados), `alertForm.js` (`YAHOO_ALERT_KINDS`, `yahooAlertNote`), `core/alertLink.js` (`?moeda=Y:…`);
  - testes: `test/server/yahooFeed.test.js` e novos em `alertEngine`, `alertRules`, `yahooChart` e `test/public/alerts.test.js`;
  - docs: `alertas.md` (seção "Ativo do Yahoo Finance" reescrita, server, "Como verificar"), `ativos-yahoo.md`, `api.md`, `cache.md`, `integracoes-externas.md`, `arquitetura/server.md`, `decisoes.md`, AGENTS.md, `docs/README.md`, `specs/README.md`.
- Achados: na seção "Achados da E6" acima.
- **Verificado:**
  - `npm test`: 855 testes ok; `node docs/verificar-cobertura.mjs`: ok;
  - instância própria (porta 3922, `ALERTS_FILE` no scratchpad) contra o Yahoo de verdade: `POST /alerts` com `Y:MSTR` ("MSTR/USD subir até 500,00") e `Y:PETR4.SA` ("PETR4.SA/BRL cair até 10,00"), `market` gravado `{ symbol, polled: true, quote }` e a última vela de 1 min do pregão anterior; indicador com `Y:MSTR` → 400; `Y:ZZZZQQ` → 502 com a mensagem do Yahoo;
  - Chrome headless por DevTools Protocol, perfil novo: com a MSTR aberta, a janela mostrou "Novo alerta de preço · conta Acumulação", tipo só com Preço (Ordem e Indicador desligados), o aviso do Yahoo, "Preço de MSTR/USD" com 65,90 sugerido, Criar e mira ligados; criar "cai até 59" deu "Alerta criado." e "Alertas (3)"; de volta ao BTC, os três tipos e nenhum aviso; nenhum pedido com `Y:` fora de `/price-chart` e `/yahoo/`; nenhum erro de JavaScript.
- **Não verificado:** um disparo de verdade num ativo do Yahoo (feriado: preço parado; o disparo, a leitura a cada minuto e a parada com o pregão fechado estão cobertos pelos testes do motor e do feed); a notificação do Windows clicada abrindo `?moeda=Y:MSTR` (coberto pelo teste do `parseAlertLink`); a conferência da E7 (MSTR em 1m contra outra fonte, atraso da B3); a interface do jeito da pessoa (perfil e servidor dela).
- **Próximo passo:** nenhuma etapa planejada. Num dia de pregão: MSTR em 1m contra outra fonte, atraso da B3 e um alerta "Cruzar" perto do preço da MSTR disparando em até ~1 min.

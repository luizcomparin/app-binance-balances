---
titulo: Ações e outros ativos no gráfico de preço (Yahoo Finance)
status: planejada
etapa-atual: E0
criada: 2026-12-24
atualizada: 2026-12-24
docs-relacionados: [docs/referencia/integracoes-externas.md, docs/referencia/api.md, docs/referencia/cache.md, docs/referencia/armazenamento-local.md, docs/funcionalidades/grafico-de-preco/velas-e-timeframe.md, docs/funcionalidades/grafico-de-preco/watchlist-e-seletor.md, docs/decisoes.md]
arquivos-previstos: [server/yahoo/client.js, server/lib/yahoo.js, server/services/yahooChart.js, server/services/yahooMarket.js, server/services/priceChart.js, server/routes.js, public/api/binance.js, public/components/price-chart/yahooAsset.js, public/components/price-chart/chartQuote.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/watchlistStore.js, public/components/price-chart/watchlistSearch.js, public/components/price-chart/watchlist.js, public/components/price-chart/assetPicker.js, public/components/price-chart/signals/signalsPanel.js, public/components/order-ticket/OrderTicket.js, public/components/price-chart/alerts/alertsMenu.js, test/yahoo.test.js]
---

# Spec: ações e outros ativos no gráfico de preço (Yahoo Finance)

> **Situação (24/12/2026):** **planejada.** A investigação está feita e o plano está escrito; nenhum código ainda. Próxima etapa: **E0** (cliente do Yahoo e funções puras de conversão). Antes da E0, a pessoa precisa responder às [perguntas em aberto](#perguntas-em-aberto) (há uma sugestão padrão para cada uma).

## Objetivo

Abrir no gráfico de preço ativos que não estão na Binance, começando pela **MSTR** (Strategy, antiga MicroStrategy), com **histórico longo** (a MSTR tem velas diárias desde 1998). O mesmo caminho serve para:

- ações dos EUA (`MSTR`, `COIN`, `TSLA`) e do Brasil (`PETR4.SA`);
- ETFs (`SPY`, `GLD`, `BOVA11.SA`);
- índices (`^GSPC`, `^BVSP`);
- commodities, via contratos futuros (`GC=F` ouro, `CL=F` petróleo);
- câmbio (`USDBRL=X`, `EURUSD=X`).

Quem usa procura o ativo no "+" da lista do gráfico, adiciona e abre o gráfico com velas, médias móveis, Bollinger, RSI, MACD, desenhos, régua, replay e templates, como já faz com as criptos.

**Fora do escopo:**

- Saldo, P&L, preço médio, ordens e negociação desses ativos: o app só tem a conta da Binance.
- Painéis e camadas que só existem para cripto: open interest, funding, long/short, liquidações, mapa de liquidação, Fear & Greed (cripto), custo de mineração.
- Tempo real "de verdade" (WebSocket). Na E5 há atualização periódica.
- Alertas para esses ativos: ficam como etapa opcional (E6), fora da primeira entrega.

## Decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Fonte dos dados | **Yahoo Finance** (endpoints públicos `query1.finance.yahoo.com`) | Decidido com a pessoa em 24/12/2026. Ponto decisivo: o **histórico**. Os perpétuos TradFi da Binance (`MSTRUSDT` na fapi) só existem desde 09/02/2026; o Yahoo tem a MSTR desde 1998, e muito mais ativos (ações do Brasil, índices, câmbio, futuros) |
| Onde o Yahoo é chamado | **Só no server**, por um cliente novo `yahooGet` (`server/yahoo/client.js`) com `createRateLimiter`, como os outros clientes | Regra 4 do AGENTS.md: toda API externa passa por um cliente com limitador; o navegador nunca chama fora |
| Rota das velas | A mesma `GET /price-chart/:asset`, que despacha para o Yahoo quando o id é de ativo Yahoo | Toda vela do front passa por `getKlines` → `fetchKlines` → `/price-chart/:asset` (gráfico, sinais, replay, volatilidade, DCA, histórico antigo). Mantendo a rota e o formato dos pontos, quase todo o gráfico funciona sem mudança |
| Identidade do ativo | Id com prefixo, **`Y:<símbolo>`** (ex.: `Y:MSTR`, `Y:PETR4.SA`, `Y:^GSPC`) *(confirmar)* | Evita colisão com moedas da Binance (ex.: um ticker de ação igual ao de uma cripto) em tudo que é guardado por moeda: desenhos, caches, watchlist, templates. O `:` nunca aparece em moeda da Binance |
| Moeda de cotação | A **moeda nativa** do ativo, que vem no `meta.currency` do Yahoo (MSTR em USD, PETR4 em BRL) *(confirmar)* | É o preço que se vê em qualquer corretora. Converter para USDT misturaria a variação do câmbio no gráfico |
| Tamanhos de vela | Só os que o Yahoo dá prontos: **1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w, 1M**. Os demais ficam ocultos para ativos Yahoo *(confirmar)* | Montar velas de 6h, 8h ou 12h num pregão de 6,5h não tem leitura útil. 3m, 2h e 3d dá para montar depois, se fizer falta |
| Cripto no Yahoo (`BTC-USD`) | Fora da busca *(confirmar)* | A Binance já cobre, com tempo real e dados de futuros |

## Perguntas em aberto

1. **Prefixo do id:** `Y:MSTR` aparece só por dentro; na tela fica "MSTR · USD" com uma marca discreta "Yahoo". **Sugestão:** assim.
2. **Moeda:** nativa (USD, BRL, EUR…) ou tudo convertido para USD/USDT? **Sugestão:** nativa.
3. **Velas:** só as nativas na primeira entrega? **Sugestão:** sim; 2h, 3m e 3d entram depois, se pedir.
4. **Atualização periódica (E5):** atualizar a última vela a cada 60 s, só com o pregão aberto e a aba visível? **Sugestão:** sim.
5. **Alertas de preço para ações (E6):** fazem falta já? **Sugestão:** deixar para depois da primeira entrega.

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
| 1m | últimos **30 dias** | **8 dias** | 4 requisições para os 30 dias |
| 5m, 15m, 30m | últimos **60 dias** | a janela inteira | 60 dias exatos dão 422: usar 59 |
| 1h (`60m`), 4h | últimos **730 dias** | a janela inteira | 1h em 2 anos = ~3.500 velas numa resposta |
| 1d, 1wk, 1mo | **tudo** (MSTR desde 11/06/1998) | a janela inteira | 1d da MSTR inteira = 7.180 velas numa resposta |

- ⚠️ **`range=max&interval=1d` devolve velas mensais** (`dataGranularity: 1mo`, 343 velas). Para o histórico inteiro, usar `period1=0&period2=<agora>`, que respeita o intervalo.
- 4h é aceito (`interval=4h`), embora não esteja na lista "oficial" de intervalos.

### Formato e particularidades dos dados

- Velas paralelas: `timestamp[]` (segundos) e `indicators.quote[0].{open,high,low,close,volume}[]`. **Há `null` no meio** (ex.: 1 nulo nas diárias da MSTR, 29 em 5 dias de `USDBRL=X` em 1h). Linhas com `null` precisam sair.
- **Splits já vêm ajustados** no OHLC: a MSTR fez split 10:1 em 08/08/2024, e julho de 2024 aparece a ~136, não a ~1.360. Dividendos não são ajustados no OHLC (`adjclose` à parte); para o gráfico, isso é o correto.
- **Vela diária com horário de abertura do pregão**, não meia-noite: MSTR às 14:30 UTC, PETR4 às 13:00 UTC. Semanal e mensal às 04:00/03:00 UTC (meia-noite no fuso da bolsa). A Binance usa 00:00 UTC.
- ⚠️ **Vela duplicada no fim do 1wk/1mo:** o Yahoo acrescenta uma vela "agora" (ex.: `2026-12-23T21:05`) além da vela da semana/mês corrente (`2026-12-21T03:00`), com o mesmo fechamento. Precisa ser fundida na vela do período.
- **Volume em quantidade de ações**, não em dinheiro. A Binance dá volume em USDT (`klineRowToPoint` usa `k[7]`). Índices (`^BVSP`) e câmbio (`EURUSD=X`) vêm com **volume 0**.
- **Sem "taker buy volume":** o CVD/Delta não tem como ser calculado.
- `meta` traz: `currency`, `instrumentType` (EQUITY, ETF, INDEX, FUTURE, CURRENCY, CRYPTOCURRENCY), `exchangeTimezoneName`, `firstTradeDate`, `regularMarketPrice`, `chartPreviousClose`, `currentTradingPeriod` (pre/regular/post com início e fim), `longName`/`shortName`, `priceHint` (casas decimais).
- `includePrePost=true` inclui pré e pós-mercado (muitas velas com volume 0).
- Lacunas: fins de semana, feriados e noites não têm velas. O Lightweight Charts posiciona por índice, então o gráfico não mostra buracos.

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
3. **`server/services/yahooChart.js`:** `buildYahooChart(id, { interval, limit, before })`.
   - **Série inteira por (símbolo, vela)**, cortada em páginas no server:
     - 1d/1w/1M: uma requisição `period1=0`, em cache por **1 h**, mais a "cauda" recente (`range=5d`) em cache por **60 s**, fundida por cima;
     - intraday: a janela de retenção inteira (1h/4h: 729 dias numa requisição; 5m/15m/30m: 59 dias; 1m: 4 requisições de 8 dias), em cache por 60 s a 5 min.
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
4. **Watchlist, busca e seletor** (`watchlistStore.js`, `watchlistSearch.js`, `watchlist.js`, `assetPicker.js`):
   - aceitam ids `Y:…`;
   - a busca do "+" ganha uma seção "Ações, índices e outros (Yahoo Finance)", com debounce;
   - a cotação dessas linhas vem de `/yahoo/quotes`.

## Etapas

Cada etapa termina num commit que deixa o app funcionando (regra 9), com testes e docs da etapa no mesmo commit.

### E0. Cliente e conversão (server, sem rota nova)

Objetivo: o server já sabe buscar e converter velas do Yahoo, com testes.

- [ ] `server/yahoo/client.js` (`yahooGet`, limitador, User-Agent, timeout, erros 422/429 em PT-BR)
- [ ] `server/lib/yahoo.js`: `parseYahooId`, `isYahooId`, `YAHOO_INTERVALS`, `chartToPoints`, `pageOf`
- [ ] `test/yahoo.test.js` com respostas reais gravadas (pequenas), cobrindo:
  - `null` no meio;
  - vela duplicada no fim do 1wk/1mo;
  - normalização de 1d em NY e em São Paulo;
  - volume 0 em índice;
  - split já ajustado;
  - id inválido (`Y:`, `Y:../x`, minúsculas, mais de 20 caracteres)
- [ ] Docs: `integracoes-externas.md` (Yahoo: endpoints, limites conhecidos, User-Agent, riscos) e cobertura (`node docs/verificar-cobertura.mjs`)

Como verificar: `npm test`; um script descartável que chama `yahooGet` para a MSTR.

### E1. Velas do Yahoo na rota do gráfico

Objetivo: `GET /price-chart/Y%3AMSTR?interval=1d&limit=1000` devolve as velas, com paginação por `before`.

- [ ] `server/services/yahooChart.js` com série inteira + cauda recente em cache (`cached`), como no plano técnico
- [ ] `buildPriceChart` despacha para o Yahoo; `validChartAsset` na rota; 400 para vela não suportada
- [ ] Resposta com `source`, `quote` (moeda), `name`, `instrumentType`, `timezone`, `priceHint`
- [ ] Testes de `pageOf` com `before` e do fim do histórico (página menor que `limit`)
- [ ] Docs: `api.md` (rota `/price-chart` aceita id Yahoo), `cache.md` (TTLs novos), `velas-e-timeframe.md`

Como verificar: `curl` local nas velas 1d, 1w, 1M, 1h, 4h, 15m e 1m da MSTR, PETR4.SA, ^GSPC, GC=F e USDBRL=X; paginar com `before` até o começo e conferir que a última página vem com menos de 1000.

### E2. Abrir o gráfico de um ativo Yahoo (front mínimo)

Objetivo: `openPriceChart("Y:MSTR")` (pelo console, ainda sem busca) mostra o gráfico com velas, médias, Bollinger, RSI, MACD, desenhos e régua.

- [ ] `yahooAsset.js` + testes (`isYahooAsset`, `assetLabel`, registro de metadados com `try/catch`)
- [ ] `quoteOf`/`pairLabel` cientes do ativo Yahoo; título "MSTR / USD"
- [ ] Menu de velas: só `YAHOO_CHART_INTERVALS`; vela salva indisponível → a mais próxima
- [ ] Nada de `setLiveChart` para ativo Yahoo
- [ ] Docs: `armazenamento-local.md` (`priceChartYahooMeta`), `velas-e-timeframe.md`

Como verificar (`npm run dev`):

- abrir pelo console;
- trocar de vela e arrastar para o passado até 1998 no 1d;
- conferir que desenhos salvos na MSTR não aparecem em outra moeda;
- conferir que o console não mostra erros.

### E3. Desligar o que não se aplica

Objetivo: nenhuma parte do gráfico tenta buscar dado de conta ou de cripto para um ativo Yahoo, e cada controle desligado diz por quê ("Só para moedas da Binance").

- [ ] Camadas e painéis: preço médio e linhas de ordem (`updateAvgAvailability`, `updateOrdersAvailability`), preços médios projetados e simulador de compra (`updateProjectedAvailability`, `updateSimAvailability`), DCA, mapa de liquidação, painéis de futuros OI/long-short/funding (`updateFuturesAvailability`), CVD (sem `buyVolume`), liquidações reais (`updateLiquidationsAvailability`), Fear & Greed (`updateFearGreedAvailability`), custo de mineração (já é "só no BTC")
- [ ] Painel de informações (`renderInfo`): só preço, variação e moeda; sem posição/P&L
- [ ] Abas abaixo do gráfico (ordens abertas, histórico, trades): mensagem "não se aplica" em vez de requisição
- [ ] Boleta (`OrderTicket.js`, em `CHART_ASSET_CHANGED`): "Ativo fora da Binance: não negociável", sem chamar `/trading/ticket`
- [ ] Alertas (`alertsMenu.js`): criar alerta desligado para ativo Yahoo, com o motivo
- [ ] Sinais (`signalsPanel.js`): sem funding, liquidações e Fear & Greed (cripto) para ativo Yahoo; conferir que os sinais restantes fazem sentido em velas de pregão
- [ ] Volatilidade (`volatility.js`): anualizar com **252 dias de pregão** e contar a faixa em pregões para ativo Yahoo (hoje é √365 e dias corridos) + testes
- [ ] Volume: rótulo na moeda do ativo, não "USDT"; índice/câmbio com volume 0 → painel de volume indisponível
- [ ] Docs: cada doc de camada afetada ganha a linha "ativo Yahoo: indisponível", e `decisoes.md` registra o porquê

Como verificar: abrir a MSTR com todas as camadas ligadas; no DevTools → Rede, nenhuma chamada a `/futures-data`, `/liquidation-map`, `/liquidations`, `/order-history`, `/trade-history`, `/trading/*` com id `Y:`; voltar a uma cripto e tudo volta.

### E4. Busca, watchlist e seletor

Objetivo: achar "MSTR" ou "petrobras" no "+" da lista, adicionar, ver a cotação na lista e trocar pelo seletor do título.

- [ ] `server/services/yahooMarket.js` + rotas `GET /yahoo/search?q=` e `GET /yahoo/quotes?ids=` (validação: termo de 1 a 40 caracteres, no máximo 50 ids)
- [ ] `public/api/binance.js`: `fetchYahooSearch`, `fetchYahooQuotes`
- [ ] `watchlistStore.js`: aceitar `Y:…` em `added` (regex própria, mesmo limite `MAX_ADDED`); cotações Yahoo no `quotes`
- [ ] `watchlistSearch.js`: seção Yahoo com debounce (≥ 300 ms, mínimo 2 caracteres), tipo e bolsa em cada linha, cripto fora
- [ ] `watchlist.js` / `assetPicker.js`: rótulo sem prefixo, moeda nativa, marca "Yahoo"; busca do seletor acha pelo símbolo sem prefixo
- [ ] Cotações da watchlist Yahoo: atualizar a cada 60 s com a aba visível (sem `/live`)
- [ ] Testes: regex/parse da watchlist com ids Yahoo; filtro e montagem dos resultados da busca
- [ ] Docs: `api.md`, `watchlist-e-seletor.md`, `armazenamento-local.md` (watchlist aceita `Y:`), `templates.md` (layouts levam ids Yahoo)

Como verificar: adicionar MSTR, PETR4.SA, ^GSPC, GC=F e USDBRL=X; recarregar a página (a lista continua); aplicar um layout salvo; remover.

### E5. Atualização periódica da última vela

Objetivo: com o pregão aberto, a última vela do ativo Yahoo aberto se atualiza sozinha.

- [ ] Timer no front, a cada 60 s: só com a aba do gráfico visível, fora do replay e com o pregão aberto (`currentTradingPeriod` da resposta); invalida e recarrega só a página mais recente (`invalidateLatestKlines`)
- [ ] Respeita o interruptor "Ao vivo" (desligado → sem timer)
- [ ] Docs: `tempo-real.md` (ativos Yahoo: atualização periódica, não stream)

Como verificar: com o mercado dos EUA aberto, deixar a MSTR em 1m por 3 minutos e comparar com outra fonte; com o mercado fechado, conferir que nenhuma requisição sai.

### E6 (opcional, depois da primeira entrega). Alertas de preço para ativos Yahoo

- [ ] Motor de alertas (`server/alerts/*`): `resolveMarket` sem `resolveChartSymbol` para id Yahoo, preço por *polling* de `/yahoo/quotes` (60 s), só com o pregão aberto
- [ ] Doc `alertas.md`

### E7. Fechamento

- [ ] Doc da funcionalidade `docs/funcionalidades/grafico-de-preco/ativos-yahoo.md` (modelo do docs/README.md), apontando para esta spec
- [ ] Linha na tabela do AGENTS.md e no docs/README.md
- [ ] `node docs/verificar-cobertura.mjs` OK, `npm test` OK
- [ ] Esta spec: status `concluída`, histórico final

## Critérios de aceite

1. Buscar "MSTR" no "+" da lista mostra a Strategy Inc; adicioná-la abre o gráfico "MSTR / USD".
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
- **Validação:** o id Yahoo tem `^`, `=`, `.`, `-` e `:`. Vai por `encodeURIComponent` na URL e entra em seletores CSS só entre aspas. Manter a regex fechada (sem aspas, `<`, `>`, espaço) e o limite de 20 caracteres.
- **Rotas de conta e futuros continuam recusando id Yahoo (400).** Isso é desejado: o front não deve chamá-las, e o 400 é a rede de segurança.
- **`getPerpetualFor("MSTR")` acharia o perpétuo TradFi `MSTRUSDT` da Binance.** Nunca passar o símbolo Yahoo sem o prefixo para os serviços de futuros.
- **Busca por nome antigo** ("micro strategy") não acha nada; a interface deve sugerir buscar pelo ticker.

## Riscos

- **API não oficial:** o Yahoo pode mudar o formato, exigir cookie/crumb (como já faz no `/v7/finance/quote`) ou bloquear. Mitigação: tudo isolado em `server/yahoo/` e `server/lib/yahoo.js`, testes com respostas gravadas, erro claro na tela. Plano B: Twelve Data (oficial, chave grátis, ~800 chamadas/dia, histórico menor no plano grátis) ou, só para cripto-ações, os perpétuos TradFi da Binance.
- **Termos de uso:** o Yahoo não autoriza formalmente o uso automatizado. Aceitável para um dashboard local e pessoal, com cache e limitador; nunca redistribuir os dados.
- **Atraso:** ações dos EUA costumam vir em tempo real no Yahoo; B3 e outras bolsas podem ter ~15 min de atraso. Mostrar "dados do Yahoo Finance" no painel de informações. *(A conferir na E5.)*

## Histórico de progresso

### 24/12/2026: investigação e plano

- Levantamento inicial (sessão anterior): perpétuos TradFi da Binance × Yahoo. A pessoa escolheu o **Yahoo** pelo histórico.
- Testados com `curl`: `/v8/finance/chart` (intervalos, retenção, `period1`, splits, vela duplicada, `null`s, vários tipos de ativo), `/v1/finance/search`, `/v7/finance/spark` (ok), `/v7/finance/quote` (401), comportamento sem User-Agent (429) e rajada de 40 requisições (ok).
- Mapeado no código: funil único de velas (`getKlines` → `/price-chart/:asset`), paginação por `before` com `reachedStart`, validações de id, `quoteOf`, padrão de disponibilidade de camadas, pontos de contato (boleta, alertas, sinais, tempo real, watchlist).
- Criada esta spec e o padrão de specs ([README.md](README.md)).
- **Nenhum código alterado.** Pendente: respostas às perguntas em aberto e início da E0.

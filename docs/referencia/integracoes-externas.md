---
titulo: Integrações externas
resumo: Endpoints da Binance spot, Binance Futures, Coinalyze, Alternative.me, mempool.space e Yahoo Finance usados, limites, tratamento de erros e bibliotecas de CDN.
arquivos: [server/lib/rateLimit.js, server/stream/streamClient.js, server/binance/client.js, server/binance/account.js, server/binance/market.js, server/binance/futures.js, server/coinalyze/client.js, server/alternativeme/client.js, server/mempool/client.js, server/yahoo/client.js, server/lib/yahoo.js, server/services/yahooChart.js, server/services/yahooMarket.js, public/index.html]
rotas: []
eventos: []
storage: []
---

# Integrações externas

## Binance spot (`https://api.binance.com`)

O cliente fica em `server/binance/client.js`.

- **Peso:** a Binance limita a 6000/min por IP. O cliente lê `X-MBX-USED-WEIGHT-1M` de cada resposta e, ao passar de **5000**, as próximas requisições esperam o minuto virar (`throttle()`). Em **429/418**, pausa tudo pelo `Retry-After` (padrão 60 s) e tenta a requisição **uma vez** de novo.
- **Assinatura:** HMAC-SHA256 da query com o secret, header `X-MBX-APIKEY`, `recvWindow=10000` e `timestamp = Date.now() + serverTimeOffset`.
- **Relógio:** sincroniza com `/api/v3/time` ao subir e a cada 30 min, compensando metade da latência. Em erro `-1021` (timestamp fora da janela), ressincroniza e tenta uma vez.
- **Sem chave:** `signedGet` rejeita com `MissingCredentialsError` (code `API_KEY_MISSING`, e a rota responde 401).

| Endpoint | Peso (aprox.) | Assinado | Usado em |
|---|---|---|---|
| `GET /api/v3/time` | 1 | não | sincronização de relógio |
| `GET /api/v3/account` (`omitZeroBalances` no teste de chave) | 20 | sim | saldos, teste da chave |
| `GET /sapi/v1/account/apiRestrictions` | 1 | sim | avisos de permissão da chave |
| `GET /api/v3/openOrders` (sem símbolo) | 80 | sim | ordens abertas |
| `GET /api/v3/allOrders?symbol&limit=1000` | 20 | sim | histórico de ordens |
| `GET /api/v3/myTrades?symbol&fromId&limit=1000` | 20 | sim | P&L, ordens executadas, histórico de trades |
| `GET /api/v3/ticker/price` | 4 | não | cotações |
| `GET /api/v3/ticker/24hr?type=MINI` | 80 | não | variação de 24h |
| `GET /api/v3/exchangeInfo` | 20 | não | base/quote/status dos pares |
| `GET /api/v3/klines` | 2 | não | velas e fechamentos diários (conversão histórica) |

A operação mais cara é a primeira carga de `/positions`: um `myTrades` para cada par de cada moeda em carteira, em 8 moedas de cotação. Por isso o cache de trades é incremental (ver [server](../arquitetura/server.md#cache-incremental-de-trades-getallmytrades)).

**Moedas de cotação consideradas para trades** (`PNL_QUOTES` em `tradeHistory.js`): `USDT, FDUSD, USDC, BUSD, BRL, BTC, ETH, BNB`. Trades em outras cotações (EUR, TRY…) não entram no P&L.

**Erros comuns da Binance** (mapeados para mensagem amigável em `apiKeySettings.js`): `-2015`, `-2014` e `-1022` (chave, permissão ou IP).

## Binance para negociação (`server/trading/client.js`)

Cliente **separado** do de leitura, e a única porta de escrita do app. Hoje só fala com a **Spot Testnet** (`https://testnet.binance.vision`). Ver [negociacao.md](../funcionalidades/negociacao.md).

- **Lista fechada** de chamadas (`isAllowedCall` em `trading/guards.js`): `GET` time, exchangeInfo, ticker/price, ticker/bookTicker, avgPrice, account, account/commission, order, openOrders; `POST` order/test, order, order/cancelReplace (alterar uma ordem), orderList/opo e orderList/opoco (compra com TP/SL); `DELETE` order e openOrders. Qualquer outro caminho é recusado sem chamar a Binance.
- **Assinatura:** HMAC (hex) ou Ed25519/RSA (base64, chave privada `.pem`), `recvWindow=5000`, relógio próprio sincronizado com o ambiente.
- **Peso e limites:** lê `X-MBX-USED-WEIGHT-1M` e `X-MBX-ORDER-COUNT-*`. Perto do limite, ou depois de 429/418, **recusa** em vez de esperar.
- **Sem reenvio às cegas:** só repete depois de `-1021`. Em 5xx, `-1007` ou sem resposta numa escrita, o resultado é "desconhecido" (`kind: "unknown"`).

## Binance WebSocket API: user data stream da conta de negociação (`server/trading/userStream.js`)

- URL por ambiente (`TRADING_WS_URLS`). Hoje: `wss://ws-api.testnet.binance.vision/ws-api/v3`.
- `userDataStream.subscribe.signature` (peso 2) com `apiKey`, `recvWindow`, `timestamp` e `signature` (payload em ordem alfabética), assinados com a chave de negociação. Confirmado na testnet com Ed25519.
- Eventos no envelope `{ subscriptionId, event }`. *Heartbeat* com `session.status` (peso 2) a cada 60 s. A Binance pinga a cada 20 s, e o WebSocket do Node responde sozinho.
- A conexão vale 24 h: é renovada antes. Reconexão com espera crescente. Erro de chave para as tentativas. Limite da Binance: 300 conexões a cada 5 min por IP.

## Binance WebSocket (streams públicos)

Usado pelo tempo real ([tempo-real](../funcionalidades/tempo-real.md)). É gratuito, não pede chave e **não consome o peso** da API REST. O cliente fica em `server/stream/streamClient.js` (`createStreamClient`) e usa o `WebSocket` nativo do Node 22, sem dependência nova. Nunca abra WebSocket da Binance fora dele.

- **Endpoint:** `wss://stream.binance.com:9443/stream` (streams combinados: cada mensagem vem como `{ stream, data }`). Assinatura dinâmica com `{"method":"SUBSCRIBE"|"UNSUBSCRIBE","params":[...],"id":n}`.
- **Limites da Binance:** 5 mensagens enviadas por segundo por conexão (o cliente manda no máximo 1 a cada 250 ms), 1024 streams por conexão (`MAX_STREAMS`), 300 conexões a cada 5 min por IP (o app usa uma, outra enquanto houver alerta de preço ativo, e outra enquanto o livro de ordens da boleta está aberto), conexão encerrada pela Binance com 24 h (o cliente renova com 23 h). Os pings da Binance são respondidos pelo próprio WebSocket do Node.
- **Reconexão:** espera de 1 s, 2 s, 4 s… até 30 s (`reconnectDelay`), reassinando tudo. Conexão que falha antes de abrir também conta (o WebSocket do Node 22 só dispara `error` nesse caso, sem `close`), e a que não abre em 15 s é abandonada. *Watchdog*: 2 min sem mensagens derruba e reconecta (conexão "meio aberta").
- **Só enquanto houver página conectada** em `/live`; sem página, a conexão fecha. A dos [alertas](../funcionalidades/grafico-de-preco/alertas.md) não depende de página: existe enquanto houver alerta de preço ativo.

| Stream | Frequência | Usado em |
|---|---|---|
| `<par>@miniTicker` | ~1 s | preços e 24h da carteira (pares de `priceSymbolsInUSDT`) e USDT/BRL |
| `<par>@depth@100ms` | 100 ms | livro de ordens da boleta (conexão própria; foto em `GET /api/v3/depth?limit=5000`, peso 250) |
| `<par>@kline_<1h\|4h\|1d\|1w\|1M>` | ~2 s | vela em andamento do gráfico aberto |
| `<par>@kline_1m` e `<par>@kline_<tempo>` | ~2 s | alertas de preço (1 min) e de indicador (tempo gráfico do alerta), na conexão própria dos alertas |

**Futuros:** segunda conexão em `wss://fstream.binance.com/market/stream`, com o mesmo cliente e os mesmos limites (a Binance aceita 10 mensagens/s nos futuros). A Binance separou os endpoints de WebSocket dos futuros em `/market`, `/public` e `/private`; o antigo `/stream` aceita a assinatura, mas não manda mais `markPrice` nem `forceOrder`.

| Stream (futuros) | Frequência | Usado em |
|---|---|---|
| `<contrato>@markPrice@1s` | 1 s | mark price e funding previsto (painel de funding) |
| `<contrato>@forceOrder` | até 1 por segundo por contrato (a maior liquidação do segundo) | liquidações ao vivo da Binance (painel e liquidações sobre o gráfico) |

O open interest atual não tem stream: vem de `GET /fapi/v1/openInterest?symbol` (peso 1) a cada 30 s por contrato acompanhado, pelo `fapiGet`.

**Polling dos alertas de ordem:** com alerta de ordem ativo, `alerts/engine.js` lê `/api/v3/account` e `/api/v3/openOrders` a cada 45 s por conta (~2% do limite), com ou sem página. Se algo mudou, busca `allOrders` (peso 20) nos pares envolvidos, até 20 por leitura.

**Polling da conta (tempo real, F4):** com página conectada em `/live` e chave configurada, `services/live.js` busca `/api/v3/account` (peso 20) e `/api/v3/openOrders` (peso 80) a cada 45 s pelo `signedGet` de sempre, com os caches de 15 s. São cerca de 133 de peso por minuto, ~2% do limite. Uma página que conecta de novo confere a conta 10 s depois, se o último *polling* foi há mais de 15 s. Saldo diferente também faz os pares das moedas que mudaram sincronizarem os trades na próxima consulta (`expireTradesFor`: `myTrades` de peso 20 por par, só nessas moedas).

## Binance Futures USDⓈ-M (`https://fapi.binance.com`)

Dados **públicos**, sem chave. O cliente é `fapiGet` em `server/binance/futures.js`.

- **Limites** (separados do spot), controlados por `server/lib/rateLimit.js`:
  - peso de 2400/min, lido de `X-MBX-USED-WEIGHT-1M` (o app espera o minuto virar ao passar de 2000);
  - séries `/futures/data/*`: 1000 requisições a cada 5 min (o app para em 900).
  - Em 429/418, pausa pelo `Retry-After` e tenta de novo uma vez.
  - Esperas acima de 15 s não seguram a requisição: falham na hora com status 429 e a mensagem "Limite de requisições da Binance Futures atingido (tente em Ns)". O painel mostra "indisponíveis".
- Perpétuos: `GET /fapi/v1/exchangeInfo` (cache de 6 h). Filtra `contractType=PERPETUAL`, `quoteAsset=USDT` e `status=TRADING`.
- Moedas de preço muito baixo são negociadas em lotes. `getPerpetualFor(asset)` tenta os prefixos de `LOT_PREFIXES` (`""`, `"1000"`, `"1000000"` e `"1M"`, também usados pelas liquidações reais) e devolve `multiplier` (preço do contrato = preço spot × multiplier).
- Séries `/futures/data/openInterestHist`, `/globalLongShortAccountRatio` e `/topLongShortPositionRatio`: no máximo 500 por requisição e **só 30 dias** de histórico. `futuresDataSeries` pagina para trás com `endTime`.
- `GET /fapi/v1/fundingRate?limit=1000` (cerca de 333 dias), `GET /fapi/v1/premiumIndex` (próximo funding) e `GET /fapi/v1/klines` (mapa de liquidação, em horas).

## Coinalyze (`https://api.coinalyze.net/v1`)

Agregador de derivativos. É **opcional**: só o painel de Liquidações reais usa. A chave gratuita vai no header `api_key`, com limite de cerca de **40 chamadas/min**.

- `GET /exchanges` serve para testar a chave e mapear os códigos das corretoras.
- `GET /future-markets` traz os mercados perpétuos (cache de 24 h).
- `GET /liquidation-history?symbols&interval&from&to&convert_to_usd=true`.
- Os erros chegam com `code`: `COINALYZE_KEY_MISSING`, `COINALYZE_KEY_INVALID` (401), `COINALYZE_RATE_LIMIT` (429) e `COINALYZE_ERROR`.
- **Limite:** `lib/rateLimit.js` usa um limitador por chave, com até 38 requisições por minuto. Em 429, espera o `Retry-After` e tenta de novo uma vez. Esperas acima de 15 s viram `COINALYZE_RATE_LIMIT` na hora.
- O histórico intradiário (1h/4h) da Coinalyze é curto. O app pede 120 dias em 1h e 2 anos em 4h; o diário vai desde 2019.

## Alternative.me (`https://api.alternative.me`)

Fonte do **Crypto Fear & Greed Index** (painel do gráfico de preço). API **pública e gratuita, sem chave**. O cliente é `alternativeGet` em `server/alternativeme/client.js`.

- `GET /fng/?limit=0`: todo o histórico diário, desde fev/2018. `limit=N` traz os N dias mais recentes; a resposta vem do mais novo para o mais antigo, com `value` e `timestamp` (segundos) como texto e a zona em `value_classification`.
- **Limite:** eles informam 60 requisições por minuto. `lib/rateLimit.js` segura em 30; em 429, espera o `Retry-After` e tenta de novo uma vez. Na prática o app faz no máximo 1 chamada a cada 10 min (cache do serviço).
- **Atribuição:** os termos pedem que a fonte seja citada junto do dado. O título do painel mostra "fonte: alternative.me"; mantenha.
- Erros e respostas sem dados viram `{ available: false, reason }` na rota `/fear-greed` (ver [fear-and-greed](../funcionalidades/grafico-de-preco/fear-and-greed.md)).

## mempool.space (`https://mempool.space`)

Fonte do **hashrate** e da **altura dos blocos** da rede Bitcoin (camada custo de mineração do gráfico de preço). API **pública e gratuita, sem chave**. O cliente é `mempoolGet` em `server/mempool/client.js`.

- `GET /api/v1/mining/hashrate/all`: todo o histórico, desde 2009 (cerca de 400 KB). `hashrates` traz um valor por dia (`timestamp` em segundos, `avgHashrate` em H/s); `difficulty` traz cada ajuste de dificuldade (`time` em segundos, `height`).
- **Limite:** eles não publicam um limite fixo. `lib/rateLimit.js` segura em 10 requisições por minuto; em 429, espera o `Retry-After` e tenta de novo uma vez. Na prática o app faz no máximo 1 chamada a cada 6 h (cache do serviço).
- Erros e respostas sem dados viram `{ available: false, reason }` na rota `/mining-cost` (ver [custo-de-mineracao](../funcionalidades/grafico-de-preco/custo-de-mineracao.md)).

## Yahoo Finance (`https://query1.finance.yahoo.com`)

Fonte das velas de **ativos fora da Binance** no gráfico de preço: ações, ETFs, índices, futuros de commodities e câmbio (ex.: MSTR, PETR4.SA, ^GSPC, GC=F, USDBRL=X). Os endpoints são **públicos, sem chave e não oficiais**: o Yahoo não documenta nem garante a API. O cliente é `yahooGet` em `server/yahoo/client.js`, e as conversões puras ficam em `server/lib/yahoo.js`. A rota `/price-chart/:asset` serve as velas de um id `Y:<símbolo>` (`server/services/yahooChart.js`, ver [api.md](api.md)), e `/yahoo/search` e `/yahoo/quotes` servem a aba Yahoo da lista de moedas. Funcionalidade: [ativos-yahoo](../funcionalidades/grafico-de-preco/ativos-yahoo.md); plano e histórico: [spec](../specs/acoes-yahoo-finance.md).

- **Id no app:** `Y:<símbolo>` (ex.: `Y:MSTR`), para nunca colidir com uma moeda da Binance (`parseYahooId`, `yahooId`).
- `GET /v8/finance/chart/{símbolo}?interval&period1&period2&includePrePost=false`: velas OHLCV e o `meta` do ativo (moeda, nome, tipo, fuso, pregão de hoje). Nunca usar `range=max`: ele troca a vela diária por mensal. O histórico inteiro vem com `period1` em 1900 (`HISTORY_START`); com `period1=0` o Yahoo corta em 1970.
- **Retenção por vela** (`YAHOO_INTERVALS`, medida em 24/12/2026): 1m nos últimos 30 dias e no máximo 8 por requisição; 5m/15m/30m nos últimos 60 dias; 1h (`60m`) e 4h nos últimos 730 dias; 1d, 1wk e 1mo desde o começo. O app usa um dia a menos que o limite, porque no limite exato o Yahoo responde 422.
- **Conversão** (`chartToPoints`):
  - tira as linhas com `null`;
  - leva 1d/1w/1M para 00:00 UTC da data da bolsa (o Yahoo marca a abertura do pregão), pelo fuso `exchangeTimezoneName`, com horário de verão;
  - junta a vela "de agora" que o Yahoo acrescenta no fim do 1wk/1mo;
  - no intraday, devolve à vela da grade a última vela fora dela: a "de agora" (mercado aberto, ex.: 00:35 no 15m do câmbio) ou a marcada com o horário do fim do pregão (dia em curso já encerrado, ex.: 18:00 no 4h, dentro da vela das 14:30);
  - converte o volume (em ações) para dinheiro na moeda do ativo;
  - deixa `buyVolume` nulo (sem CVD).
- **Splits** já vêm ajustados no OHLC; dividendos não (correto para o gráfico).
- **Custo por ativo aberto** (`services/yahooChart.js`): a série inteira de uma vela custa 1 requisição (5 no 1m) a cada 1 h (1d/1w/1M) ou 15 min (intraday), mais 1 das velas recentes a cada 60 s enquanto for pedida. Varrer muitos ativos e velas seguidos esbarra no teto de 60 por minuto (o erro diz em quantos segundos tentar).
- **Alertas de preço** (`alerts/yahooFeed.js`): com alerta ativo num ativo do Yahoo, 1 requisição por ativo a cada minuto com o pregão aberto (a cauda de 1 min, a mesma do gráfico), com ou sem página; encerrado, uma conferência a cada 15 min no horário do pregão. Muitos ativos diferentes com alerta somam no mesmo teto de 60 por minuto.
- **1wk/1mo com início no meio do período:** o Yahoo devolve só a vela de hoje, não a do período inteiro. Por isso a semana e o mês correntes saem das velas diárias (`aggregateDaily`).
- `GET /v1/finance/search?q&quotesCount=20&newsCount=0&listsCount=0` (`services/yahooMarket.js`, rota `/yahoo/search`): busca por ticker ou nome. `searchResults` fica só com ações, ETFs, índices, futuros, câmbio e fundos (sem cripto: a Binance já cobre). A busca nem sempre acha o próprio ticker (ex.: `USDBRL=X` → nada; o canônico é `BRL=X`): termo com forma de ticker que não veio é conferido no spark (`tickerResult`). Não acha nome antigo ("micro strategy").
- `GET /v7/finance/spark?symbols=A,B&range=1d&interval=1d` (rota `/yahoo/quotes`): cotação de hoje de vários símbolos (`sparkQuotes`: `regularMarketPrice`, `regularMarketChangePercent`, `currency`). **No máximo 20 símbolos por requisição** (mais que isso: 400 "Number of symbols needs to be less than or equal to 20"); o serviço divide em grupos de 20. Símbolo inexistente some da resposta (sozinho: 404). Com `range=1d`, o `chartPreviousClose` às vezes repete o preço de agora (ex.: GC=F), por isso a variação vem de `regularMarketChangePercent`.
- O `/v7/finance/quote` responde **401** sem cookie/crumb: não usar.
- **User-Agent obrigatório:** sem ele o Yahoo responde 429. O cliente manda `Mozilla/5.0`.
- **Limite:** desconhecido. Em 24/12/2026, 40 requisições seguidas passaram. `lib/rateLimit.js` segura em 60 por minuto; em 429, espera o `Retry-After` e tenta de novo uma vez. Timeout de 15 s.
- **Erros** em PT-BR: 422 → "Período indisponível no Yahoo Finance: …"; 404 → "Ativo não encontrado no Yahoo Finance: …"; rede ou timeout → "Yahoo Finance indisponível: …".
- **Riscos:** a API pode mudar de formato, passar a exigir cookie ou bloquear, e os termos do Yahoo não autorizam formalmente o uso automatizado. Por isso o uso é pessoal e local, com cache, e os dados nunca são redistribuídos. Plano B na spec.

## Bibliotecas por CDN (`public/index.html`)

| Biblioteca | Versão | Global | Uso |
|---|---|---|---|
| Chart.js | 4.4.1 (UMD) | `Chart` | aba Gráficos de Distribuição |
| TradingView Lightweight Charts | 5.0.8 (standalone) | `window.LightweightCharts` | gráfico de preço (séries, painéis, primitives, markers) |
| Google Fonts – Manrope | — | — | fonte (importada em `core/base.css`) |

A licença do Lightweight Charts (Apache-2.0) exige atribuição, que fica ligada por `attributionLogo: true` em `chart/createChart.js`. Sem internet, os gráficos não carregam: se `window.LightweightCharts` não existir, o gráfico de preço simplesmente não é criado.

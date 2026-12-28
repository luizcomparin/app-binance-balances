---
titulo: Ativos do Yahoo Finance no gráfico de preço
resumo: Ações, ETFs, índices, futuros de commodities e câmbio fora da Binance (ex.: MSTR, PETR4.SA, ^GSPC, GC=F, USDBRL=X) abertos no gráfico de preço com velas do Yahoo Finance, histórico longo, moeda nativa, aba Yahoo na lista de moedas e última vela atualizada a cada 60 s com o pregão aberto e alertas de preço vigiados pelo server; o que é de conta, futuros ou cripto fica desligado com o motivo.
arquivos: [server/alerts/yahooFeed.js, server/yahoo/client.js, server/lib/yahoo.js, server/services/yahooChart.js, server/services/yahooMarket.js, server/services/priceChart.js, public/components/price-chart/yahooAsset.js, public/components/price-chart/yahooRefresh.js, public/components/price-chart/binanceOnly.js, public/components/price-chart/chartQuote.js, public/components/price-chart/watchlist.js, public/components/price-chart/watchlistStore.js, public/components/price-chart/watchlistSearch.js, public/components/price-chart/assetPicker.js, public/components/price-chart/PriceChartPanel.js]
rotas: [GET /price-chart/:asset, GET /yahoo/search, GET /yahoo/quotes]
eventos: [TAB_CHANGED]
storage: [priceChartWatchlistAssets, priceChartWatchlistTab, priceChartYahooMeta, priceChartAsset]
---

# Ativos do Yahoo Finance no gráfico de preço

Este doc é a porta de entrada da funcionalidade. Os detalhes ficam nos docs de cada parte, linkados em cada seção. Plano, decisões, achados contra o Yahoo de verdade e histórico: [spec acoes-yahoo-finance](../../specs/acoes-yahoo-finance.md) (concluída: primeira entrega e a E6, alertas de preço).

## O que faz

- Na lista de moedas ao lado do gráfico, a aba **Yahoo** (ao lado da **Binance Spot**) guarda ações dos EUA e do Brasil, ETFs, índices, futuros de commodities e câmbio. O "+" busca no Yahoo por ticker ou nome ("MSTR", "petrobras", "gold", "ibovespa"); a lista tem pesquisa, ×, cor de indicação, arrastar para ordenar, preço e variação do pregão (atualizados a cada 60 s).
- Clicar num ativo (ou escolhê-lo no seletor do título, que mostra os grupos **Binance Spot** e **Yahoo Finance**) abre o gráfico "MSTR / USD", na **moeda nativa** do ativo (PETR4.SA em BRL).
- **Histórico longo:** a MSTR no diário vai até 11/06/1998, o ^GSPC até 1927. Splits já vêm ajustados.
- **Velas:** só as que o Yahoo dá prontas: 1m, 5m, 15m, 30m, 1h, 4h, 1d, 1w e 1M, e as [montadas pelo app](velas-e-timeframe.md#velas-montadas-pelo-app) (2 e 3 semanas; 2, 3, 6 e 12 meses). As outras somem do menu, e uma vela salva que não existe vira a mais próxima.
- Funcionam como nas criptos: médias móveis, Bollinger, média do volume, RSI, MACD, volume (em dinheiro, na moeda do ativo), desenhos, régua, replay, layouts, faixa estatística (em pregões) e projetor de médias.
- **Desligado com o motivo** ("só para moedas da Binance"): preço médio, ordens, DCA, simulador, médios projetados, mapa de liquidação, OI, long/short, funding, CVD, liquidações reais, Fear & Greed, abas de ordens e boleta. O custo de mineração continua "só no BTC".
- **Alertas de preço** (sobe até, cai até, cruza), com linha no gráfico, som e notificação do Windows, como nas criptos: o server lê as velas de 1 min do Yahoo a cada minuto, só com o pregão aberto. Alertas de indicador e de ordem executada ficam só para moedas da Binance ([alertas](alertas.md#ativo-do-yahoo-finance)).
- Com o pregão aberto e o "Ao vivo" ligado, a **última vela se atualiza a cada 60 s**. Não é stream: anda de minuto em minuto.
- O topo mostra o preço atual, a variação (no dia, na semana ou no mês, conforme a vela) e a fonte "Yahoo Finance". Não há saldo nem P&L: o app só tem a conta da Binance.

## Página (front)

| Parte | Arquivos e funções | Doc |
|---|---|---|
| Id, velas, moeda, registro | `yahooAsset.js`: `isYahooAsset`, `yahooSymbol`, `assetLabel`, `YAHOO_CHART_INTERVALS`, `nearestYahooInterval`, `rememberYahooMeta`/`yahooCurrency` (`priceChartYahooMeta`), `yahooChange`, `hasVolume`, `yahooTypeLabel` | [velas-e-timeframe](velas-e-timeframe.md#ativo-do-yahoo-yahooassetjs) |
| Cotação do título e dos textos | `chartQuote.js`: `quoteOf` (moeda nativa, padrão USD), `pairLabel` (sem o prefixo) | [watchlist-e-seletor](watchlist-e-seletor.md#cotação-do-gráfico-chartquotejs) |
| Gráfico | `PriceChartPanel.js`: `fitIntervalToAsset`, `updateIntervalAvailability`, `rememberYahooAsset`, `updateAssetAvailability`, `yahooInfoHtml`, `refreshYahooLatest`; `setLiveChart(null, …)` para id `Y:` | [README do gráfico](README.md#ativo-do-yahoo-finance) |
| Camadas desligadas | `binanceOnly.js` (`lockChip`, textos), chamado por `updateAssetAvailability()` | [README do gráfico](README.md#ativo-do-yahoo-finance) e a seção "Ativo do Yahoo Finance" de cada camada |
| Lista de moedas, busca e seletor | `watchlist.js` (abas, `showTabOf`, timer de cotações), `watchlistStore.js` (campo `yahoo`, `MAX_YAHOO`, `loadYahooQuotes`), `watchlistSearch.js` (busca com debounce), `assetPicker.js` (grupos) | [watchlist-e-seletor](watchlist-e-seletor.md#aba-yahoo) |
| Atualização da última vela | `yahooRefresh.js`: `sessionState`, `yahooRefreshDue`, `mergeLatestPage` | [tempo-real](../tempo-real.md#ativo-do-yahoo-finance-atualização-periódica) |

Ids do DOM: os mesmos do gráfico e da lista; as abas da lista e os grupos do seletor estão em [watchlist-e-seletor](watchlist-e-seletor.md).

## Server

- `GET /price-chart/:asset` com `:asset` = `Y:<símbolo>` (`validChartAsset`) → `buildPriceChart` → `buildYahooChart` (`services/yahooChart.js`) → `yahooGet` (`server/yahoo/client.js`) → `/v8/finance/chart`. Conversão em `server/lib/yahoo.js` (`chartToPoints`, `chartMeta`, `aggregateDaily`, `pageOf`).
- `GET /yahoo/search?q=` → `searchYahoo` (`services/yahooMarket.js`) → `/v1/finance/search` (+ `/v7/finance/spark` para conferir um ticker que a busca não trouxe).
- `GET /yahoo/quotes?ids=` → `yahooQuotes` → `/v7/finance/spark`, em grupos de 20.
- Alertas de preço (`POST /alerts` com `asset: "Y:…"`, só `kind: "price"`) → `alerts/yahooFeed.js` → `yahooRecentCandles` (a cauda de 1 min do gráfico, 60 s) a cada minuto com o pregão aberto (`pollDue` → `yahooRefreshDue`). Ver [alertas](alertas.md#ativo-do-yahoo-finance).
- As demais rotas com `:asset` (conta, futuros, liquidações, negociação) **recusam** id `Y:` com 400, de propósito: rede de segurança caso o front peça.

Parâmetros e respostas: [api.md](../../referencia/api.md). Endpoints, limites conhecidos, User-Agent e riscos do Yahoo: [integracoes-externas](../../referencia/integracoes-externas.md#yahoo-finance-httpsquery1financeyahoocom).

## Fluxo de dados

1. Na aba Yahoo, o "+" chama `fetchYahooSearch` → `/yahoo/search`; o ativo escolhido entra no campo `yahoo` de `priceChartWatchlistAssets`, e nome e tipo vão para `priceChartYahooMeta`.
2. Com a lista do Yahoo na tela, `loadYahooQuotes` → `/yahoo/quotes` a cada 60 s (nunca pelo `/live`); a moeda da resposta vai para o registro.
3. Abrir o ativo (`openPriceChart("Y:MSTR")`) seleciona a aba dele, ajusta a vela (`fitIntervalToAsset`), desliga o que não se aplica (`updateAssetAvailability`) e pede as velas pelo funil de sempre: `getKlines` → `fetchKlines` → `/price-chart/Y%3AMSTR`.
4. O server devolve a página de velas cortada da série inteira em cache, mais `quote`, `name`, `instrumentType`, `timezone`, `priceHint` e `session`. O front grava a moeda (`rememberYahooAsset`) e o pregão (`view.yahooSession`).
5. Arrastar para o passado pede páginas com `before`, até a página curta (começo do histórico).
6. A cada 60 s, `refreshYahooLatest` decide por `yahooRefreshDue` se recarrega a página mais recente e a encaixa com `mergeLatestPage`.

## Regras de negócio e fórmulas

- **Id `Y:<símbolo>`**, regex fechada (`^Y:[A-Z0-9.^=\-]{1,20}$`, igual no server e no front): nunca colide com moeda da Binance em desenhos, caches, lista e layouts.
- **Moeda nativa** (`meta.currency`), sem conversão para USDT.
- **Velas diárias, semanais e mensais às 00:00 UTC da data da bolsa** (o Yahoo marca a abertura do pregão); a semana e o mês correntes saem das velas diárias.
- **Volume em dinheiro** = ações × fechamento; sem `buyVolume` (sem CVD). Ativo sem volume (câmbio) → painel de volume indisponível.
- **Faixa estatística:** 252 pregões por ano (`TRADING_DAYS_PER_YEAR`), contada em pregões.
- **Variação do topo** (`yahooChange`): pelas próprias velas (a anterior do 1d para cima; a última de um dia anterior no intraday). Na lista, a variação vem de `regularMarketChangePercent`.
- **Recarga da última vela:** pregão aberto → a cada 60 s; encerrado → uma vez 1 min depois do fim e, nos dias seguintes, uma conferência a cada 15 min no horário do pregão (o Yahoo mantém o pregão antigo até o novo começar). O porquê de cada escolha está nas decisões da spec e em [decisoes.md](../../decisoes.md).

## Cache e estado persistido

- Server ([cache.md](../../referencia/cache.md)): série inteira 1 h (1d/1w/1M) ou 15 min (intraday); velas recentes 60 s; busca 10 min por termo; cotações 60 s por grupo de 20.
- `localStorage` ([armazenamento-local.md](../../referencia/armazenamento-local.md)): `priceChartWatchlistAssets` (campo `yahoo`, entra nos layouts), `priceChartWatchlistTab` (aba da lista, fora dos layouts), `priceChartYahooMeta` (moeda, nome e tipo; cache, fora dos layouts), `priceChartAsset` (aceita `Y:…`). Ordem e cores usam as chaves de sempre.

## Casos de borda e armadilhas

- **API não oficial:** o Yahoo pode mudar o formato, exigir cookie (o `/v7/finance/quote` já exige: não usar) ou bloquear. Tudo isolado em `server/yahoo/` e `server/lib/yahoo.js`, com testes de respostas gravadas. Plano B na spec.
- **Limite local de 60 requisições por minuto** (`createRateLimiter`). O 1m custa 6; varrer muitos ativos e velas seguidos pode esbarrar.
- **Retenção do intraday:** 1m até 29 dias, 5m–30m até 59, 1h/4h até 729. Antes disso a página vem vazia (o replay numa vela intraday antiga fica sem velas, sem erro).
- **Velas antes de 1970** têm `time` negativo e `before` negativo (aceitos no server e no Lightweight Charts).
- **Atraso:** ações dos EUA quase em tempo real; B3 e outras bolsas podem vir com ~15 min de atraso (aviso na dica da fonte). Ainda não conferido num dia de pregão (ver a spec).
- **Datas futuras no eixo e projetor de médias** andam em passos corridos, com fins de semana. Aceito na primeira entrega.
- **Busca por nome antigo** ("micro strategy") não acha nada; a dica sugere o ticker. `USDBRL=X` não vem na busca, mas é conferido no spark.
- **Nunca passar o símbolo sem o prefixo para os serviços de futuros:** `getPerpetualFor("MSTR")` acharia o perpétuo TradFi `MSTRUSDT` da Binance.
- **Alertas:** só de preço, lidos a cada minuto com o pregão aberto (atraso de até ~1 min, mais o do Yahoo). Indicador e ordem executada: `400` no server e desligados no formulário.

## Checklist ao alterar

- Mexeu na conversão, nas janelas ou na paginação do server: `npm test` (`test/server/yahoo.test.js`, `yahooChart.test.js`, `yahooMarket.test.js`) e um teste contra o Yahoo de verdade numa instância própria.
- Nova camada ou painel no gráfico: decidir se vale para ativo do Yahoo; se não, desligá-la em `updateAssetAvailability()` com `lockChip` e fazer a carga voltar logo para id `Y:`.
- Novo pedido do front com a moeda aberta: nunca mandar id `Y:` para rota de conta, futuros ou negociação.
- Novo texto com "USDT" fixo: passar por `quoteOf`.
- Mudou a rota ou a resposta: [api.md](../../referencia/api.md), este doc e o doc da parte.

## Como verificar

1. `npm test` e `node docs/verificar-cobertura.mjs`.
2. `npm run dev`, aba Gráfico de preço, lista de moedas → aba **Yahoo** → "+" → "MSTR" → adicionar e clicar: título "MSTR / USD", menu de velas só com as 9 do Yahoo e as 6 montadas.
3. No 1d, arrastar para o passado até 1998 (julho de 2024 perto de 136: split ajustado).
4. Com todas as camadas ligadas, no DevTools → Rede: nenhum pedido com `Y%3A` fora de `/price-chart` e `/yahoo/`; as camadas de conta e de cripto dizem "só para moedas da Binance".
5. Adicionar PETR4.SA (BRL), ^GSPC, GC=F e USDBRL=X ("este ativo não tem volume"); cor, arrastar, pesquisar, recarregar a página (tudo fica).
6. Num dia de pregão, MSTR em 1m por alguns minutos: a última vela anda a cada 60 s e bate com outra fonte. Com o mercado fechado, nenhuma recarga.
7. Voltar a uma cripto: aba Binance Spot, menu de velas inteiro, camadas e saldo de volta.
8. Com a MSTR aberta, Alertas → o tipo só tem Preço; criar um alerta: "MSTR/USD …" na lista e a linha no gráfico ([alertas](alertas.md#como-verificar), item 9).

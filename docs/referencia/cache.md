---
titulo: Caches e TTLs
resumo: Todos os caches do server e do front, com chave, duração e quando são limpos.
arquivos: [server/lib/cache.js, server/services/cacheReset.js, public/core/clientCache.js]
rotas: []
eventos: []
storage: []
---

# Caches

O app tem **duas camadas de cache**: memória do server, que se perde ao reiniciar, e memória da página, que se perde ao recarregar. Quando um dado parece "velho", a causa costuma ser uma dessas duas.

## Server

`cached(key, ttl, fn)` (`server/lib/cache.js`) memoiza a **promise**. Chamadas simultâneas com a mesma chave compartilham a mesma requisição, e erros saem do cache na hora. `clearCache()` apaga tudo e é chamado quando a chave da Binance ou da Coinalyze muda.

**Por conta:** as chaves de dados de conta (`account`, `openOrders`, `allOrders:*`, `assetTrades:*`, `tradeHistory`) levam o prefixo da conta exibida (`main:` / `trade:`, `accountKey`), assim como o cache incremental de trades (`"conta:SÍMBOLO"`) e as fotos de saldos e posições. Os dados de mercado são compartilhados. Ver [contas](../funcionalidades/contas.md).

| Dado | Chave `cached` / estrutura | TTL | Onde |
|---|---|---|---|
| Conta (`/api/v3/account`) | `account` | 15 s | `binance/account.js` |
| Ordens abertas | `openOrders` | 15 s | `binance/account.js` |
| `allOrders` por símbolo | `allOrders:<SYMBOL>` | 60 s | `binance/account.js` |
| `myTrades` por símbolo | `Map tradesCache` (fora do `cached`) | incremental: 5 min (com trades), 30 min (sem), única vez (par não negociável) | `binance/account.js` |
| Cotações | `prices` | 15 s | `binance/market.js` |
| Ticker 24h | `tickers24h` | 15 s | `binance/market.js` |
| `exchangeInfo` spot | variável de módulo | 6 h | `binance/market.js` |
| `exchangeInfo` futures (perpétuos) | variável de módulo | 6 h | `binance/futures.js` |
| Fechamentos diários p/ conversão | `Map dailyRateCache` | 1 dia (recarrega se precisar de data mais antiga) | `services/tradeHistory.js` |
| Histórico de trades da carteira | `tradeHistory` | 15 s | `services/tradeHistory.js` |
| Trades de uma moeda | `assetTrades:<ASSET>` | 30 s | `services/assetTrades.js` |
| Posição depois de cada trade (replay) | `positionHistory:<ASSET>` | 30 s | `services/positionHistory.js` |
| Velas | `chart:<SYMBOL>:<interval>:<limit>:<before>` | 60 s | `services/priceChart.js` |
| Velas do Yahoo: série inteira | `yahoo:history:<símbolo>:<interval>` | 1 h (1d/1w/1M); 15 min (intraday) | `services/yahooChart.js` |
| Velas do Yahoo: velas recentes (fundidas por cima da série) | `yahoo:tail:<símbolo>:<1d ou interval>` (1d/1w/1M dividem a mesma, de velas diárias) | 60 s | `services/yahooChart.js` (também a de 1 min dos alertas de preço, `yahooRecentCandles`) |
| Busca do Yahoo (`/yahoo/search`) | `yahoo:search:<termo em minúsculas>` | 10 min | `services/yahooMarket.js` |
| Cotações do Yahoo (`/yahoo/quotes`) | `yahoo:spark:<até 20 símbolos, em ordem>` | 60 s | `services/yahooMarket.js` |
| Dados de futuros | `futures:<ASSET>:<period>` | 2 min | `services/futuresData.js` |
| Mapa de liquidação | `liqmap:<ASSET>:real` (com chave da Coinalyze) / `liqmap:<ASSET>:est` (sem) | 5 min | `services/liquidationMap.js` |
| Liquidações reais | `liquidations:<ASSET>:<interval>` | 5 min | `services/liquidations.js` |
| Mercados da Coinalyze | `coinalyze:markets` | 24 h | `services/liquidations.js` |
| Fear & Greed Index | `fearGreed` | 10 min | `services/fearGreed.js` |
| Custo de mineração do BTC | `miningCost` | 6 h | `services/miningCost.js` |
| `exchangeInfo` do par no ambiente de negociação (testnet) | `trading:<env>:exchangeInfo:<SYMBOL>` | 10 min | `services/trading.js` |
| Taxas da conta de negociação no par | `trading:<env>:commission:<SYMBOL>` | 10 min | `services/trading.js` |

**Tempo real:** o `marketStore` (`server/stream/marketStore.js`) guarda o último preço de cada par acompanhado e a vela em andamento. Não tem TTL. Preço: vale o mais novo entre o stream e a foto REST (`overlayLivePrices` compara com o horário da busca). Vela: a do stream só é usada se tiver menos de 30 s (`LIVE_FRESH_MS`). Por cima do cache, `/balances`, `/positions` e a página mais recente de `/price-chart` usam o valor ao vivo quando ele existe. Assim, o cache de 15–60 s não deixa a foto atrás do tempo real. O *polling* da conta do tempo real (a cada 45 s) usa os mesmos caches de 15 s de `account` e `openOrders`. Quando algo muda na conta, o *polling* também apaga do cache do server os históricos da conta (`clearCacheWhere` nas chaves `allOrders:*` e `assetTrades:*`), para as abas de histórico do gráfico mostrarem a ordem nova na hora. Quando um saldo muda, `expireTradesFor(moedas)` (`binance/account.js`) zera o `lastSync` dos pares com essas moedas como base, para o P&L e as executadas pegarem o trade novo sem esperar os 5 min. Os últimos saldos (`wallet.js`) e a última carga de posições (`positions.js`) ficam em memória para o tempo real recalcular, e são apagados na troca da chave da Binance.

**Livro de ordens:** `services/orderBook.js` guarda em memória o livro de cada par aberto na boleta, mantido pelo stream. Não usa `cached()`, porque a foto (peso 250) precisa ser nova para encaixar nos eventos; ela é dividida entre as páginas e descartada 10 s depois da última fechar.

`clearTradesCache()` (trades) só roda quando muda a chave da **Binance**. O botão **Limpar cache** do topo (`POST /cache/clear` → `clearAllCaches()` em `services/cacheReset.js`) chama `clearCache()` e `expireTradesCache()`, que zera o `lastSync` dos pares com trades (a próxima consulta busca só os trades novos; pares sem trades e os que não negociam mais mantêm o intervalo, para não refazer centenas de consultas de peso 20). `dailyRateCache` e os `exchangeInfo` nunca são limpos, porque são dados de mercado.

## Página

Todos os caches de dados da página são criados com `createClientCache(ttl)` (`public/core/clientCache.js`), que espelha o `cached()` do server:
- cada valor vale `ttl` ms (número, ou função da chave quando o TTL muda por chave);
- `load(key, fn, { fresh, keep })` reaproveita o valor válido, faz chamadas simultâneas com a mesma chave compartilharem a mesma promise, não guarda erros, e `keep(valor)` decide o que fica (ex.: só respostas com dados);
- `get` (valor válido), `peek` (último valor, mesmo vencido: para mostrar o antigo quando a busca falha), `set`, `update` (troca o valor sem renovar a validade: dado ao vivo encaixado), `expire` (vence mas mantém para `peek`), `delete`, `deleteWhere(pred)` e `clear`.

Cache de dado novo: crie um `createClientCache` no módulo dono e registre-o na tabela abaixo (não crie `Map` com `at` à mão).

| Dado | Cache (`createClientCache`) e chave | TTL | Onde |
|---|---|---|---|
| Velas (página mais recente) | `klinesCache` `asset\|interval\|` | 60 s | `price-chart/chartData.js` (também as velas dos intervalos fixos das médias, `fixedIntervalData.js`) |
| Velas (páginas antigas, `before`) | idem `asset\|interval\|before` | 10 min | `price-chart/chartData.js` |
| Suas ordens executadas (todas) | `myOrdersCache` (chave única `all`) | 60 s; o Atualizar vence (`expire`) e, se a busca falhar, fica a lista antiga | `price-chart/chartData.js` |
| Ordens abertas por moeda | `openOrdersCache` | 60 s (falhas não entram; com dado vencido, a falha devolve o antigo marcado `stale`) | `price-chart/chartData.js` |
| Mapa de liquidação | `liqCache` por moeda | 2 min | `PriceChartPanel.js` |
| Dados de futuros | `futCache` `asset\|período` | 2 min (`FUT_CACHE_MS`); o tempo real troca o valor (`update`) sem renovar | `PriceChartPanel.js` |
| Liquidações reais | `liqRealCache` `asset\|vela` | 5 min (só sucesso ou `no-market`); idem | `PriceChartPanel.js` |
| Fear & Greed Index (painel do gráfico **e** sinais) | `fearGreedData.js` (chave única) | 10 min (`FNG_CACHE_MS`); o Atualizar busca de novo (`fresh`); se a busca falhar, fica a última resposta boa | `price-chart/fearGreedData.js` |
| Custo de mineração do BTC | `view.mining` (um só, vale para todas as velas) | 1 h (`MINING_CACHE_MS`); na recarga, a faixa antiga fica na tela até a nova chegar | `PriceChartPanel.js` |
| Histórico dos sinais ("o que aconteceu depois") | `historyCache` (por moeda) | 6 h (`HISTORY_CACHE_MS`); o "Atualizar" do topo não refaz | `signals/signalsPanel.js` |
| Funding e liquidações diárias dos sinais | `optionalCache` (chave `funding\|MOEDA` / `liquidations\|MOEDA`) | funding 10 min, liquidações 30 min (`OPTIONAL_CACHE_MS`); só respostas com dados ou "sem contrato"; o "Atualizar" do topo ignora, e `COINALYZE_KEY_CHANGED` limpa as liquidações | `signals/signalsPanel.js` |
| Histórico de ordens | `hist.cache` por moeda | 60 s | `orderHistoryTable.js` |
| Histórico de trades | `st.cache` por moeda | 30 s | `tradeHistoryTable.js` |
| Posições | `request` em andamento (dedupe) | — (só evita chamadas paralelas) | `core/positions.js` |

Para descartar **tudo** (server e página), use o botão **Limpar cache** do topo: ele apaga o cache do server e recarrega a página, o que zera todos os caches da tabela acima. Aba, moeda e camadas voltam como estavam (URL e `localStorage`).

Os botões "Recarregar" das abas e o "Atualizar" do topo refazem o fetch, mas o server ainda pode responder do cache dele (15 s ou mais). Isso é intencional, para poupar o peso da API. O "Atualizar" também descarta o cache do cliente da moeda aberta no gráfico de preço (velas mais recentes, ordens abertas, `myOrdersCache`, `hist.cache`, o cache de trades, `liqCache`, `futCache` e `liqRealCache`); as páginas antigas de velas ficam. As camadas ligadas recarregam na hora; as desligadas carregam frescas quando forem ligadas (`refreshLayers` em `PriceChartPanel.js`). O Fear & Greed, que não é da moeda, também recarrega no "Atualizar" se estiver ligado, e o custo de mineração também, se estiver ligado e o BTC aberto.

# Plano: tempo real (preços, gráfico e conta)

> **Situação (dezembro de 2026):** fases F0 a F5 e as pendências de código concluídas. Falta só a **verificação no navegador** (itens marcados abaixo): a interface não tem testes automáticos, e as sessões em que isto foi feito não tinham navegador disponível. Ver também "Como verificar" em [funcionalidades/tempo-real.md](../funcionalidades/tempo-real.md).

Plano de trocar o modo "foto" (REST + botão Atualizar) por atualização em tempo real, com o progresso de cada fase. O que já está pronto está documentado em [funcionalidades/tempo-real.md](../funcionalidades/tempo-real.md).

## Ponto de partida (dezembro de 2026)

Tudo era foto. Nada se atualizava sozinho, só no **Atualizar** ou ao trocar de moeda ou de vela. A mesma informação vinha de fontes diferentes, com TTLs e momentos de carga diferentes:

- **Preço de uma moeda: quatro fontes.** A cotação de `/balances` (cache de 15 s), o fechamento da última vela (60 s no server + 60 s na página), `state.usdtBrlPrice` e o mark price da fapi. Isso causou o bug "preço da watchlist ≠ preço do gráfico", remendado com `withLivePrice` (`watchlist.js`).
- **Cerca de 15 caches na página**, cada um com a sua lógica (`chartCache`, `liqCache`, `futCache`, `liqRealCache`, `view.fng`, o `fng` dos sinais, `optionalCache`, `hist.cache`…). Não existe um `cached()` comum, como o do server.
- **Atualização orquestrada à mão:** o `Topbar.refreshAll` chama a função de recarga de cada módulo. Não havia um evento "o preço mudou".

## Decisões (tomadas com a pessoa)

| Decisão | Escolha | Por quê |
|---|---|---|
| Ponte com a Binance | **Server com SSE** (`GET /live`), e não o navegador direto na Binance | Mantém a regra "toda chamada externa passa pelo server" e deixa foto e stream lendo do mesmo estado (`marketStore`) |
| Conta ao vivo (saldos, ordens) | ***Polling*** de `/account` e das ordens abertas | O *user data stream* pede uma requisição que não é GET (regra 3 do AGENTS.md). O *polling* a cada 30–60 s usa menos de 3% do peso |
| Interruptor | Botão **Ao vivo** no topo, lembrado no navegador | Voltar ao modo foto quando quiser |
| Peso na página | Caminho rápido no gráfico + no máximo 1 atualização por segundo + pausa com a aba escondida | O custo está em redesenhar, não nos dados (poucos KB/s) |

## O que dá para ter em tempo real de graça

| Fonte (sem custo, sem chave) | Frequência | O que alimenta | Fase |
|---|---|---|---|
| Spot `<par>@miniTicker` | ~1 s | preços, 24h, valor da carteira, P&L não realizado, USDT/BRL, watchlist | F1 ✅ |
| Spot `<par>@kline_<vela>` | ~2 s | vela em andamento, médias, Bollinger, volume, CVD, RSI, MACD | F2 ✅ (parcial) |
| Futures `<par>@markPrice@1s` | 1 s | mark price, funding previsto da próxima cobrança | F3 ✅ |
| Futures `<par>@forceOrder` | ≤ 1/s por par (amostra) | liquidações chegando ao vivo, complemento da Coinalyze | F3 ✅ |
| fapi REST `/fapi/v1/openInterest` (*polling*) | 30 s | open interest atual | F3 ✅ |
| `/api/v3/account` + `/api/v3/openOrders` (*polling*) | 45 s | saldos, ordens abertas, linhas de ordens no gráfico, marcadores | F4 ✅ |

Ficam como estão: long/short (a Binance só publica em períodos de 5 min), Fear & Greed (diário), custo de mineração (muda a cada bloco) e Coinalyze (só REST, com limite de chamadas).

## Fases e progresso

### F0. Infraestrutura ✅ (dezembro de 2026)

- [x] `server/stream/streamClient.js`: uma conexão, streams combinados, assinatura dinâmica, reconexão com espera crescente, renovação com 23 h e limite de mensagens.
- [x] `server/stream/marketStore.js`: último preço por par e vela atual, `overlayLivePrices`, `liveCandle`.
- [x] `server/services/live.js` + `GET /live` (SSE): hub com *flush* de 1 s e *keep-alive*.
- [x] `public/core/live.js`: `EventSource` único, pausa com a aba escondida, eventos `PRICES_UPDATED`, `CANDLE_UPDATED`, `LIVE_STATUS`.
- [x] Interruptor **Ao vivo** no topo, com bolinha de estado (`liveMode`).
- [x] Testes: `test/server/live.test.js`, `test/public/liveCandle.test.js`, `test/public/liveWallet.test.js`.

### F1. Preços ao vivo ✅ (dezembro de 2026)

- [x] Foto = tempo real: `/balances` e `/positions` sobrepõem os preços do stream (`overlayLivePrices`).
- [x] Carteira e P&L recalculados no server com os últimos saldos e posições (`liveWallet`, `livePositions`), com a mesma fórmula da foto.
- [x] Página: `core/wallet.js` como caminho único (`applyWalletData`, `applyLivePrices`, `mergePositions`).
- [x] Cards do topo, faixa de ativos, tabela e resumo de P&L da aba Saldos, e watchlist.
- [x] Gráficos de distribuição ao vivo: no máximo a cada 30 s, só com a aba visível, sem animação (`withoutAnimation`); ao voltar para a aba, redesenham se houve preço novo.
- [x] Simulação de ordens com o valor de mercado ao vivo de cada ordem (`orderMarketValue`) e simulação de valorização atualizando com o modal aberto.

### F2. Vela ao vivo no gráfico ✅ parcial (dezembro de 2026)

- [x] Kline do par e da vela abertos; o server encaixa a vela ao vivo também na página REST mais recente.
- [x] `chart.tick(points)`: `series.update` da última vela e do último valor das médias e do Bollinger.
- [x] Painéis, sobreposições e "Preço atual" refeitos a cada 5 s e no nascimento de uma vela nova.
- [x] Buraco de velas (`"gap"`) → recarga da página mais recente mantendo a posição.
- [x] Par invertido e USDT/BRL com as mesmas regras do REST (`klineRowToPoint`).
- [ ] **Pendente:** medir o custo por atualização no navegador (meta < 5 ms) com as camadas pesadas ligadas (projetor de médias, mapa de liquidação, painéis de futuros). Se passar, mover a camada para "só no fechamento da vela".
- [x] Sinais recalculados 90 s depois de cada fechamento da vela diária (00:00 UTC), com o Ao vivo ligado (`scheduleDailyRecalc`, `nextDailyCloseAt`).
- [x] `withLivePrice` da watchlist: **fica**, por decisão registrada em [decisoes.md](../decisoes.md). O miniTicker e a vela chegam em momentos diferentes; sem ele, lista e gráfico voltariam a divergir.

### F3. Futuros ao vivo ✅ (dezembro de 2026)

- [x] Segunda conexão (`createStreamClient`) em `wss://fstream.binance.com/market/stream`. A Binance separou os endpoints de WebSocket dos futuros: o antigo `/stream` aceita a assinatura, mas não manda mais nada.
- [x] `<par>@markPrice@1s` → funding previsto da próxima cobrança ("próxima ≈" no título do painel de funding).
- [x] `<par>@forceOrder` → liquidações da Binance somadas às linhas da Coinalyze (painel, bolhas e dado horário das bolhas), só as posteriores ao `generatedAt` do REST, para não contar duas vezes.
- [x] Open interest por *polling* (`/fapi/v1/openInterest`, peso 1) a cada 30 s pelo `fapiGet`, em USDT (contratos × mark price), como ponto ao vivo no fim da série (vela atual do painel de OI).
- [x] Liquidações ao vivo **sem** chave da Coinalyze: painel e bolhas mostram só as da Binance que chegarem desde que foram ligados (`liveOnlyLiquidations`), com aviso no checkbox e no título.
- [x] Mark price e contagem até o próximo funding no título do painel de funding (`fundingCountdownText`).
- [ ] **Pendente:** verificar no navegador com os painéis de funding/OI e as liquidações ligados.

### F4. Conta por *polling* ✅ (dezembro de 2026)

- [x] *Polling* no server (`pollAccount` em `services/live.js`) de `/account` (peso 20) e `/openOrders` (peso 80) a cada 45 s (~2% do peso), só com página conectada, ou seja, **Ao vivo** ligado e aba visível. Ao reconectar, confere em 10 s.
- [x] Detecção pela comparação com o que foi buscado por último (`lib/accountSignature.js`); evento `account` → `ACCOUNT_CHANGED` só quando algo mudou.
- [x] Página busca de novo sem "Carregando...": carteira + P&L, Ordens Abertas, Ordens Executadas, linhas de ordens, marcadores e abas de histórico do gráfico.
- [x] P&L pega o trade novo na hora: `expireTradesFor` nos pares das moedas que mudaram.
- [x] Moeda nova na carteira passa a ter stream no *polling* seguinte.
- [ ] **Pendente:** verificar no navegador com uma ordem real (criar/cancelar pelo app da Binance) — a detecção foi testada com dados reais sem mudança e com testes unitários.
- [x] Conta mudou → o server apaga do cache os históricos da conta (`allOrders:*`, `assetTrades:*`, com `clearCacheWhere`); as abas de histórico mostram a ordem encerrada na hora.

### F5. Padronização ✅ (dezembro de 2026)

- [x] `createClientCache(ttl)` (`public/core/clientCache.js`, testado), espelhando o `cached()` do server: `load` com reaproveitamento, promise compartilhada, erros fora do cache e `keep`; `peek` para mostrar o antigo quando a busca falha; `update` para dado ao vivo. Migrados os 11 caches de dados da página: velas, executadas, ordens abertas, históricos de ordens e de trades, mapa de liquidação, futuros, liquidações reais, Fear & Greed e os caches dos sinais (funding/liquidações e histórico). Comportamento mantido; a única novidade é a deduplicação de chamadas simultâneas onde não havia.
- [x] Um só cache do Fear & Greed (`fearGreedData.js`), usado pelo painel do gráfico e pelos sinais.
- [x] **Preço:** depois da F1, todo preço da página já vem de um só lugar (o `state`, preenchido por `core/wallet.js` pela foto e pelo tempo real). Um `priceOf(asset)` não ganharia nada; o que estava repetido era a conversão para BRL, agora `formatBrl(usdt)` (`core/wallet.js`), usada pelos cards, pela faixa de ativos e pelos gráficos de distribuição.
- [x] Atualizar e TTLs revisados e registrados em [decisoes.md](../decisoes.md): o Atualizar continua (nem tudo é ao vivo), os caches curtos do server continuam (protegem o peso, e a foto já usa os valores ao vivo por cima), e o "Atualizado há X min" some com o tempo real conectado.
- [ ] **Fica de fora:** `view.mining` (custo de mineração) continua como estado do painel, por ter um só consumidor e a regra de manter a faixa antiga na tela durante a recarga.

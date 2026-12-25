---
titulo: Sinais de compra e venda — visão geral
resumo: Mecanismo que lê os indicadores e camadas já existentes nos tempos Diário e Semanal e informa, por paridade, a tendência atual e se o preço está em região provável de fundo ou de topo, listando os sinais presentes.
arquivos: [public/components/price-chart/signals/signals.js, public/components/price-chart/signals/signalHistory.js, public/components/price-chart/signals/signalsPanel.js, public/components/price-chart/signals/signals.css, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/PriceChartPanel.js]
rotas: [GET /price-chart/:asset, GET /fear-greed, GET /futures-data/:asset, GET /liquidations/:asset]
eventos: [COINALYZE_KEY_CHANGED]
storage: []
---

# Sinais de compra e venda

> **Estado: v1 concluída (26/11/2026).** O campo "Sinais" está no cabeçalho do gráfico de preço com todos os sinais planejados e o placar por famílias. Ficaram pendências de decisão e a v2 (varredura de ativos e backtest): ver [planejamento.md](planejamento.md). Este doc continua sendo atualizado a cada mudança.

Documentação exclusiva dos sinais:

| Doc | Conteúdo |
|---|---|
| este | O que é, como aparece na tela, de onde vêm os dados, arquitetura e decisões tomadas |
| [catalogo-de-sinais.md](catalogo-de-sinais.md) | Cada sinal: regra, limiares padrão, fonte, o que indica e em que etapa entra |
| [planejamento.md](planejamento.md) | Etapas da v1 com marcação de concluído, pendências de decisão, preparos da v2 e ideias futuras |
| [calibracao.md](calibracao.md) | O que a varredura do passado mostrou sobre cada sinal e sobre o placar; por que a regra é por famílias |

## O que é

Um campo informativo **por paridade** no gráfico de preço. Ele não prevê nem recomenda: mostra quais sinais estão presentes agora e que padrão eles formam. Responde a três perguntas:

1. **Tendência atual:** alta, baixa ou lateral, no Diário e no Semanal.
2. **Região:** sobrevendido, fundo provável (sobrevendido com o RSI semanal a favor), neutra ou sobrecomprado, com um placar de confluência por grupos de sinais ("3 de 5 grupos apontam fundo").
3. **Quais sinais estão ativos:** cada um com o valor, há quantas velas está ativo e, quando há histórico, em que percentil o valor atual fica.
4. **O que aconteceu depois, no passado desta moeda:** para cada sinal ativo e para a região, quantas vezes isso já aconteceu e o que o preço fez 30 e 90 dias depois.

**Tempos gráficos:** Diário (D) e Semanal (S), **sempre**, qualquer que seja a vela na tela (como a [faixa estatística](../funcionalidades/grafico-de-preco/faixa-estatistica.md), que usa sempre velas diárias). 4h e Mensal ficam como refinamento futuro, numa visão alternativa, para não virar excesso.

## Como aparece na tela

- **Campo resumido "Sinais"** (`#price-chart-signals`) no cabeçalho do gráfico, na ponta direita da linha das informações de preço (`#price-chart-info`). Três pílulas:
  - **D** e **S**: tendência diária e semanal. ▲ verde = alta, ▼ vermelha = baixa, ▬ cinza = lateral, "–" = histórico insuficiente.
  - **Região:** "Sobrevendido 3/5" (verde), "Fundo provável 3/5" (verde mais forte: sobrevendido com o RSI semanal a favor), "Sobrecomprado 3/5" (vermelha) ou "Região neutra" (cinza). Os números são grupos de sinais apontando aquele lado ÷ grupos disponíveis. O `title` de cada pílula traz o detalhe.
- **Clicar no campo abre a janelinha flutuante** (`#price-chart-signals-pop`) logo abaixo dele, alinhada à direita, por cima do gráfico e da watchlist:
  - **Tendência:** uma linha por sinal de tendência.
  - **Fundo ou topo:** o placar ("grupos: fundo 3 · topo 0 · de 5 disponíveis") e os sinais separados por grupo (RSI, Divergência de RSI, Esticagem da média, Sentimento do mercado, Futuros). O grupo que conta para um lado ganha a marca "fundo" ou "topo" ao lado do nome.
  - **O que aconteceu depois:** embaixo de cada sinal de fundo/topo **ativo**, uma linha menor: "Nas 20 vezes anteriores nesta moeda: 30 dias depois, alta em 8 (40%), mediana -1%; 90 dias depois, alta em 12 (60%), mediana +7%." Com menos de 5 vezes, avisa "(pouco para concluir)"; sem nenhuma, "Primeira vez no histórico carregado". A mesma frase aparece para a região, logo abaixo do placar, quando ela é "Sobrevendido", "Fundo provável" ou "Sobrecomprado" (no nível em que está agora: as vezes anteriores de "Fundo provável" contam só os períodos com o RSI semanal a favor). Enquanto a conta roda, aparece "Calculando o que aconteceu nas vezes anteriores...".
  - **Linha de base** no rodapé: o que o preço fez a partir de um dia qualquer da mesma moeda. É a comparação que dá sentido aos números de cada sinal.
  - A janela rola quando os sinais não cabem.
  - Bolinha de cada linha: verde = fundo ou alta; vermelha = topo ou baixa; apagada = sinal não ativo; vazada = indisponível.
  - Rodapé: a hora do cálculo e o aviso de que não é previsão.
- Fecha com clique fora ou Esc.
- **Carregando:** "analisando..." com spinner. No Atualizar do topo, o resultado anterior continua na tela com um spinner ao lado até o novo chegar.
- **Erro de carga:** a pílula vira "indisponíveis" (motivo no `title`), e a janela mostra a mensagem e o botão "Tentar de novo".

## De onde vêm os dados

Tudo sai de rotas e funções **que já existem**. A v1 não cria rota nova no server.

| Fonte | Função / rota existente | Histórico | Uso nos sinais |
|---|---|---|---|
| Velas OHLC + volume | `chartData.getKlines(asset, "1d" \| "1w")` → `GET /price-chart/:asset` | Desde a listagem; 1000 velas por página | Base de tudo |
| Médias móveis | `chart/movingAverage.js` `movingAverage()` | O das velas | Tendência e esticagem |
| RSI (Wilder) | `chart/rsi.js` `rsi()` | O das velas | Sobrecompra/sobrevenda e divergência |
| MACD | `chart/macd.js` `macd()` | O das velas | Tendência e perda de força |
| Bollinger | `chart/bollinger.js` `bollinger()` | O das velas | Ideia futura (aperto, preço fora da banda) |
| CVD / Delta | `chart/cvd.js` `volumeDelta()` | O das velas | Ideia futura (divergência) |
| Volatilidade diária | `volatility.js` `dailyVolatility()` | 365 dias | Ideia futura (movimento em σ) |
| Fear & Greed | `GET /fear-greed` + `chart/fearGreed.js` | Diário desde fev/2018 | Medo/ganância extremos. É do **mercado** (BTC), igual para toda moeda |
| Funding | `GET /futures-data/:asset?period=1d` | As últimas 500 cobranças (cerca de 166 dias com funding a cada 8 h) | Funding extremo. Exige contrato perpétuo |
| Liquidações reais | `GET /liquidations/:asset` (Coinalyze) | Diário desde 2019 | Cascata de longs/shorts. Exige chave da Coinalyze; limite de ~40 chamadas/min |
| Open interest, long/short | `GET /futures-data/:asset` | **Só 30 dias** | Fora da v1: histórico curto demais para D/S |
| Mapa de liquidação estimado | `GET /liquidation-map/:asset` | 30 dias, é estimativa | Fora da v1 |
| Preço médio dinâmico da pessoa | `/positions` | — | Só contexto pessoal, não é sinal de mercado |

Pontos estruturais:

- Os indicadores são **funções puras no front**, hoje calculadas sobre a vela que está na tela. Os sinais chamam as mesmas funções com velas D e S próprias.
- O projeto é ESM (`"type": "module"` no `package.json`), então o server consegue importar essas funções puras. Isso é o que permite a v2 (varredura) reutilizar o núcleo sem reescrever.

## Arquitetura

- **Núcleo puro (implementado):** `public/components/price-chart/signals/signals.js`, sem DOM, sem `fetch` e sem ler o relógio. Recebe as velas D e S e o instante `now` e devolve o resultado. Testado em `test/public/signals.test.js`. Reaproveita `movingAverage`, `rsi`, `macd` e `macdHistogramTones`. Usa `formatUsdShort` de `core/format.js` nos textos. Recebe também as linhas do Fear & Greed e as fontes opcionais dos futuros (funding e liquidações).
  - `analyzeSignals({ asset, daily, weekly, fearGreed, funding, liquidations, now }, cfg?)`: a análise completa.
  - `trendSignal`, `macdSignal`, `rsiSignal`, `rsiDivergenceSignal`, `stretchSignal` `(points, "d" | "w", now, cfg?)`: um sinal cada.
  - `fearGreedSignal(rows, now, cfg?)`: o sinal do Fear & Greed.
  - `fundingSignal(source, now, cfg?)` e `liquidationSignal(source, now, cfg?)`: as fontes opcionais. `source` é `{ rows }` ou `{ reason }` (por que não há dados: `no-perpetual`, `no-market`, `no-key`, `invalid-key`, `error`); o texto do sinal indisponível explica o motivo.
  - `regionOf(signals, cfg?)`: o placar de confluência, contado por família.
  - `SIGNAL_FAMILIES`: as famílias dos sinais de fundo/topo (`key`, `label`, `ids`). `analyzeSignals` grava a família em cada sinal (`family`).
  - `lastClosedIndex`, `streak`, `percentileRank`, `midRank`: auxiliares.
  - `SIGNAL_DEFAULTS`: os limiares fixos da v1. As funções aceitam outra configuração no último parâmetro (os testes usam médias curtas).
- **Histórico (implementado):** `public/components/price-chart/signals/signalHistory.js`, puro, testado em `test/public/signalHistory.test.js`.
  - `signalHistory(input, { now, shouldStop, pause })`: percorre as velas diárias (a partir da 60ª) e, para cada dia já fechado, calcula os sinais de fundo/topo e o placar **só com o que existia até aquele dia** (`extremeStatesAt`; a vela semanal em andamento é refeita por `weeklyAsOf`, e Fear & Greed, funding e liquidações são lidos no último instante do dia, não às 00:00 do seguinte). Devolve `[{ t, close, on: { id: lado } }]`; a chave `region` (`REGION_KEY`) guarda o placar do dia, e `region-strong` (`STRONG_KEY`), os dias em que a região de fundo estava no nível forte. Leva cerca de 2 s para 8 anos, então trabalha em fatias de 12 ms e devolve o controle à página entre elas; `shouldStop` interrompe (troca de moeda).
  - `outcomeStats(days)`: por sinal e por lado, as "vezes" (dias de ativação depois de mais de 14 dias apagado; ativações coladas contam como uma) e, 30 e 90 dias depois de cada uma, quantas terminaram em alta, a mediana, a pior e a melhor. Também a linha de base de todos os dias.
  - `outcomeText(stat)` e `baseText(base)`: as frases da janela.
  - `HISTORY_DEFAULTS`: horizontes (30 e 90 dias), intervalo entre ativações (14 dias), mínimo de vezes para não avisar (5).
- **Painel (implementado):** `public/components/price-chart/signals/signalsPanel.js`, com o estado próprio (`view`: moeda, resultado, erro, carregando) e o desenho. Estilos em `signals/signals.css` (importado em `public/index.css`); o HTML do campo fica em `PriceChartPanel.html`.
  - `initSignalsPanel()`: liga o clique do campo, o clique fora, o Esc e o "Tentar de novo". Chamada em `initPriceChartPanel()`.
  - `showSignalsAt(asset, corte)` / `endSignalsReplay()`: os sinais como eram numa data, no [replay do gráfico](../funcionalidades/grafico-de-preco/replay.md). Cortam tudo na data com `inputAsOf` e `daysUntil` (`signalHistory.js`).
  - `loadSignals(asset)`: carrega as velas e chama `analyzeSignals`. Chamada em `openPriceChart()` (troca de moeda), em `refreshPriceChart()` (Atualizar do topo, depois de `invalidateAssetCache`) e, com o **Ao vivo** ligado, 90 s depois de cada fechamento da vela diária (00:00 UTC; `scheduleDailyRecalc` com `nextDailyCloseAt` de `liveCandle.js`: os 90 s deixam vencer o cache de velas da página). Um `requestId` descarta a resposta de uma moeda que já foi trocada.
  - Fica fora do `PriceChartPanel.js`, que já é grande (ver [debitos-tecnicos](../debitos-tecnicos.md)): lá só existem o import e as três chamadas.
- **Carga dos dados:** independente das camadas ligadas e da vela na tela.
  - Velas `1d`: até 3 páginas de 1000 (`DAILY_PAGES`, cerca de 8 anos), das mais recentes para trás, para o percentil da esticagem. Para na primeira página incompleta (início do histórico).
  - Velas `1w`: 1 página, que cobre todo o histórico da Binance.
  - Tudo por `chartData.getKlines`, com o cache que já existe: a página recente vale 60 s e as antigas, 10 min. Com o gráfico em D ou S, a página recente é a mesma do gráfico (sem chamada extra).
  - Fear & Greed: `GET /fear-greed` pelo cache compartilhado com o painel do gráfico (`loadFearGreed` de `fearGreedData.js`, 10 min; `loadFearGreedRows` pega as linhas). É do mercado, então uma carga serve a todas as moedas. O Atualizar do topo busca de novo (`loadSignals(asset, { fresh: true })`). Se a fonte falhar, os outros sinais saem normalmente e o do Fear & Greed fica indisponível; numa recarga que falha, ficam as linhas que já estavam.
  - Funding: `fetchFuturesData(asset, "1d")` (`GET /futures-data`, campo `funding`), cache de 10 min por moeda.
  - Liquidações: `fetchLiquidations(asset, "1d")` (`GET /liquidations`, soma das 3 corretoras), cache de **30 min** por moeda. Os dados são diários e cada moeda custa uma chamada à Coinalyze por corretora (limite de ~40/min): com o cache longo, trocar de moeda várias vezes não esgota o limite.
  - Essas duas passam por `loadOptional`, que nunca derruba os outros sinais: devolve `{ rows }` ou `{ reason }`. Só ficam em cache as respostas com dados e os "não existe" (`no-perpetual`, `no-market`); sem chave ou com erro, tenta de novo na próxima carga.
  - Histórico: `loadHistory` roda depois que os sinais já estão na tela, com as mesmas séries. Fica 6 h em cache por moeda (`historyCache`), e o Atualizar do topo não o refaz, porque o passado não muda.
  - O Atualizar do topo (`fresh`) ignora os outros caches deste módulo. `COINALYZE_KEY_CHANGED` (chave salva ou removida) limpa o cache de liquidações e recalcula.

Formato do resultado de `analyzeSignals`:

```js
{
  asset: "BTC",
  generatedAt: 1764000000000,
  trend: { d: "up" | "down" | "side", w: "up" | "down" | "side" },
  // placar de confluência, em FAMÍLIAS de sinais; signals = a mesma contagem sinal a sinal
  // strong: região de fundo com o RSI semanal a favor (na tela, "Fundo provável" em vez de "Sobrevendido")
  region: { side: "bottom" | "top" | "neutral", strong: false, bottom: 3, top: 0, of: 5, signals: { bottom: 4, top: 0, of: 9 } },
  signals: [{
    id: "rsi-d",            // identificador estável
    group: "trend" | "extreme" | "context",
    family: "rsi",          // família no placar (rsi, div, stretch, sentiment, futures); null nos de tendência
    timeframe: "d" | "w" | null,
    available: true,        // false + reason quando a fonte falta (sem chave, sem perpétuo, pouco histórico)
    active: true,
    side: "bottom" | "top" | "up" | "down" | null,
    value: 27.4,            // valor atual do indicador
    bars: 3,                // há quantas velas FECHADAS seguidas está ativo
    forming: false,         // true: ativo só na vela em formação (bars = 0)
    percentile: 4,          // posição do valor atual no histórico da própria moeda (só na esticagem)
    details: { ... },       // números de apoio do sinal (médias, inclinação, extremos da esticagem)
    text: "RSI diário em 27,4: sobrevendido há 3 dias",
  }],
}
```

## Regras gerais

- **Vela em formação:** o valor e o estado "ativo" de cada sinal usam a última vela, mesmo em andamento, para o campo refletir o preço de agora. Já o "há N velas" (`bars`) conta só velas **fechadas** seguidas. Um sinal ativo com `bars = 0` vem com `forming: true` e o texto "na vela em formação": ainda não foi confirmado por um fechamento. A última vela conta como fechada quando `time + duração ≤ now`.
- **Calculável no passado:** as funções recebem as velas e o `now`. Para analisar uma data antiga (backtest), basta passar as velas até ela.

- **Limiares fixos na v1**, com padrões razoáveis (ver o [catálogo](catalogo-de-sinais.md)). Tornar configurável é ideia futura.
- **Percentil em vez de valor absoluto** sempre que houver histórico: "o preço está mais esticado que em 96% do histórico desta moeda" vale para BTC e para altcoin; "50M liquidados" não.
- **Fonte ausente não conta contra.** Sem chave da Coinalyze, sem contrato perpétuo ou com histórico insuficiente, o sinal aparece como "indisponível" (com o motivo) e sai do denominador do placar.
- **Confluência, não alerta único.** Um sinal isolado erra muito; a leitura é o conjunto.
- **O placar conta famílias, não sinais soltos.** Sinais que medem a mesma coisa (RSI diário e semanal, esticagem diária e semanal) acendem juntos; contados um a um, "fundo provável" aparecia com 3 sinais de 9 e não dizia nada. As famílias são RSI, divergência de RSI, esticagem da média, sentimento do mercado (Fear & Greed) e futuros (funding e liquidações). A região vira "sobrevendido" ou "sobrecomprado" com 3 ou mais famílias de um lado e no máximo 1 do outro. Ver [calibracao.md](calibracao.md).
- **A região de fundo tem dois níveis.** "Sobrevendido" é a região comum. Ela vira "Fundo provável" quando, entre os sinais de fundo ativos, está o RSI semanal sobrevendido (`rsi-w`) ou a divergência de alta semanal (`rsi-div-w`) (`region.strong`, `strongBottomIds`). Foram os únicos sinais que se sustentaram dentro e fora da amostra na análise de pesos; a alternativa de somar pesos numéricos não ganhou da contagem simples (ver [calibracao.md](calibracao.md#pesos-para-os-sinais-fortes-análise)). "Fundo provável" é raro: no histórico carregado, de 2 a 4 vezes por moeda em BTC, ETH e XRP.
- **O lado de topo se chama "Sobrecomprado", não "topo provável".** Na varredura da etapa 6, os sinais de topo vieram antes de mais alta, não de queda; o nome descreve o que os sinais medem sem prometer reversão (decisão de 26/11/2026). No código o lado continua `"top"`, e as listas da janela ainda dizem "topo" (ver [calibracao.md](calibracao.md)).
- **Não é previsão.** A janela traz esse aviso, como a faixa estatística e o mapa de liquidação.
- **Só leitura e limites de API:** nenhuma chamada nova fora de `publicGet`/`fapiGet`/`coinalyzeGet`/`alternativeGet`; tudo passa pelas rotas existentes e seus caches.

## Casos de borda e armadilhas

- **Moeda recém-listada:** com menos de 200 velas diárias (ou 50 semanais) a tendência fica "–"; com menos de 365 + 200 diárias (ou 52 + 50 semanais) a esticagem fica indisponível. Esses sinais saem do placar.
- **USDT** abre no par USDT/BRL: os sinais são do dólar em reais. O Fear & Greed (do mercado cripto) entra no placar mesmo assim.
- **Sem chave da Coinalyze:** o sinal de liquidações aparece como "configure a chave da Coinalyze nas Configurações" e sai do placar. **Sem contrato perpétuo:** funding e liquidações ficam indisponíveis.
- **Limite da Coinalyze estourado:** o sinal de liquidações fica "fonte indisponível no momento" e volta na próxima carga (erros não ficam em cache).
- **Funding com pouco histórico:** a rota devolve as últimas 500 cobranças. Com menos de 60 dias, o sinal fica indisponível. Como a comparação é com poucos meses, "entre os mais baixos" quer dizer "dos últimos ~166 dias", e o texto diz o período.
- **USDT (gráfico USDT/BRL):** não tem perpétuo na Binance (funding indisponível), mas a Coinalyze acha um mercado "USDT" em outras corretoras, e o sinal de liquidações aparece com valores pequenos. É do par USDT/USD, não do dólar em reais.
- **Fear & Greed parado:** se o último valor tiver mais de 2 dias, o sinal fica indisponível (`reason: "stale"`) em vez de usar um valor velho.
- **O histórico é da própria moeda e é curto:** vai até 3000 velas diárias, e os sinais raros têm poucas vezes (o RSI semanal sobrevendido do BTC, 3). A janela mostra sempre o número de vezes. Funding quase não tem histórico (166 dias).
- **"Vezes anteriores" conta o dia em que o sinal ativou**, que costuma ser o começo de um período ruim, e não o melhor dia dele. Por isso os números por vez são piores que os números por dia de [calibracao.md](calibracao.md).
- **O histórico usa os limiares atuais** em todo o passado e a mesma fonte de hoje; se um limiar mudar, a estatística muda junto (o cache de 6 h só some ao recarregar a página).
- **Divergência de RSI aparece com atraso:** o 2º fundo (ou topo) só é reconhecido depois de 5 velas diárias ou 3 semanais fechadas à frente dele. Enquanto o preço está fazendo mínimas novas, o sinal fica em "nenhuma recente".
- **Página aberta por muito tempo:** os sinais só são recalculados ao trocar de moeda ou no Atualizar do topo. A hora do cálculo aparece no rodapé da janela.
- **Clique no título da moeda** (seletor) não fecha a janela dos sinais: o botão do seletor interrompe a propagação do clique (`assetPicker.js`). O mesmo já acontece com os menus de Personalizado e Camadas.
- A janela usa a classe `.pc-pop` (de `PriceChartPanel.css`) e sobrescreve a posição e a largura em `signals.css`.

### Ativo do Yahoo Finance

Num id `Y:<símbolo>` ([spec](../specs/acoes-yahoo-finance.md)), Fear & Greed (é do mercado cripto), funding e liquidações não se aplicam: `signalsPanel.js` passa `{ reason: "binance-only" }` no lugar das três fontes, sem pedir nada, e os sinais saem "…: só para moedas da Binance" (`SOURCE_PROBLEMS` em `signals.js`; `fearGreedSignal` aceita `{ reason }` como as fontes dos futuros). Os outros (tendência, MACD, RSI, divergência, esticagem) usam as velas diárias e semanais do Yahoo, uma por pregão: as médias de 50/200 velas ficam em pregões (a convenção do mercado de ações), e o placar conta só as 3 famílias disponíveis ("de 3 disponíveis"), então a região fica mais exigente do que numa cripto com as 5.

## Como verificar

1. Abra `/site/grafico-de-preco` em BTC: à direita do cabeçalho aparece "Sinais" com "analisando..." e, em seguida, as pílulas D, S e a região.
2. Clique no campo: a janela abre abaixo dele, por cima do gráfico, com Tendência e Fundo ou topo. Compare o RSI 14 diário com o painel do RSI em vela D, a distância da SMA 200 com uma SMA 200 adicionada nos Indicadores, o MACD com o painel do MACD (em D e em S), o Fear & Greed com o painel dele e as liquidações com a soma dos últimos 7 dias do painel de Liquidações em vela D.
3. Feche com Esc e com um clique fora.
4. Troque a vela do gráfico para 1h: os sinais não mudam (são sempre D e S).
5. Troque de moeda: o campo volta a "analisando..." e mostra os sinais da nova moeda.
6. Abra uma moeda listada há pouco tempo: a esticagem aparece como "histórico insuficiente", com a bolinha vazada.
7. Abra USDT: o funding aparece como "a moeda não tem contrato perpétuo", com a bolinha vazada, e o grupo Futuros conta só com as liquidações.
8. Remova a chave da Coinalyze nas Configurações: o sinal de liquidações vira "configure a chave...". Salve de novo: ele volta.
9. Em BTC, espere uns segundos com a janela aberta: os sinais ativos ganham a linha "Nas N vezes anteriores...", e o rodapé, a linha de base. Troque de moeda e volte: a linha aparece na hora (cache).
10. Clique em Atualizar no topo: as pílulas continuam na tela, com um spinner, e a hora do rodapé muda.

## Decisões tomadas

| Data | Decisão |
|---|---|
| 25/11/2026 | Foco em Diário e Semanal. 4h e Mensal só como refinamento, em visão alternativa, se valer a pena |
| 25/11/2026 | Interface: campo resumido no cabeçalho, que expande numa janelinha flutuante ao clicar |
| 25/11/2026 | Limiares fixos com bons padrões na v1 |
| 25/11/2026 | Conjunto da v1: RSI D/S, Fear & Greed, esticagem da média com percentil, liquidações, tendência por médias, MACD semanal, divergência de RSI e funding |
| 25/11/2026 | Registrar para a v2: tela de varredura, reaproveitamento da análise feita no gráfico e backtest dos sinais |
| 26/11/2026 | Placar por famílias de sinais (etapa 6) |
| 26/11/2026 | Região de topo passa a se chamar "Sobrecomprado" |
| 26/11/2026 | Estatística "o que aconteceu depois" entra na janela, por sinal e por moeda |
| 26/11/2026 | Dois níveis na região de fundo: "Sobrevendido" (comum) e "Fundo provável" (com o RSI semanal a favor). Sem pesos numéricos |

Pendências de decisão estão em [planejamento.md](planejamento.md#pendências-de-decisão).

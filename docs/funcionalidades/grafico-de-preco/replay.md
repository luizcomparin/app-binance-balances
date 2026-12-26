---
titulo: Replay do gráfico
resumo: O gráfico volta a uma data (sorteada, digitada ou clicada) e as velas seguintes entram uma a uma, para treinar a leitura sem ver o que veio depois. Pausa o Ao vivo e a Negociação e os religa ao sair. O preço médio e os sinais aparecem como eram na data.
arquivos: [server/services/positionHistory.js, server/services/positionMath.js, public/components/price-chart/signals/signalsPanel.js, public/components/price-chart/signals/signalHistory.js, public/components/price-chart/replay.js, public/components/price-chart/replayBar.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/chart/pricePick.js, public/components/price-chart/chart/createChart.js, public/core/liveTrading.js, public/components/topbar/Topbar.js]
rotas: [GET /price-chart/:asset, GET /position-history/:asset]
eventos: [REPLAY_CHANGED]
storage: []
---

# Replay do gráfico

> Etapas e as ideias futuras (velas se formando, operações simuladas): [backlog/replay.md](../../backlog/replay.md).

## O que faz

O botão **Replay**, na barra do gráfico, abre o menu de onde começar:

- **Data aleatória:** sorteia um ponto do histórico da moeda, com velas antes (para ler o contexto) e depois (para o replay andar).
- **Escolher uma vela no gráfico:** o próximo clique define a última vela visível. Esc ou botão direito cancelam.
- **Data digitada:** o replay começa no fim desse dia (UTC, como a vela diária).

Durante o replay, uma barra amarela abaixo dos controles mostra a data da última vela e os botões:

| Controle | Atalho | O que faz |
|---|---|---|
| ◀ Vela / Vela ▶ | `←` / `→` | Volta ou avança uma vela (e pausa) |
| Reproduzir / Pausar | `Espaço` | As velas entram sozinhas, na velocidade escolhida (0,5 a 10 por segundo) |
| Outra data aleatória | — | Recomeça em outra data sorteada |
| ✕ Sair | `Esc` | Volta ao gráfico de agora, na vela, no período e na posição de antes |

- Trocar de **moeda**, de **vela** ou de **período** mantém a data. Se a moeda ainda não tinha velas nessa data, o replay termina com um aviso.
- As velas entram **prontas**: só aparecem as que já tinham fechado. No semanal e no mensal, a vela em andamento fica de fora, porque mostraria o resto da semana ou do mês.
- Os **desenhos** continuam visíveis, e os feitos durante o replay são salvos como os outros. Para treinar sem os seus, use outro [layout](templates.md) ou o botão de esconder da barra de desenho.
- **Recarregar a página** sai do replay.

### Preço médio e sinais da data

- **Preço médio de compra e de venda e preço de empate** (linhas, legenda e topo) são os que você tinha na data da última vela visível, calculados só com as compras e vendas feitas até ela. Mudam quando o replay passa por uma compra ou venda. Antes da primeira compra, ou com a posição zerada, o topo diz "sem posição". Funciona também para moedas que você já vendeu.
- **Sinais:** tendência, região e janela de detalhes como estavam no fim do último **dia** fechado (UTC), em qualquer tamanho de vela. A estatística das "vezes anteriores" também para na data: senão, entregaria o que veio depois. Ela leva alguns segundos na primeira vez de cada moeda. Com pouco histórico até a data, os sinais aparecem como indisponíveis.

### O que some

Tudo que usa a sua posição ou o preço de hoje: ordens abertas, médios projetados, comparação DCA, simulador de compra, mapa de liquidação, faixa estatística, saldo e P&L do topo. Essas camadas ficam apagadas na lista de Camadas, e a escolha salva não muda.

As demais continuam, cortadas na data do replay: indicadores, volume, CVD, RSI, MACD, projetor de médias, ordens realizadas, liquidações reais, Fear & Greed, custo de mineração e futuros. Os painéis de futuros e de liquidações somem quando não há dado até a data (a Binance guarda 30 dias de futuros). As médias com intervalo fixo (ex.: EMA 50 · S) recebem só as velas maiores que abrem antes do corte (`cutFixedIntervals`). Na semana em andamento, o valor é o do último fechamento visível, e não o fechamento final da semana.

### Ao vivo e Negociação

Ao entrar, os dois são desligados, se estiverem ligados, e os botões do topo ficam travados. Ao sair, cada um volta a como estava.

- Se a negociação **não desligar**, o replay não começa e o erro aparece.
- Ao religar, a negociação passa de novo pela conferência da chave no server. Se não ligar, um aviso diz que ela continua desligada.
- **Recarregar a página no meio do replay** religa o Ao vivo, mas **não** a negociação.
- Se a negociação for ligada por outra aba no meio do replay, o gráfico continua protegido: a mira de preço da boleta não funciona e as linhas de prévia não aparecem.

## Página

- **`replay.js`** (funções puras, testadas): `visibleCount`, `replayCutoff`, `cutRows`/`cutData`/`cutFutures`/`cutFixedIntervals`, `positionAt`, `parseReplayDate`, `randomReplayTime`, `loadReplayCandles`, `loadReplayAhead`.
- **`replayBar.js`**: menu (`#price-chart-replay-pop`), barra (`#price-chart-replay-bar`), aviso (`#price-chart-replay-msg`) e teclado.
- **`PriceChartPanel.js`**, seção "replay": o estado e o desenho.

`view.replay` é `null` ou `{ cursor, all, reachedEnd, loadingAhead, playing, restore, paused, position }`:

- `cursor`: o "agora" do replay, em ms. É ele que se mantém ao trocar de vela ou de moeda;
- `all`: todas as velas carregadas, inclusive as futuras. **`view.points` é só o começo já revelado**, e é dele que saem todos os cálculos;
- `restore`: vela, período e posição de antes; `paused`: o que religar ao sair;
- `position`: `{ asset, steps, errors }` (ou `loading` / `error`), a resposta de `/position-history` da moeda aberta. `positionAt(steps, corte)` escolhe o passo da data, sem nova requisição.

Os **sinais** ficam em `signals/signalsPanel.js`: `showSignalsAt(moeda, corte)` carrega a moeda uma vez (todas as velas diárias) e, a cada data, recorta com `inputAsOf` e refaz `analyzeSignals`. `endSignalsReplay()` volta aos sinais de agora.

## Server

`GET /position-history/:asset` → `services/positionHistory.js`: os trades da moeda em todos os pares (`loadRawAssetTrades`, a mesma carga de `/trade-history`) passam por `computePosition` com `onStep`, que guarda a posição depois de cada um. É a mesma conta de `/positions`, então o último passo é igual ao preço médio de agora. Moedas estáveis e BRL devolvem `steps: []`.

## Fluxo

1. `startReplay(cursor)` busca as velas e confere se há histórico antes e depois da data. Só então muda alguma coisa.
2. `replayGuard.suspend()` (do `Topbar.js`, que usa `core/liveTrading.js`) desliga negociação e Ao vivo, e `REPLAY_CHANGED` trava os botões.
3. `loadReplay()` é o `loadChart()` do replay: este chama aquele quando `view.replay` existe.
4. `stepReplay(±1)` muda `view.points` e `cursor`. Na reprodução, usa o caminho rápido `chart.tick()`, e os painéis são refeitos no máximo a cada `REPLAY_RENDER_MS`.
5. Restando menos de `REPLAY_AHEAD_MIN` velas à frente, `loadMoreReplay()` busca a página seguinte.
6. `exitReplay()` restaura o gráfico e chama `replayGuard.resume()`.

As velas vêm da rota de sempre, com `before` à frente da data: ir a 2018 custa duas ou três páginas, não o histórico inteiro.

## Casos de borda e armadilhas

- **Camada nova no gráfico:** decida em `replayOptions()` se ela some ou é cortada. `barIndex` põe na última vela tudo que vem depois dela, então uma série sem corte **mostra o futuro** na última vela visível.
- O corte é o fim da **última vela visível**, não o `cursor`: no semanal, o cursor pode estar no meio da semana seguinte.
- Nada do replay é gravado: `savePosition()` e `saveTimeframe()` não fazem nada com ele ligado. Salvar um layout guarda o período e a posição de antes, mais os desenhos novos.
- O `Esc` primeiro fecha menus, solta a ferramenta ou o desenho selecionado e apaga a régua; só sem nada disso ele sai do replay.
- `replayStartId` descarta uma busca de data quando vem outra por cima ou quando a pessoa sai.

- O **empate** da data usa a quantidade explicada pelos trades. O de agora usa a da carteira, que inclui depósitos, Convert e Earn: com cobertura abaixo de 100%, os dois podem diferir um pouco.
- `inputAsOf` corta as linhas com `t < now` (e não `<=`): a linha das 00:00 é a do dia seguinte e, nas liquidações, já traria o total dele. Por isso também devolve `sourcesNow` (o último instante do dia): com `now`, a soma de 7 dias das liquidações teria um dia vazio no fim.

## Ativo do Yahoo Finance

O replay funciona com as velas do Yahoo. Sem posição na conta: `loadReplayPosition` não chama `/position-history` com id `Y:` (marca `steps: []`), e o topo mostra só "Preço no replay". Ver a [spec](../../specs/acoes-yahoo-finance.md).

## Como verificar

1. **Replay › Data aleatória**: o gráfico vai à data, o Ao vivo apaga e o topo mostra "Preço no replay".
2. `→`, `←` e `Espaço`: as velas entram e saem, com os indicadores acompanhando. Teste 10 velas/s com todos os painéis ligados.
3. Troque D → 1h → S: a data continua a mesma.
4. Em 1h, avance centenas de velas: a página seguinte chega sem parar.
5. Vá a 2018 e abra SOL: o replay termina com o aviso.
6. Desenhe uma linha no replay e saia: ela continua no gráfico.
7. Ligue a Negociação (testnet), entre e saia: ela desliga e volta. Recarregue no meio: só o Ao vivo volta.
8. Numa moeda com compras, vá para antes da primeira: "sem posição". Avance até passar por ela: a linha do médio aparece. No fim do histórico, o valor é igual ao do gráfico ao vivo.
9. Abra a janela de Sinais no replay: o rodapé diz "Como estavam no fim de…", com a data da vela.
10. Com uma ferramenta de desenho ativa, `Esc` solta a ferramenta; o segundo `Esc` sai.

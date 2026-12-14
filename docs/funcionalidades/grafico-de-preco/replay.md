---
titulo: Replay do gráfico
resumo: O gráfico volta a uma data (sorteada, digitada ou clicada) e as velas seguintes entram uma a uma, para treinar a leitura sem ver o que veio depois. Pausa o Ao vivo e a Negociação e os religa ao sair. Só front; usa a rota /price-chart.
arquivos: [public/components/price-chart/replay.js, public/components/price-chart/replayBar.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/chart/pricePick.js, public/components/price-chart/chart/createChart.js, public/core/liveTrading.js, public/components/topbar/Topbar.js]
rotas: [GET /price-chart/:asset]
eventos: [REPLAY_CHANGED]
storage: []
---

# Replay do gráfico

> Etapas e o que ficou para depois (preço médio da época, velas se formando, operações simuladas): [backlog/replay.md](../../backlog/replay.md).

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

### O que some

Tudo que usa a sua posição ou o preço de hoje: preço médio, empate, ordens abertas, médios projetados, comparação DCA, simulador de compra, mapa de liquidação, faixa estatística, sinais, saldo e P&L do topo. Essas camadas ficam apagadas na lista de Camadas, e a escolha salva não muda.

As demais continuam, cortadas na data do replay: indicadores, volume, CVD, RSI, MACD, projetor de médias, ordens realizadas, liquidações reais, Fear & Greed, custo de mineração e futuros. Os painéis de futuros e de liquidações somem quando não há dado até a data (a Binance guarda 30 dias de futuros).

### Ao vivo e Negociação

Ao entrar, os dois são desligados, se estiverem ligados, e os botões do topo ficam travados. Ao sair, cada um volta a como estava.

- Se a negociação **não desligar**, o replay não começa e o erro aparece.
- Ao religar, a negociação passa de novo pela conferência da chave no server. Se não ligar, um aviso diz que ela continua desligada.
- **Recarregar a página no meio do replay** religa o Ao vivo, mas **não** a negociação.
- Se a negociação for ligada por outra aba no meio do replay, o gráfico continua protegido: a mira de preço da boleta não funciona e as linhas de prévia não aparecem.

## Página

- **`replay.js`** (funções puras, testadas): `visibleCount`, `replayCutoff`, `cutRows`/`cutData`/`cutFutures`, `parseReplayDate`, `randomReplayTime`, `loadReplayCandles`, `loadReplayAhead`.
- **`replayBar.js`**: menu (`#price-chart-replay-pop`), barra (`#price-chart-replay-bar`), aviso (`#price-chart-replay-msg`) e teclado.
- **`PriceChartPanel.js`**, seção "replay": o estado e o desenho.

`view.replay` é `null` ou `{ cursor, all, reachedEnd, loadingAhead, playing, restore, paused }`:

- `cursor`: o "agora" do replay, em ms. É ele que se mantém ao trocar de vela ou de moeda;
- `all`: todas as velas carregadas, inclusive as futuras. **`view.points` é só o começo já revelado**, e é dele que saem todos os cálculos;
- `restore`: vela, período e posição de antes; `paused`: o que religar ao sair.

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

## Como verificar

1. **Replay › Data aleatória**: o gráfico vai à data, o Ao vivo apaga e o topo mostra "Preço no replay".
2. `→`, `←` e `Espaço`: as velas entram e saem, com os indicadores acompanhando. Teste 10 velas/s com todos os painéis ligados.
3. Troque D → 1h → S: a data continua a mesma.
4. Em 1h, avance centenas de velas: a página seguinte chega sem parar.
5. Vá a 2018 e abra SOL: o replay termina com o aviso.
6. Desenhe uma linha no replay e saia: ela continua no gráfico.
7. Ligue a Negociação (testnet), entre e saia: ela desliga e volta. Recarregue no meio: só o Ao vivo volta.
8. Com uma ferramenta de desenho ativa, `Esc` solta a ferramenta; o segundo `Esc` sai.

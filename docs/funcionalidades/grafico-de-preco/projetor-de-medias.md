---
titulo: Projetor de médias
resumo: Camada que supõe um caminho para o preço até a média de foco (por padrão a EMA 200) e projeta, vela a vela, onde cada média móvel ativa estaria; desenha a continuação tracejada das médias, o caminho do preço, o ponto de encontro e a curva de encontro. Não é previsão.
arquivos: [public/components/price-chart/maProjection.js, public/components/price-chart/paneSettings.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/chart/createChart.js]
rotas: [GET /price-chart/:asset]
eventos: []
storage: [priceChartMaProjection, priceChartMaProjectionSettings]
---

# Projetor de médias

## O que faz

Responde: "se o preço for até a média X, onde estarão as outras médias quando ele chegar lá?".

Médias móveis são determinísticas: dado um caminho para o preço, os valores futuros de cada EMA/SMA são exatos. A única suposição é o caminho do preço, escolhido pelo **cenário**:

- **Prazo + ritmo atual** (padrão): o preço parte do preço atual com o ritmo das últimas X velas (% por vela) e acelera ou freia por igual (aceleração constante) até encontrar a média de foco **exatamente na vela N** (o prazo). Com o preço caindo, o caminho costuma fazer um "V": continua caindo um pouco, faz a curva e sobe até a média.
- **Preço lateral**: o preço fica parado e as médias vêm até ele. O toque é quando a média de foco chega a menos de 0,5% do preço (`FLAT_TOLERANCE`), porque a EMA só se aproxima, sem nunca chegar exatamente. Procura até 1000 velas (`FLAT_MAX_BARS`).
- **Curva de encontro** (opção do cenário com prazo): uma linha com o ponto de encontro para cada prazo, de 1 vela até o dobro do prazo. Mostra num relance onde o preço encontraria a média se chegasse lá em 5 velas, em 10, em 20 etc.

No gráfico:

- cada média móvel visível ganha uma continuação **tracejada** (mesma cor, 70% da opacidade);
- o caminho suposto do preço é uma linha **pontilhada** clara;
- no fim do caminho, um marcador na cor da média de foco com o rótulo "EMA 200 · preço";
- a curva de encontro é uma linha pontilhada esparsa e mais apagada;
- todas as linhas **param no toque**. No cenário com prazo, se o caminho cruzar a média antes da vela N, param nesse primeiro cruzamento.

Quando a tela está encostada na última vela (ao carregar, trocar período ou ligar a camada), ela se estende para a direita até o fim da projeção, com uma folga para o rótulo (`showWindow` em `createChart.js`).

A caixa `#price-chart-maproj-box`, abaixo do gráfico, explica o cenário: ritmo usado, em quantas velas (e o tempo aproximado) e por volta de que data o preço encontra a média de foco, o preço do encontro (e a % em relação ao preço atual) e o valor de cada outra média no encontro (e hoje). Termina com um aviso de que **não é previsão**.

As médias com **intervalo fixo** de outra vela (ex.: EMA 50 · S num gráfico diário, ver [indicadores](indicadores.md)) ficam de fora da projeção e da lista "Média de foco" (`visibleMas()` em `PriceChartPanel.js`), porque andam nas velas do intervalo delas. Com a vela do gráfico igual ao intervalo fixo, elas são uma média normal e entram. A lista de foco é refeita a cada carga do gráfico (`loadChart`), já que muda com a vela e com o ativo.

Funciona em qualquer tamanho de vela: tudo é contado em velas do intervalo da tela. As datas futuras seguem o passo da vela; no mensal, é o dia 1 de cada mês (UTC).

## Configurações (engrenagem do checkbox)

O checkbox `#price-chart-maproj`, nas Camadas, liga a camada. A engrenagem `#price-chart-maproj-gear` abre o formulário `#price-chart-maproj-settings`, montado por `mountMaProjectionSettings` em `paneSettings.js`:

| Campo | Chave | Padrão | Limites |
|---|---|---|---|
| Média de foco | `focus` (`"EMA\|200"`) | EMA 200 | só médias móveis (EMA/SMA); o Bollinger fica de fora |
| Cenário | `mode` | `"deadline"` | `"deadline"` (Prazo + ritmo atual) / `"flat"` (Preço lateral) |
| Prazo (velas) | `horizon` | 20 | 1–250 (`MAX_HORIZON`) |
| Ritmo das últimas (velas) | `lookback` | 20 | 2–500 |
| Curva de encontro | `curve` | desligada | — |

Prazo, ritmo e curva só aparecem no cenário com prazo (`syncMaProjFields`).

A lista de médias de foco mostra as médias visíveis nos Indicadores e é atualizada quando elas mudam (`refreshMaProjectionFocus`, chamado no `onChange` de `initIndicatorControls`). Se a média escolhida estiver desligada, ela continua na lista como "(desligada)", e o cálculo usa a de mesmo período do outro tipo (EMA ↔ SMA) ou, se não houver, a de maior período (`pickFocus`).

## Cálculo (`maProjection.js`, funções puras)

- **Ponto de partida:** a última vela carregada é a vela aberta, e o fechamento dela é o preço atual no momento da carga. As médias "de hoje" já incluem essa vela. O botão Atualizar, no topo, recarrega as velas. **Com o tempo real**, a vela ao vivo não recalcula a projeção: `maProjection()` só recalcula quando as velas são carregadas (`view.pointsVersion`: moeda, vela, Atualizar, histórico antigo) ou quando mudam as médias e os parâmetros, e `drawMaProjection` (`createChart.js`) só recria as séries quando os dados ou a vela mudam. Recalcular a cada vela ao vivo mudava a curva e quantas velas futuras o gráfico reserva à direita, e a tela andava sozinha.
- **Caminho em log:** `pricePath(p0, g, c, n)` dá `p0·e^(g·i + c·i²/2)` para i = 1..n. O ritmo `g` e a aceleração `c` são constantes em log (%). Assim o preço nunca fica negativo, e o ritmo vale igual para moedas de qualquer preço.
- **Ritmo:** `logSlope(points, lookback)` é a inclinação da regressão linear do log do fechamento nas últimas `lookback` velas. Na caixa aparece como `e^g − 1` por vela.
- **Médias sobre o caminho:** `averageSeed` guarda o estado da média na última vela (valor e últimos `period` fechamentos). `continueAverage(seed, path)` continua a média vela a vela: na EMA, `E ← p·k + E·(1−k)`, com `k = 2/(period+1)`; na SMA, uma janela que anda. O resultado é idêntico a recalcular `movingAverage` com as velas futuras (há teste para isso).
- **Encontro no prazo:** `solveAcceleration(seed, p0, g, n)` acha `c` por bisseção (60 passos), tal que o preço e a média sejam iguais na vela n. Aumentar `c` sobe mais as velas finais que as do meio, então a razão preço/média na vela n só cresce com `c` e a bisseção é segura. A busca fica limitada a um fator acumulado entre e^−50 e e^50. Sem solução nesse intervalo, devolve `null`.
- **Primeiro toque:** `firstTouch(path, avg, diff0, tolerance)` é a primeira vela em que o preço troca de lado da média, ou fica a até `tolerance` dela.
- **Curva de encontro:** resolve o encontro para cada prazo de 1 até 2×prazo. Com prazos longos, pula velas para ter no máximo ~100 pontos (`CURVE_POINTS`), sempre terminando no dobro do prazo. No pior caso (prazo 250), leva cerca de 0,3 s.
- `projectMovingAverages(points, mas, settings)` junta tudo. Devolve:
  - `null` (sem velas ou médias);
  - `{ reason }`:
    - `"warmup"`: velas insuficientes para a média de foco;
    - `"at-average"`: o preço já está a menos de 0,5% da média;
    - `"no-solution"`;
  - ou a projeção `{ mode, focus, p0, focusNow, rate, bars, touched, touchPrice, price, averages, curve }`.
- `futureTimes(lastMs, interval, n)` dá a abertura das próximas velas; `durationText(bars, interval)` dá "12 velas (~3 meses)".

## Ligação

- `PriceChartPanel.js`:
  - `maProjection()` calcula com cache (mesmas velas, médias visíveis, intervalo e configurações);
  - `maProjectionChart()` monta os dados do gráfico (instantes, caminho, médias, rótulo e curva);
  - `renderMaProj()` preenche a caixa e é chamado ao fim de `render()`.
  - Ligar a camada ou mudar uma opção chama `render({ window: chart.getVisibleWindow() })`, para a tela mostrar as velas futuras se estiver no fim.
- `createChart.js`:
  - `opts.maProjection` desenha as séries em `drawMaProjection()`: linhas sem etiqueta no eixo, e o marcador entregue de novo no fim do `update`, como as bolinhas;
  - `s.projBars` (velas futuras) é definido no começo do `update`, antes de `showWindow`;
  - as velas futuras contam como fim do gráfico para a biblioteca (como os tempos vazios das datas futuras do eixo, ver [velas-e-timeframe](velas-e-timeframe.md)). O `update` guarda o trecho visível (`rangeToKeep`) e o devolve depois de desenhar (`restoreRange`), para a tela não andar quando a projeção some ou é refeita. A exceção é entrar ou sair vela no fim com ele na tela (replay): aí o trecho guardado anda junto e a tela acompanha o fim;
  - o marcador do encontro não reserva folga na escala de preço (`autoscaleInfoProvider` do caminho). Os preços da projeção continuam entrando na escala automática.

## Como verificar

1. BTC, semanal, 2 anos, com EMA 20/50/100/200 nos Indicadores. Ligue "Projetor de médias" nas Camadas: aparecem as continuações tracejadas, o caminho pontilhado até a EMA 200, o marcador e a caixa abaixo do gráfico.
2. Na engrenagem, mude o prazo de 20 para 50: o encontro se afasta e os valores na caixa mudam.
3. Ligue "Curva de encontro": aparece a linha esparsa até o dobro do prazo.
4. Mude o cenário para "Preço lateral": os campos de prazo, ritmo e curva somem, e o caminho do preço fica horizontal até a EMA 200 chegar a 0,5% dele.
5. Troque a média de foco para outra média visível; desligue essa média nos Indicadores: ela continua na lista como "(desligada)" e o cálculo usa outra. Ocultar e exibir as médias não move a tela no tempo, com o preço atual visível ou não (a escala de preço só muda se a média ou a projeção sair da faixa das velas).
6. Troque o intervalo (1h, D, M): a projeção é refeita em velas daquele intervalo, e a caixa mostra o tempo aproximado.

---
titulo: Média móvel com intervalo fixo (ex.: EMA 50 do semanal em qualquer tempo gráfico)
status: em andamento
etapa-atual: E2
criada: 2026-12-25
atualizada: 2026-12-25
docs-relacionados: [docs/funcionalidades/grafico-de-preco/indicadores.md, docs/funcionalidades/grafico-de-preco/projetor-de-medias.md, docs/funcionalidades/grafico-de-preco/replay.md, docs/funcionalidades/grafico-de-preco/templates.md, docs/referencia/cache.md]
arquivos-previstos: [public/components/price-chart/chart/fixedIntervalMa.js, test/public/fixedIntervalMa.test.js, public/components/price-chart/indicatorControls.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/chart/createChart.js, public/components/price-chart/chart/legend.js, public/components/price-chart/indicatorControls.css]
---

# Spec: média móvel com intervalo fixo

> **Situação (25/12/2026):** **em andamento**. A E1 está feita: as funções puras de alinhamento e cálculo, com testes (`chart/fixedIntervalMa.js`, `test/public/fixedIntervalMa.test.js`). Elas ainda não estão ligadas a nada: a interface não mudou. **Próximo passo: E2**, que acrescenta ao item da média os campos `interval` e `smooth` e coloca no editor os controles "Intervalo" e "Suavizar". Quem executa é sempre um agente: a cada progresso, atualize esta spec (checklist, histórico, "Situação", `status`/`etapa-atual`) e a memória do projeto.

## Objetivo

Uma média móvel do preço pode ficar **presa a um intervalo**. Por exemplo, uma EMA 50 do semanal aparece no mesmo lugar em qualquer tempo gráfico (1h, 4h, D…), em vez de virar uma EMA 50 das velas da tela. Num tempo gráfico menor que o dela, ela pode aparecer:

- em **escada**, um degrau por vela do intervalo dela; ou
- **suave** (padrão), sem degraus.

**Fora do escopo desta entrega:**
- Bollinger e médias do volume com intervalo fixo.
- Alertas de cruzamento com uma média fixa (`server/alerts/indicatorRule.js`).
- O projetor de médias com médias fixas: ele as ignora (ver E5).

## Decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Onde calcular | No front, sobre velas do intervalo fixo pedidas pela rota que já existe (`/price-chart/:asset?interval=`, via `getKlines`) | Sem mudança no server. O cache do cliente já separa por moeda, vela e página. |
| Qual vela maior vale para cada vela do gráfico | A que contém o **fim** da vela do gráfico. O fim é o menor entre a abertura da vela seguinte e a duração dela. | Serve para o gráfico menor e para o maior que o intervalo fixo (num diário com 4h fixo, vale a última 4h do dia). Num buraco do pregão (fim de semana), a vela de sexta não cai na semana seguinte. |
| Modo **suave** (padrão, confirmado pela pessoa) | Valor da média com o fechamento da vela maior trocado pelo fechamento da vela do gráfico: o valor que a média tinha naquele momento | Contínuo (no fim da vela maior bate com o valor dela), não usa dado futuro e sai quase de graça (EMA: `close·k + ema anterior·(1−k)`). |
| Modo **escada** | O grupo inteiro da vela maior fica com o valor do fechamento da última vela do gráfico dentro dela | Nas velas maiores fechadas, é o degrau do TradingView. Na aberta, é o preço ao vivo, ou o preço do corte no replay, sem vazar o futuro. |
| Interpolar entre os pontos das velas maiores | Não | Fica liso, mas usa dado futuro no histórico. O modo suave já resolve a aparência. |
| Vela maior faltando nos dados (semana nova ainda não recarregada) | A vela do gráfico fica sem valor (`htfInterval` em `alignToHigherTimeframe`) | Melhor um buraco curto do que um valor da semana errada. A E4 recarrega as velas maiores quando uma nova abre. |
| Intervalos oferecidos | "Do gráfico" + 1h, 4h, D, 3D, S, M (no Yahoo, só os de `YAHOO_CHART_INTERVALS`) | Cobrem o uso comum sem lotar o menu. |

## Perguntas em aberto

Nenhuma. A pessoa aprovou o plano, inclusive o modo suave como padrão (25/12/2026).

## Achados da investigação (25/12/2026, lidos no código)

- Hoje a média é calculada só sobre as velas do gráfico: `movingAverage(s.points, …)` em `drawIndicators` e em `updateLast` de `chart/createChart.js`. A `key` de recálculo é `${type}|${period}|${interval}`.
- O item é normalizado por `normalize()` em `indicatorControls.js`: `{ id, kind, period, type, color, opacity, visible }`. Os layouts (`chartTemplates.js`) guardam `priceChartIndicators` como JSON, então campos novos vão junto se o `normalize()` os mantiver.
- `maxMaPeriod()` em `PriceChartPanel.js` pede velas de aquecimento pelo maior período visível. Uma média fixa não deve entrar nele.
- Precedente de alinhar uma série a velas: `alignMiningCost` em `chart/miningCost.js`.
- `candleCloseMs(nowMs, interval)` em `chart/axis.js` dá o fechamento da vela da Binance (inclusive S, 3D e M), útil para saber quando abre a vela maior seguinte (E4).
- O projetor de médias (`maProjection.js`, `visibleMas()`) projeta em velas do gráfico, então uma média fixa ali daria resultado errado.
- O replay corta `view.points` (`replayCutoff` em `replay.js`). As velas maiores precisam do mesmo corte.

## Plano técnico

- `chart/fixedIntervalMa.js` (E1, feito):
  - `alignToHigherTimeframe(points, htfPoints, interval, htfInterval?)` → índice da vela maior para cada vela do gráfico (-1 sem nenhuma). Usa as aberturas que vêm nos dados.
  - `fixedIntervalMovingAverage(points, htfPoints, { period, type, smooth, interval, htfInterval })` → valores alinhados a `points`, com `null` sem `period` velas maiores. A conta é O(n + m), barata a cada vela do tempo real (até 3 mil velas).
- Item da média: `interval: null | "1h" | "4h" | "1d" | "3d" | "1w" | "1M"` (null = o do gráfico) e `smooth: boolean` (padrão `true`). O rótulo vira "EMA 50 · S".
- `PriceChartPanel`:
  - `view.htf` em cache por `asset|intervalo`, com as velas maiores (página mais recente e, se preciso, as anteriores);
  - as velas maiores vão para o `chart.update({ htfPoints: { "1w": [...] } })`;
  - no replay, as velas maiores vão cortadas no ponto do replay.
- `createChart.drawIndicators`: com `m.interval` definido e diferente de `s.interval`, usa `fixedIntervalMovingAverage`. A `key` inclui o intervalo, o `smooth` e a versão das velas maiores. O `updateLast` recalcula essas médias com o preço ao vivo.

## Etapas

### E1 — Funções puras e testes ✅

- [x] `alignToHigherTimeframe`: vela que contém o fim da vela do gráfico, buraco do pregão, mês de calendário, vela maior faltando.
- [x] `fixedIntervalMovingAverage`: SMA/EMA, suave e escada, igual à média normal quando os intervalos são iguais.
- [x] Testes em `test/public/fixedIntervalMa.test.js`: intervalos iguais, alinhamento 1h→4h, suave no fim e no meio da vela maior, continuidade da EMA 50, escada com a vela maior aberta, escada no replay, gráfico maior que o intervalo fixo, buraco do fim de semana, mês irregular, vela maior faltando e falta de histórico.
- [x] Arquivo no `arquivos:` de `indicadores.md` (cobertura).

### E2 — Modelo e editor

- [ ] `normalize()` mantém `interval` (lista fechada, senão `null`) e `smooth` (padrão `true`). Itens antigos continuam iguais.
- [ ] No editor da média (`ma`): select **Intervalo** ("Do gráfico", 1h, 4h, D, 3D, S, M) e caixa **Suavizar**, só com intervalo fixo.
- [ ] Rótulo da pílula, da linha e da legenda: "EMA 50 · S" (usar os rótulos curtos de `INTERVAL_LABELS`).
- [ ] Testes do `normalize`/rótulo, se forem expostos como funções puras.
- Como verificar: o editor mostra os campos, a pílula muda de nome, recarregar mantém, e um layout salvo e reaberto mantém. A linha ainda é a média normal até a E3/E4.

### E3 — Velas maiores no painel

- [ ] Carregar `getKlines(asset, intervalo)` para cada intervalo fixo em uso (ao abrir a moeda, trocar a vela e mudar os indicadores).
- [ ] Se o gráfico voltar além do começo das velas maiores menos o período, carregar a página anterior delas.
- [ ] `maxMaPeriod()` ignora as médias fixas.
- [ ] Yahoo: o select mostra só os intervalos do Yahoo, e um intervalo fixo inválido para o ativo cai em "Do gráfico" na exibição, sem apagar o salvo.
- [ ] Trocar de moeda no meio do carregamento não mistura dados (`requestId`).

### E4 — Desenho e tempo real

- [ ] `drawIndicators` usa `fixedIntervalMovingAverage` quando `m.interval` é diferente da vela do gráfico. A `key` inclui intervalo, `smooth` e versão das velas maiores.
- [ ] `updateLast`: recalcula com o preço ao vivo. No modo escada, a vela maior aberta é redesenhada inteira, com frequência limitada se pesar.
- [ ] Ao abrir uma vela maior nova (`candleCloseMs`), recarregar a página mais recente dela. No Yahoo, junto com a atualização de 60 s (`yahooRefresh.js`).
- [ ] Legenda e tooltip mostram o valor da média fixa.
- Como verificar: a EMA 50 S no 1h, no 4h e no D passa pelos mesmos valores no fechamento de cada semana. No S, é igual à EMA 50 normal.

### E5 — Replay e o que fica de fora

- [ ] Replay: velas maiores cortadas no ponto do replay. A semana em andamento usa o último fechamento visível, o que as funções da E1 já fazem com os pontos cortados.
- [ ] O projetor de médias ignora as médias fixas (`visibleMas()`), e o doc dele diz isso.

### E6 — Documentação e fechamento

- [ ] `indicadores.md`: campos, editor, modos, "Como verificar", casos de borda (sem `period` velas maiores, a linha começa mais tarde).
- [ ] `armazenamento-local.md`, se o formato salvo mudar de forma relevante, e `cache.md` (velas maiores no cache do cliente).
- [ ] Linha da tabela no `AGENTS.md` atualizada. Status da spec: `concluída`.

## Critérios de aceite

- Uma EMA 50 fixa no semanal mostra o mesmo valor no fechamento de cada semana em qualquer tempo gráfico, e no semanal é igual à EMA 50 normal.
- O modo suave não tem degraus nem usa dado futuro. O modo escada tem um degrau por vela maior.
- No tempo real, a última vela acompanha o preço. Ao virar a semana, a linha continua sem buraco longo.
- No replay, nenhuma média fixa mostra valor posterior ao ponto do replay.
- Médias antigas (sem intervalo fixo) continuam idênticas. `npm test` passa.

## Armadilhas

- **Buraco do pregão:** decidir a vela maior pela abertura da vela seguinte joga a sexta na semana de segunda. Já tratado com a duração da vela (testado).
- **Fuso:** o alinhamento usa os `time` em ms crus (UTC), nunca o `toChartTime` (que desloca as velas intradiárias para a hora local).
- **Velas maiores desatualizadas:** sem recarregar ao abrir uma vela maior nova, as velas do gráfico depois do fim da última vela maior ficam sem valor (`htfInterval`).
- **Aquecimento:** a média fixa precisa de `period` velas **maiores**, não do gráfico. Não colocar em `maxMaPeriod()`.
- **Escada no replay:** usar o fechamento final da vela maior entregaria o futuro. As funções usam o fechamento da última vela do gráfico do grupo, e por isso as velas maiores do replay precisam ser cortadas e as do gráfico também.

## Riscos

- **Requisições:** uma a mais por intervalo fixo em uso, com o cache do cliente (60 s a página mais recente, 10 min as antigas). O server já controla o peso.
- **Yahoo:** os fechamentos das velas maiores podem diferir um pouco dos da vela do gráfico (ajustes). O modo escada pode mostrar um pequeno salto na virada.

## Histórico de progresso

- **25/12/2026 — plano e E1.** A investigação e o plano foram aprovados pela pessoa, com o modo suave como padrão. Criados `public/components/price-chart/chart/fixedIntervalMa.js` (`alignToHigherTimeframe`, `fixedIntervalMovingAverage`) e `test/public/fixedIntervalMa.test.js` (11 testes). Verificado: `npm test` passa. Não verificado na interface: as funções ainda não estão ligadas a nada (E2 a E4). Próximo passo: E2.

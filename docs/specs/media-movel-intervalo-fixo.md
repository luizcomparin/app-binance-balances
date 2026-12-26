---
titulo: Média móvel com intervalo fixo (ex.: EMA 50 do semanal em qualquer tempo gráfico)
status: concluída
etapa-atual: —
criada: 2026-12-25
atualizada: 2026-12-26
docs-relacionados: [docs/funcionalidades/grafico-de-preco/indicadores.md, docs/funcionalidades/grafico-de-preco/projetor-de-medias.md, docs/funcionalidades/grafico-de-preco/replay.md, docs/funcionalidades/grafico-de-preco/templates.md, docs/referencia/cache.md]
arquivos-previstos: [public/components/price-chart/chart/fixedIntervalMa.js, public/components/price-chart/fixedIntervalData.js, test/public/fixedIntervalMa.test.js, public/components/price-chart/chart/movingAverage.js, test/public/indicators.test.js, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/indicatorControls.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/chart/createChart.js, public/components/price-chart/chart/legend.js]
---

# Spec: média móvel com intervalo fixo

> **Situação (26/12/2026):** **concluída** (E1 a E6). Uma média móvel do preço pode ficar presa a um intervalo (1h, 4h, D, 3D, S, M): uma EMA 50 · S aparece no mesmo lugar em qualquer tempo gráfico, suave (padrão) ou em escada. Funciona no tempo real, no replay e em ativos do Yahoo (sem 3D), e o projetor de médias a ignora. Como funciona no dia a dia: [indicadores.md](../funcionalidades/grafico-de-preco/indicadores.md). **Pendência, sem código:** conferir com o gráfico aberto uma virada de semana (a vela virtual e a recarga das semanais), coberta só por testes. **Próximo passo:** nenhum.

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
| Modo **suave** (padrão, confirmado pela pessoa; **conta revista na E4**) | `anterior + f × (ao vivo − anterior)`. "Ao vivo" é a média com o fechamento da vela maior trocado pelo da vela do gráfico; "anterior", o valor final da vela maior anterior; `f`, quanto da vela maior já passou (0 a 1). | No fim da vela maior bate com o valor dela, na virada continua dali e não usa preço futuro. A primeira versão (só o "ao vivo") tinha degrau na virada (ver Achados, E4). |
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

### Achado da E4 (25/12/2026, medido com dados reais do BTC)

- **O "valor ao vivo" sozinho tem degrau na virada.** Na virada da semana, a base da EMA anda de uma vez: `ema anterior` passa a ser a da semana que acabou de fechar. O degrau é de `(1−k) × (ema_j − ema_{j−1})`, quase o da escada.
  - No BTC 4h com EMA 50 · S, a primeira versão do modo suave saltava até 1,50% na virada; a escada salta 1,57%. O teste sintético da E1 não pegou porque o preço ficava perto da média.
  - A conta nova (andar do valor final anterior até o ao vivo, na proporção do tempo) salta no máximo 0,29% no 4h e 0,098% no 1h, que é o movimento normal de uma vela.
- **Na semana aberta, a linha suave não mostra o valor ao vivo da EMA semanal.** Ela está "no caminho" (fração `f` da semana) e só encontra o valor da semanal no fechamento. Quem quer o valor ao vivo usa a escada, que é igual à última vela do gráfico semanal.
- **`f` nas velas maiores fechadas é a posição da vela do gráfico no grupo.** Assim, no Yahoo a vela de sexta é o fim da semana. Na vela maior aberta, `f` é a fração de tempo, porque ainda não se sabe quantas velas ela terá.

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

### E2 — Modelo e editor ✅

- [x] `normalizeIndicator()` (antes `normalize()`, agora exportado) mantém `interval` (lista fechada `FIXED_MA_INTERVALS`, senão `null`) e `smooth` (padrão `true`), só nas médias `ma`. Itens antigos ganham `interval: null`, `smooth: true`, sem mudança de comportamento.
- [x] No editor da média (`ma`): select **Intervalo** (`.pcm-interval`: "Do gráfico", 1 hora, 4 horas, Diário, 3 dias, Semanal, Mensal) e caixa **Suavizar (sem degraus)** (`.pcm-smooth`, classe `.pcm-check`), que só aparece com intervalo fixo.
- [x] Rótulo da pílula (`indicatorLabel`) e da linha (`maLabel`, título da série no eixo): "EMA 50 · S", com sufixos próprios 1h, 4h, D, 3D, S, M (`fixedIntervalSuffix`). A legenda do gráfico não lista as médias, então não precisou mudar.
- [x] Testes em `test/public/indicators.test.js`: `maLabel` com sufixo, `normalizeFixedInterval`, `normalizeIndicator` (item antigo, fixo, inválido, volume e Bollinger sem o campo) e `indicatorLabel`.
- Como verificar: o editor mostra os campos, a pílula muda de nome, recarregar mantém, e um layout salvo e reaberto mantém. A linha ainda é a média normal até a E3/E4.

### E3 — Velas maiores no painel ✅

- [x] `fixedIntervalData.js` (`createFixedIntervalLoader`) carrega `getKlines(asset, intervalo)` para cada intervalo fixo em uso. A carga é preguiçosa: `sync()` roda a cada `render()`, então valem a troca de moeda, a troca de vela e a mudança nos indicadores. As velas vão para `chart.update({ fixedIntervals: { [intervalo]: velas } })`.
- [x] Se a média ainda não tiver valor na primeira vela do gráfico (`htfNeedsOlder`), carrega a página anterior, uma por render, até o começo do histórico ou o teto de 10 páginas (`maxPages`; pensado para uma média 1h fixa num gráfico de anos).
- [x] `maxMaPeriod()` ignora as médias fixas (`isFixedOnChart`).
- [x] Yahoo: `setFixedIntervalChoices` desativa no editor o que o Yahoo não tem ("3 dias (só Binance)"). `chartIndicators()` passa ao gráfico o intervalo efetivo (`effectiveFixedInterval`), sem apagar o salvo.
- [x] A troca de ativo no meio da carga descarta a resposta (o carregador compara ativo e entrada, sem `requestId`). Um erro espera 60 s para tentar de novo, e `refreshLayers` (o Atualizar) chama `reset()`.
- [x] Testes: `effectiveFixedInterval`, `fixedIntervalNeeds`, `htfNeedsOlder` e o carregador (página única, páginas anteriores até o começo, teto, troca de ativo, nova tentativa).

### E4 — Desenho e tempo real ✅

- [x] `drawIndicators` usa `maValues()`: `fixedIntervalMovingAverage` quando a média é fixa e o intervalo dela é diferente da vela do gráfico (`isFixedMa`). A `key` inclui intervalo e `smooth`, e `ind.htf` guarda as velas maiores usadas, para recalcular quando chegam outras. Sem as velas maiores ainda, a linha fica vazia, em vez de mostrar a média normal.
- [x] `tick` (o caminho rápido do tempo real): o modo suave troca só o último ponto. O modo escada refaz a série (`setData`), porque a vela maior aberta inteira muda de degrau. Isso dá até ~3 mil pontos a cada ~2 s, sem lentidão notada.
- [x] Vela maior nova: a vela maior seguinte à última vira "virtual" (`alignToHigherTimeframe` devolve `htfPoints.length`, com o fechamento do gráfico), então a linha não tem buraco. O carregador recarrega a página mais recente sem cache quando a última vela do gráfico passa do fim da última vela maior (`htfIsStale`; `invalidateLatestKlines`, no máximo a cada 30 s, mantendo as páginas anteriores). Vale também para o Yahoo, porque o `render()` da atualização de 60 s chama `sync()`.
- [x] Legenda e tooltip: não listam as médias (nada a mudar). A etiqueta no eixo mostra o último valor.
- [x] Conta do modo suave revista (ver o achado da E4), com testes novos: sem degrau com o preço longe da média, fração de tempo na vela maior aberta, vela virtual, `htfIsStale` e recarga da vela maior nova no carregador.
- Como verificar: a EMA 50 S no 1h, no 4h e no D passa pelos mesmos valores no fechamento de cada semana. No S, é igual à EMA 50 normal.

### E5 — Replay e o que fica de fora ✅

- [x] Replay: `cutFixedIntervals` (em `replay.js`, testada) deixa só as velas maiores que abrem antes do corte. O `render()` aplica o corte em `fixedIntervals` quando `view.replay`. A semana em andamento usa o último fechamento visível: as funções da E1 já trocavam o fechamento da vela maior pelo do gráfico, então o corte é uma segunda proteção.
- [x] O projetor de médias ignora as médias fixas de outra vela: `visibleMas()` usa `chartIndicators()` e `isFixedOnChart`. A lista "Média de foco" é refeita em cada `loadChart`, porque muda com a vela (no S, a EMA 50 · S volta a ser normal e entra) e com o ativo (no Yahoo, uma média 3D vira "Do gráfico"). Doc do projetor e do replay atualizados.

### E6 — Documentação e fechamento ✅

- [x] `indicadores.md`: campos, editor, modos (com o comportamento da semana aberta no modo suave), "Como verificar" (passo 9), casos de borda (histórico curto, intervalo fixo menor que a vela do gráfico, teto de páginas, semana do Yahoo) e o resumo do cabeçalho.
- [x] `armazenamento-local.md` (`interval`/`smooth` em `priceChartIndicators`, desde a E2) e `cache.md` (velas maiores no `klinesCache`, desde a E3). Revisados, sem mudança.
- [x] Mapa de arquivos de `grafico-de-preco/README.md`, linha do `AGENTS.md`, `docs/README.md` e lista de specs. A decisão do modo suave foi para `decisoes.md`. Status da spec: `concluída`.

## Critérios de aceite

- [x] Uma EMA 50 fixa no semanal mostra o mesmo valor no fechamento de cada semana em qualquer tempo gráfico, e no semanal é igual à EMA 50 normal. Na E4, a diferença foi 0 em D, 4h e 1h.
- [x] O modo suave não tem degraus nem usa dado futuro, e o modo escada tem um degrau por vela maior (E4: saltos de 0,29% contra 1,57%; 25 degraus em 25 semanas).
- [x] No tempo real, a última vela acompanha o preço (E4). Ao virar a semana, a linha continua sem buraco, pela vela virtual; coberto por testes, não visto ao vivo.
- [x] No replay, nenhuma média fixa mostra valor posterior ao ponto do replay (E5).
- [x] Médias antigas (sem intervalo fixo) continuam idênticas: mesma `key` e mesmo `movingAverage`. `npm test` passa.

## Armadilhas

- **Buraco do pregão:** decidir a vela maior pela abertura da vela seguinte joga a sexta na semana de segunda. Já tratado com a duração da vela (testado).
- **Fuso:** o alinhamento usa os `time` em ms crus (UTC), nunca o `toChartTime` (que desloca as velas intradiárias para a hora local).
- **Velas maiores desatualizadas:** sem recarregar ao abrir uma vela maior nova, as velas do gráfico depois do fim da última vela maior ficam sem valor (`htfInterval`).
- **Aquecimento:** a média fixa precisa de `period` velas **maiores**, não do gráfico. Não colocar em `maxMaPeriod()`.
- **`movingAverage.js` não pode ter imports:** o server (`server/alerts/indicatorRule.js`) o importa. Por isso as constantes do intervalo fixo (`FIXED_MA_INTERVALS`, nomes, sufixos) ficam nele, e não em `fixedIntervalMa.js`, que importa `timeframe.js`, que puxa `chartData.js` e a API do front.
- **Pedidos repetidos:** a página semanal e a diária mais recentes também são pedidas pelo painel de sinais (D e S), mas o `klinesCache` compartilha a promessa, então não duplica pedidos. Média fixa 1h num gráfico 4h de 1 ano: até 10 páginas de 1h em sequência (teto).
- **Escada no replay:** usar o fechamento final da vela maior entregaria o futuro. As funções usam o fechamento da última vela do gráfico do grupo, e por isso as velas maiores do replay precisam ser cortadas e as do gráfico também.

## Riscos

- **Requisições:** uma a mais por intervalo fixo em uso, com o cache do cliente (60 s a página mais recente, 10 min as antigas). O server já controla o peso.
- **Yahoo:** os fechamentos das velas maiores podem diferir um pouco dos da vela do gráfico (ajustes). O modo escada pode mostrar um pequeno salto na virada.

## Histórico de progresso

- **25/12/2026 — plano e E1.** A investigação e o plano foram aprovados pela pessoa, com o modo suave como padrão. Criados `public/components/price-chart/chart/fixedIntervalMa.js` (`alignToHigherTimeframe`, `fixedIntervalMovingAverage`) e `test/public/fixedIntervalMa.test.js` (11 testes). Verificado: `npm test` passa. Não verificado na interface: as funções ainda não estão ligadas a nada (E2 a E4). Próximo passo: E2.
- **25/12/2026 — E2.** Modelo (`normalizeIndicator`, `interval`/`smooth`), editor (Intervalo e Suavizar), rótulo "EMA 50 · S" (`maLabel`, `indicatorLabel`, `fixedIntervalSuffix`) e CSS `.pcm-check`, com 3 testes novos. Verificado: `npm test` passa (869). O server continua importando `movingAverage.js`. Na interface, numa instância própria do server em outra porta com o Chrome headless:
  - o editor mostra Intervalo e, com Semanal, a caixa Suavizar;
  - a pílula e o título no eixo viram "EMA 20 · S" e o item salvo tem `interval: "1w"` e `smooth: false`;
  - depois de recarregar, tudo se mantém; voltar a "Do gráfico" esconde a caixa e tira o sufixo;
  - nenhum erro no console.

  Não verificado: um layout salvo e reaberto. Os layouts copiam a chave `priceChartIndicators` crua, então o campo vai junto. A linha ainda é a média das velas do gráfico (E3/E4). Próximo passo: E3.
- **25/12/2026 — E3.** Criados `fixedIntervalData.js` (carregador) e, em `fixedIntervalMa.js`, `effectiveFixedInterval`, `fixedIntervalNeeds` e `htfNeedsOlder`. `PriceChartPanel` ganhou `chartIndicators`, `fixedIntervalsForChart` e `isFixedOnChart` e passa `fixedIntervals` ao gráfico. Em `indicatorControls.js`, `setFixedIntervalChoices`. São 6 testes novos. Verificado: `npm test` passa (875). Numa instância própria do server com o Chrome headless, conferindo os pedidos `/price-chart`:
  - BTC D 1 ano com EMA 50 · S: pede `interval=1w` uma vez;
  - BTC 4h 1 ano com EMA 200 · 1h: 10 páginas de 1h (o teto) e as 3 de 4h de sempre;
  - BTC 1h 30 dias com EMA 500 · S: nenhuma página anterior de 1h (o aquecimento ignora a média fixa);
  - MSTR (Yahoo) D com EMA 50 · 3D: nenhum pedido de `3d`, a opção aparece desativada e selecionada, a etiqueta no eixo é "EMA 50" e a pílula "EMA 50 · 3D";
  - nenhum erro no console.

  Não deu para separar, na primeira conferência, o pedido semanal do carregador do pedido dos sinais: o cache junta os dois. O caso 4h com 1h mostra que o carregador pede sozinho. Próximo passo: E4.
- **25/12/2026 — E4.** O desenho (`createChart`: `isFixedMa`, `maValues`, `key` e `ind.htf`, `tick`), a vela maior virtual, `htfIsStale` e a recarga sem cache no carregador. A conta do modo suave foi revista depois da medição com dados reais (ver "Achado da E4"). Verificado: `npm test` passa (878). Numa instância própria do server com o Chrome headless, lendo os dados das séries do Lightweight Charts:
  - a EMA 50 · S (suave) no D, 4h e 1h é **idêntica** (diferença 0) à EMA 50 do gráfico semanal no fechamento de cada semana, em 142, 71 e 18 semanas;
  - o maior salto entre velas vizinhas no modo suave é 0,29% (4h) e 0,098% (1h), contra 1,57% da escada; a escada tem 25 degraus em 1000 velas de 4h (uma por semana);
  - no 1h com "Ao vivo" ligado, o último ponto das duas linhas muda com o preço em 12 s;
  - nenhum erro no console.

  Não verificado ao vivo: a virada de uma semana com o gráfico aberto (a vela virtual e a recarga). Está coberto pelos testes. Próximo passo: E5.
- **26/12/2026 — E5.** Criada `cutFixedIntervals` (replay), com 1 teste. `visibleMas()` agora ignora as médias fixas, e a lista de foco é refeita no `loadChart`. Verificado: `npm test` passa (879). Numa instância própria do server com o Chrome headless:
  - replay do BTC D em 12/03/2025 (uma quarta-feira) com EMA 50 · S: a última vela da escada vale 77.038,72, exatamente a EMA 50 semanal com o fechamento da semana de 10/03 trocado pelo fechamento diário de 12/03, calculada à parte com as velas do server. Fora do replay, a mesma vela mostra 76.995,36, o valor final daquela semana, que no replay seria o futuro;
  - projetor de médias: no D, a lista "Média de foco" tem EMA 200 e EMA 20 · D (igual à vela do gráfico), sem a EMA 50 · S; no S, tem EMA 50 e EMA 200, sem a EMA 20 · D;
  - nenhum erro no console.

  Não verificado: avançar o replay vela a vela até a virada da semana. Ele usa o mesmo `render()`, e os testes cobrem a virada. Próximo passo: E6.
- **26/12/2026 — E6 (fechamento).** Revisão dos docs:
  - `indicadores.md`: resumo, casos de borda e "Como verificar";
  - mapa de arquivos do gráfico de preço, `AGENTS.md`, `docs/README.md` e lista de specs;
  - a decisão do modo suave foi para `decisoes.md`.

  Spec: `concluída`. Verificado: `npm test` e `node docs/verificar-cobertura.mjs`. Sem mudança de código.

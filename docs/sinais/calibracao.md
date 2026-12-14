---
titulo: Sinais — calibração da v1 (varredura histórica)
resumo: O que uma varredura do passado de 5 moedas mostrou sobre a frequência de cada sinal e o que o preço fez depois; base da regra do placar por famílias, do nome "Sobrecomprado" e da análise de pesos para os sinais fortes.
arquivos: []
rotas: []
eventos: []
storage: []
---

# Calibração da v1

> **Números refeitos em 14/12/2026.** A varredura original espiava um dia do futuro: cada dia era avaliado às 00:00 UTC do dia seguinte, e a linha das liquidações desse instante já traz o total do dia seguinte. Com a mesma amostra e o vazamento, o script novo reproduz os números antigos; sem ele, saem os desta página. **Nenhuma decisão mudou**: ver [O que a correção mudou](#o-que-a-correção-mudou).

Registro da revisão feita na etapa 6 (26/11/2026). Serve para explicar **por que** a regra do placar é a que é e o que ainda não se sabe.

> **Isto não é o backtest.** Foi uma conferência rápida, com as limitações listadas abaixo. O backtest de verdade continua planejado para a v2 (ver [planejamento](planejamento.md#backtest-dos-sinais)). Os números não devem ser lidos como taxa de acerto.

## Como foi feita

- **Moedas:** BTC, ETH, SOL, XRP e LINK, velas da Binance pelo server local.
- **Período:** de 01/05/2020 a 25/11/2026, um ponto por dia e por moeda: 11.169 dias-moeda. Cada moeda usa as 3000 velas diárias que a página carrega, e as 600 primeiras só aquecem os percentis e as médias (na SOL, a conta começa em abril de 2022).
- **Sem dado do futuro:** em cada dia, `analyzeSignals` recebeu só as velas até ele (a vela semanal em andamento fechada no preço do dia), o Fear & Greed e as liquidações até o último instante do dia. Os percentis usaram só o histórico anterior.
- **Sem funding:** a rota só devolve cerca de 166 dias; o sinal ficou indisponível na varredura.
- **Medida:** variação do fechamento 30 e 90 dias depois de cada dia.
- **Ferramenta:** [`calibrar.mjs`](calibrar.mjs), que usa o código real dos sinais. Para refazer, com o server ligado e a chave da Coinalyze: `node docs/sinais/calibrar.mjs`. Os números podem variar na última casa se a Coinalyze revisar o histórico.

### Limitações

- Dias seguidos com o mesmo sinal não são observações independentes: 400 dias podem ser 30 episódios. A tabela mostra os dois números.
- As 5 moedas sobem e descem juntas; na prática são poucos ciclos de mercado, e o período inclui a alta forte de 2020–2021.
- Nenhum limiar foi ajustado para melhorar estes números. Testar limiares na mesma amostra e escolher o melhor só produziria ajuste excessivo.

### O que a correção mudou

- **Quase nada por dia:** "cascata de longs" passou de 41% para 43% em alta depois de 30 dias, e a de shorts, de 61% para 58%. Os sinais de preço (RSI, divergência, esticagem) não mudam, porque não usam essas fontes.
- **Menos períodos na região de fundo:** 98 episódios, e não 112.
- **O dia em que a região acende ficou um pouco pior:** de 2024 em diante, 41% / 52% em alta (era 43% / 57%). Reforça a leitura de que ela não é um dia de compra.
- **"Fundo provável" (RSI semanal a favor) não mudou.**

## Linha de base

Em um dia qualquer, o preço estava mais alto 30 dias depois em 50% dos casos (mediana 0%) e 90 dias depois em 54% (mediana +4%). Um sinal só diz algo se ficar longe disso.

## Sinais de fundo, um a um

| Sinal | Dias ativos | Episódios | 30 dias: mediana / em alta | 90 dias: mediana / em alta |
|---|---|---|---|---|
| RSI semanal sobrevendido | 1,5% | 27 | +10% / 82% | +14% / 76% |
| Divergência de alta semanal | 2,2% | 7 | +12% / 74% | +30% / 91% |
| RSI diário sobrevendido | 3,4% | 107 | +1% / 55% | +14% / 70% |
| Divergência de alta diária | 3,9% | 46 | +2% / 55% | +2% / 55% |
| Esticagem diária para baixo | 11,4% | 101 | +3% / 56% | −5% / 45% |
| Esticagem semanal para baixo | 8,0% | 57 | −1% / 49% | −3% / 46% |
| Cascata de longs | 11,1% | 210 | −3% / 43% | −2% / 48% |
| Fear & Greed em medo extremo | 21,6% | 406 | −1% / 47% | −6% / 44% |

Leitura:

- Os sinais **raros** (RSI semanal, divergência semanal) vieram antes de altas com mais frequência, mas com poucos episódios (7 no caso da divergência semanal).
- Os sinais **frequentes** (medo extremo em 22% dos dias, cascata de longs e esticagem em cerca de 10%) sozinhos não disseram nada, ou vieram antes de mais queda: eles acendem durante toda a tendência de baixa, não só no fim.

## Sinais de topo, um a um

| Sinal | Dias ativos | Episódios | 30 dias: mediana / em alta | 90 dias: mediana / em alta |
|---|---|---|---|---|
| RSI diário sobrecomprado | 7,7% | 202 | +8% / 65% | +11% / 62% |
| RSI semanal sobrecomprado | 9,3% | 96 | +7% / 60% | +22% / 63% |
| Divergência de baixa diária | 6,1% | 67 | −1% / 48% | 0% / 50% |
| Divergência de baixa semanal | 5,1% | 17 | +2% / 55% | +12% / 62% |
| Esticagem diária para cima | 5,7% | 49 | 0% / 50% | +4% / 53% |
| Esticagem semanal para cima | 7,9% | 44 | +7% / 60% | +26% / 65% |
| Cascata de shorts | 6,5% | 141 | +3% / 58% | +4% / 53% |
| Fear & Greed em ganância extrema | 10,0% | 256 | +2% / 53% | +10% / 56% |

**Nenhum sinal de topo veio antes de quedas.** Quase todos vieram antes de **mais alta** que a linha de base: nesta amostra eles funcionaram como sinais de força, não de reversão. Só a divergência de baixa diária ficou na linha de base.

## Placar: sinais soltos × famílias

Muitos sinais medem a mesma coisa e acendem juntos (RSI diário e semanal; esticagem diária e semanal). Por isso foram comparadas duas formas de contar, sempre com no máximo 1 do lado oposto:

| Regra | Dias | Episódios | 30 dias: mediana / em alta | 90 dias: mediana / em alta |
|---|---|---|---|---|
| Fundo: 3 ou mais **sinais** (regra antiga) | 7,0% | 125 | +3% / 57% | +3% / 52% |
| Fundo: 4 ou mais sinais | 2,0% | 48 | +7% / 70% | +12% / 66% |
| Fundo: 3 ou mais **famílias** (regra adotada) | 4,1% | 98 | +5% / 64% | +12% / 66% |
| Fundo com o RSI semanal a favor (hoje, "Fundo provável") | 1,5% | 30 | +10% / 83% | +14% / 77% |
| Topo: 3 ou mais sinais (regra antiga) | 7,5% | 113 | +5% / 58% | +11% / 59% |
| Topo: 3 ou mais famílias (regra adotada) | 5,0% | 115 | +7% / 61% | +20% / 63% |

- **Fundo:** com 3 sinais soltos, o resultado era o da linha de base. Contando famílias, "fundo provável" ficou mais raro e veio antes de alta em cerca de dois terços dos dias. Foi o que motivou a troca.
- **Topo:** em nenhuma das formas "topo provável" veio antes de queda. Veio antes de mais alta.
- Por moeda, a regra por famílias também ficou mais equilibrada: "fundo provável" em 6,0% dos dias no BTC, 4,3% no ETH, 3,9% na SOL, 3,3% no XRP e 2,8% na LINK (com sinais soltos, o XRP e a LINK passavam de 8%).

## Limiares mais exigentes (testados e não adotados)

Como o medo extremo fica ativo em 22% dos dias, foi testada uma versão mais exigente: Fear & Greed em 15/85 e liquidações no percentil 95.

- Medo extremo até 15: ativo em 7,9% dos dias, e o resultado seguinte continuou perto da linha de base (30 dias: +1% / 52%).
- Cascata de longs no percentil 95: 6,7% dos dias, resultado um pouco pior (30 dias: −4% / 39%).
- "Fundo provável" por famílias: 2,7% dos dias, com resultado parecido (30 dias: +5% / 67%).

Não houve ganho claro, então os limiares ficaram como estavam.

## O que foi decidido

1. **O placar passou a contar famílias** (`SIGNAL_FAMILIES` em `signals/signals.js`): RSI, divergência de RSI, esticagem da média, sentimento do mercado e futuros. "Fundo provável" ou a região de topo exige 3 ou mais famílias de um lado e no máximo 1 do outro.
2. **Os limiares de cada sinal não mudaram.**

## Por dia × por vez

As tabelas acima contam **dias**: um período de 20 dias em "fundo provável" entra 20 vezes. Contando só o **dia em que a região acendeu** (uma vez por período, depois de mais de 14 dias apagada), o retrato é pior:

| "Fundo provável" (3 ou mais famílias) | 30 dias: em alta | 90 dias: em alta |
|---|---|---|
| Todos os dias da região, até 2023 | 72% | 63% |
| Só o dia em que acendeu, até 2023 (22 vezes) | 50% | 45% |
| Todos os dias da região, 2024 em diante | 57% | 69% |
| Só o dia em que acendeu, 2024 em diante (31 vezes) | 41% | 52% |

A região acende cedo: o primeiro dia costuma estar longe do fim da queda, e os dias seguintes (mais perto do fundo) é que puxam o resultado para cima. Leitura prática: "fundo provável" descreve uma **região** em que o preço costuma estar melhor meses depois, não um dia de compra. É também o que a janela mostra em "Nas N vezes anteriores", que conta por vez.

## Pesos para os sinais fortes (análise)

Pergunta (26/11/2026): como dar mais peso aos sinais que se mostraram fortes? Foram testadas pontuações no lugar da contagem de famílias, só para o lado de fundo. Para não escolher o que deu certo por acaso, cada forma foi ajustada com os dados **até 2023** e medida **de 2024 em diante**. Em cada família vale o sinal de maior peso, e o corte é o mais alto que, no período de ajuste, acende em ao menos tantos dias quanto a regra atual. O peso pela raridade é −log(fração dos dias em que o sinal fica ativo); o do resultado passado, quanto a parte de altas em 90 dias passa da linha de base.

| Forma de pontuar | Ajuste (até 2023), por vez: 30 / 90 dias em alta | Teste (2024 em diante), por vez: 30 / 90 dias em alta |
|---|---|---|
| Regra atual: 3 ou mais famílias | 50% / 45% (22) | 41% / 52% (31) |
| Peso pela raridade do sinal (quanto mais raro, mais vale) | 52% / 48% (23) | 36% / 48% (29) |
| Peso pelo resultado passado de cada sinal | 54% / 79% (28) | 45% / 58% (77) |
| Peso pelo prazo (semanal vale 2, diário vale 1) | 48% / 52% (27) | 43% / 46% (32) |
| 3 ou mais famílias **e** algum sinal semanal | 53% / 47% (15) | 78% / 89% (9) |
| 3 ou mais famílias **e** RSI semanal a favor (o nível adotado) | 43% / 57% (7) | 100% / 100% (8) |
| Só RSI semanal sobrevendido ou divergência de alta semanal | 40% / 70% (10) | 100% / 100% (10) |

Linha de base por dia: 52% / 59% até 2023 e 48% / 47% depois.

O que os números dizem:

- **Pesos numéricos não trouxeram ganho confiável fora da amostra.** Raridade e prazo ficaram iguais ou piores que a regra atual no teste. O peso pelo resultado passado foi de longe o melhor no ajuste (79% em 90 dias) e caiu para 58% no teste: um pouco acima da regra atual (52%), mas acendendo 77 vezes em vez de 31, e em 30 dias abaixo da metade (45%). Ele também depende demais da fórmula: variantes parecidas, testadas na conferência do script, deram de 50% a 100% no teste. A fórmula da análise original não ficou registrada, então essa linha não é comparável com a antiga (74% no ajuste e 50% no teste).
- **O que se manteve nos dois períodos foi a força dos sinais semanais de RSI** (sobrevenda e divergência de alta). Por dia, eles vieram antes de alta em 76% / 82% dos dias até 2023 e em 79% / 88% depois. Mas são só 10 vezes em cada período, e por vez o período de ajuste foi fraco em 30 dias (40%).

Recomendação: em vez de uma soma de pesos, um **segundo nível** na região. "Fundo provável" continua como está, e passa a "Fundo forte" quando entre os sinais ativos há RSI semanal sobrevendido ou divergência de alta semanal. É simples de explicar, não depende de números ajustados ao passado e usa a única diferença que apareceu nos dois períodos. Fica a ressalva das 10 vezes: é uma aposta razoável, não uma regra provada. **Decisão (26/11/2026):** adotado, com outros nomes. A região de fundo comum passou a se chamar "Sobrevendido" (par de "Sobrecomprado"), e o nível com o RSI semanal a favor ficou com o nome "Fundo provável". Nas tabelas deste doc, "fundo provável" ainda é o nome antigo da região comum (3 ou mais famílias).

O lado de topo não entrou na análise: nenhum sinal de topo veio antes de quedas, então não há "forte" para destacar.

## O que ficou em aberto

- ~~O nome "Topo provável"~~: decidido em 26/11/2026. A região de topo passou a se chamar **"Sobrecomprado"**, que descreve o que os sinais medem sem prometer reversão.
- ~~Peso por sinal~~: analisado na seção acima e decidido (dois níveis, sem pesos numéricos).
- **Fundo depende de a queda parar.** Medo extremo, cascata de longs e esticagem acendem durante toda a baixa. Um filtro do tipo "o preço parou de fazer mínimas" (ou a divergência, que já exige isso) pode separar o fim da queda do meio dela. Ideia para testar no backtest.
- **Funding** não foi avaliado.

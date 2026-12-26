---
titulo: Indicadores (médias móveis e Bollinger; médias do volume)
resumo: Botão "Indicadores" do cabeçalho, que abre a lista vertical (médias móveis e Bollinger do preço) e a mesma lista de pílulas para as médias do volume, na engrenagem do painel de Volume; cor/opacidade/parâmetros, ocultar, remover e reordenar arrastando; calculados no front sobre as velas carregadas, com velas de aquecimento; média móvel com intervalo fixo (ex.: EMA 50 · S em qualquer tempo gráfico), suave ou em escada.
arquivos: [public/components/price-chart/indicatorControls.js, public/components/price-chart/PriceChartPanel.js, public/components/price-chart/chart/movingAverage.js, public/components/price-chart/chart/fixedIntervalMa.js, public/components/price-chart/fixedIntervalData.js, public/components/price-chart/chart/bollinger.js, public/components/price-chart/chart/createChart.js, public/components/price-chart/chart/futuresPanes.js]
rotas: []
eventos: []
storage: [priceChartIndicators, priceChartMovingAverages, priceChartIndicatorsVisible, priceChartVolumeAverages]
---

# Indicadores

## O que faz

Na barra de controles acima do gráfico, ao lado das Camadas, fica o botão **Indicadores** (`#price-chart-mas-btn`). Ele mostra uma bolinha com a cor de cada indicador do preço (esmaecida se oculto) e a quantidade ("Nenhum" sem indicadores); quem o desenha é `renderIndicatorsButton()` em `PriceChartPanel.js`, no boot e a cada mudança da lista. Clicar abre um menu (`#price-chart-mas-pop`, no mesmo estilo do menu de Camadas, posicionado por `keepPopInWindow`) com as pílulas **uma abaixo da outra** (`#price-chart-mas`, classe `pcm-vertical`). Editar, ocultar, remover, adicionar e arrastar não fecham o menu; clique fora ou Esc fecha. Dentro do menu, o editor de cada pílula e o menu "+ Adicionar" abrem na própria lista, empurrando as pílulas de baixo (o menu rola), em vez de flutuar por cima.

O botão "+ Adicionar" (no fim da lista `#price-chart-mas`) oferece dois tipos:

- **Média móvel** (SMA ou EMA) sobre o fechamento, desenhada no painel de preço.
- **Bandas de Bollinger:** média simples ± k desvios padrão (populacional, como no TradingView), com preenchimento entre as bandas.

As **médias móveis do volume** usam a mesma lista de pílulas, mas ficam na **engrenagem do título do painel de Volume** ("+ Média móvel"), e são desenhadas nesse painel. O CVD/Delta é um painel das Camadas, configurado pela engrenagem dele. Os dois estão em [paineis-de-futuros](paineis-de-futuros.md).

Cada indicador vira uma pílula. Clicar no nome abre o editor (tipo, período 2–1000, desvios 0,5–5, opacidade, cor). Há também 👁 ocultar/exibir e × remover. Novas médias usam por padrão os períodos 20, 50, 100 e 200 ainda não usados e uma cor livre da paleta.

**Intervalo fixo** (plano na [spec](../../specs/media-movel-intervalo-fixo.md)). Uma média móvel do preço pode ficar presa a um intervalo: uma EMA 50 · S (semanal) aparece no mesmo lugar no 1h, no 4h ou no D. No fechamento de cada semana, o valor é o mesmo da EMA 50 do gráfico semanal.
- **Editor:** numa média móvel do preço, o campo **Intervalo** (`.pcm-interval`) tem "Do gráfico" (padrão), 1 hora, 4 horas, Diário, 3 dias, Semanal e Mensal. Com um intervalo fixo, aparece a caixa **Suavizar (sem degraus)** (`.pcm-smooth`), ligada por padrão. O nome da pílula e da linha ganha o sufixo curto ("EMA 50 · S"; 1h, 4h, D, 3D, S, M).
- **Ativo do Yahoo:** o editor desativa o que o Yahoo não tem ("3 dias (só Binance)"), via `setFixedIntervalChoices`. Uma média salva com esse intervalo continua salva, mas nesse ativo é tratada como "Do gráfico" (`effectiveFixedInterval`): a etiqueta no eixo fica sem o sufixo.
- **Velas do intervalo fixo:** o painel as carrega (`fixedIntervalData.js`): uma página por intervalo em uso e, se a média ainda não tiver valor na primeira vela do gráfico, as anteriores, até 10 páginas. Uma média fixa não pede velas de aquecimento do gráfico (`maxMaPeriod`).
- **Suave (padrão) × escada:**
  - **Escada:** um degrau por vela do intervalo fixo, com o valor final dela. Na vela que está aberta, o degrau é o valor ao vivo (igual à última vela do gráfico semanal) e mexe com o preço.
  - **Suave:** anda do valor final da semana anterior até o valor ao vivo, na proporção do quanto da semana já passou. Por isso não tem degraus e não usa preço futuro. Na semana aberta, ela está "no caminho": só encontra o valor da semanal no fechamento. Para ver o valor ao vivo da média semanal, use a escada.
- **Sem as velas do intervalo fixo:** enquanto elas não chegam, a linha fica vazia. Se faltar histórico (menos velas maiores que o período), ela começa mais tarde.
- **Semana nova com o gráfico aberto:** a semana que acabou de começar é calculada com o preço do gráfico até as velas semanais serem recarregadas, sem cache e no máximo a cada 30 s. A linha não fica com buraco.
- **Replay e projetor:** no replay, as velas do intervalo fixo são cortadas no ponto do replay, e a semana em andamento usa o último fechamento visível ([replay](replay.md)). O [projetor de médias](projetor-de-medias.md) ignora as médias fixas de outra vela.

**Reordenar arrastando:** segure uma pílula e arraste. A alça de 6 pontos no início de cada pílula (`.pcm-grip`, cursor de mão) indica que dá para arrastar, mas a pílula inteira serve de pegador. Ela muda de lugar na linha enquanto o mouse anda e fica destacada (`.is-dragging`). Ao soltar, a ordem nova é salva na própria lista (`priceChartIndicators` ou `priceChartVolumeAverages`). Ela muda só a posição das pílulas: as linhas já desenhadas no gráfico são reaproveitadas pelo `id` (`drawIndicators` em `createChart.js`), então quem fica por cima no gráfico não muda. Vale para as duas listas (preço e volume). Detalhes:
- Só vira arraste depois de 5 px com o botão apertado (`DRAG_THRESHOLD`). Menos que isso é clique normal (abrir o editor, olho, ×). O clique que o navegador dispara ao soltar um arraste é engolido (`swallowClick`), para não abrir o editor nem ocultar ou remover sem querer.
- Não começa dentro do editor aberto (`.pcm-pop`: inputs, slider de opacidade, cor), e começar um arraste fecha os editores.
- A posição na tela é decidida pela metade da pílula sob o mouse: a vertical na lista do menu Indicadores (`flex-direction: column`) e a horizontal na lista em linha do painel de Volume, o que funciona também quando as pílulas quebram linha. Ao soltar, `reorderByIds(list, ids)` (função pura, testada em `test/public/indicatorOrder.test.js`) reordena a lista pela ordem dos `data-id` na tela. Se nada mudou, não salva nem redesenha.

**Olho geral** (`.pcm-all`, "Ocultar todos"/"Exibir todos", no topo da lista): exibe/oculta **todos** os indicadores do preço (médias e Bollinger) de uma vez. As médias do volume não entram: elas somem junto com o painel de Volume. É uma regra por cima da exibição individual: não altera o `visible` de cada um. Desligado, `getIndicators()` devolve todos com `visible: false` e as pílulas ficam esmaecidas; ao religar, cada um volta ao seu estado. Fica salvo em `priceChartIndicatorsVisible`.

## Página

- `indicatorControls.js`:
  - `createIndicatorList({ kinds, storageKey, legacy?, legacyKey?, allVisibleKey?, addLabel? })` → `{ get(), mount(container, onChange) }`: uma lista de pílulas, reordenável arrastando (`reorderByIds`). Há duas instâncias:
    - a do preço (`ma`, `bb`), com olho geral: `initIndicatorControls(container, { onChange })` e `getIndicators()`;
    - a do volume (`vma`): `initVolumeAverageControls(container, { onChange })` (chamada por `paneSettings.js`) e `getVolumeAverages()`.
  - Sem lista salva, uma instância herda a antiga (`legacy`) e já a grava na chave nova.
  - `handleColorClick` e `watchColorPickerClose` tratam o seletor de cor nativo, e `paneSettings.js` também os usa.
  - Formato de cada item: `{ id, kind: "ma"|"vma"|"bb", period, type?, mult?, interval?, smooth?, color "#rrggbb", opacity, visible }`, normalizado por `normalizeIndicator()` (testado em `test/public/indicators.test.js`). `interval` (um de `FIXED_MA_INTERVALS`, ou `null` = o do gráfico) e `smooth` (padrão `true`) existem só nas médias do preço (`ma`); itens antigos ganham `interval: null`. O nome da pílula vem de `indicatorLabel()`. O aquecimento (`maxMaPeriod`) considera também as médias do volume, quando o painel de Volume está ligado.
  - `onChange` → `PriceChartPanel`: `render()` + `ensureWarmup()`, que carrega histórico se faltarem velas para a média.
  - O seletor de cor nativo tem um tratamento especial para não reabrir no mesmo clique (`dataset.open`).
- `chart/movingAverage.js`:
  - `movingAverage(points, period, type, field)`: o resultado fica alinhado às velas, com `null` no aquecimento. A EMA começa pela SMA das primeiras `period` velas.
  - `maColor({ color, opacity })` → `rgba`. `maLabel` → `"SMA 20"` (com intervalo fixo, `"EMA 50 · S"`, via `fixedIntervalSuffix`). Também ficam aqui `FIXED_MA_INTERVALS`, `FIXED_MA_INTERVAL_NAMES` e `normalizeFixedInterval`: o arquivo não tem imports porque o server (`server/alerts/indicatorRule.js`) também o usa.
  - `maLabelColor({ color, opacity })`: cor da etiqueta da média no eixo (preço e volume), com a mesma opacidade da linha. O Lightweight Charts ignora a transparência nas etiquetas, então a cor vai já misturada com o fundo do gráfico (`CHART_BG`, igual ao `--card` de `core/base.css`), pela opção `priceLineColor` da série. O texto da etiqueta continua opaco.
- `chart/fixedIntervalMa.js` (plano em [media-movel-intervalo-fixo.md](../../specs/media-movel-intervalo-fixo.md)): média móvel presa a um intervalo (ex.: EMA 50 do semanal em qualquer tempo gráfico).
  - `alignToHigherTimeframe(points, htfPoints, interval, htfInterval?)` acha a vela maior que contém o fim de cada vela do gráfico. A seguinte à última vira uma vela maior virtual (índice `htfPoints.length`), e um buraco nos dados dá -1.
  - `fixedIntervalMovingAverage(points, htfPoints, { period, type, smooth, interval, htfInterval })` dá os valores alinhados às velas (as contas estão no comentário do topo do arquivo).
  - `htfIsStale` diz quando recarregar a página mais recente das velas maiores. `effectiveFixedInterval`, `fixedIntervalNeeds` e `htfNeedsOlder` servem ao painel.
  - No `createChart`, `maValues()` escolhe entre a média normal e a fixa (`isFixedMa`). No tempo real (`tick`), a suave troca só o último ponto e a escada refaz a série.
- `fixedIntervalData.js`: `createFixedIntervalLoader({ load, onLoaded, pageSize, maxPages, retryMs })` → `{ sync({ asset, points, needs }), reset() }`. O `PriceChartPanel` chama `sync` a cada `render()`, com as necessidades de `fixedIntervalNeeds` (maior período por intervalo), e recebe `{ [intervalo]: velas }`, que vai para o `chart.update({ fixedIntervals })`. As velas vêm de `getKlines`, com o mesmo cache das velas do gráfico. A troca de ativo descarta as respostas velhas, um erro espera 60 s para tentar de novo e o Atualizar do topo (`refreshLayers`) zera tudo com `reset()`.
- `chart/bollinger.js`: `bollinger(points, period, mult)` → `{ basis, upper, lower }`. A classe `BandFill` é um primitive do Lightweight Charts que preenche entre as duas curvas, porque a biblioteca não tem esse recurso.
- `createChart.drawIndicators()` cria, atualiza e remove as séries por `id`. Só recalcula quando mudam as velas ou os parâmetros (`key`; nas médias fixas, também o intervalo, o `smooth` e as velas do intervalo, `ind.htf`). Ao trocar Linha/Velas, os indicadores são recriados na nova série. As velas/linha do preço ficam **na frente** das médias e do Bollinger: no fim de cada `update()`, `bringPriceToFront()` põe a série principal por último no painel 0 (`setSeriesOrder`), à frente também do projetor de médias e do custo de mineração.
- `futuresPanes.setVolumeAverages(list)` desenha as médias do volume no painel 1, e os valores aparecem no título do painel de volume.

## Persistência

`priceChartIndicators` (JSON, médias e Bollinger do preço). A chave legada `priceChartMovingAverages` é lida se a nova não existir e apagada no primeiro save. As médias do volume ficam em `priceChartVolumeAverages`. Na primeira carga, elas são copiadas dos itens `vma` que ainda estiverem em `priceChartIndicators`.

## Casos de borda

- Período maior que o número de velas disponíveis: a linha fica vazia até carregar o histórico. `MAX_PERIOD = 1000` equivale a uma página de aquecimento.
- Os indicadores usam as velas da **vela atual** (uma SMA 20 em D é diferente de uma SMA 20 em 4h), a não ser as médias com **intervalo fixo**, que usam as velas do intervalo delas.
- Média com intervalo fixo sem histórico suficiente (menos velas do intervalo dela que o período, ex.: EMA 50 · S numa moeda listada há 30 semanas): a linha começa mais tarde, como no gráfico semanal.
- Média com intervalo fixo menor que a vela do gráfico (ex.: 4h fixo num gráfico diário): cada vela do gráfico fica com o valor do fim dela, ou seja, o da última vela de 4h do dia.
- Média de 1h fixo num gráfico de anos: as velas de 1h param em 10 páginas (`maxPages`), e antes disso a linha fica vazia.
- Ativo do Yahoo: num pregão, a semana termina na sexta. No modo suave, a semana fechada usa a posição da vela no grupo, então ele bate com o valor da semana na sexta.

## Como verificar

1. Adicione SMA 200 em D com período de 1 ano: a linha já começa preenchida (aquecimento).
2. Troque para EMA.
3. Adicione BB e mude σ.
4. Na engrenagem do painel de Volume, clique em "+ Média móvel": ela aparece no painel de volume.
5. Recarregue: tudo persiste.
6. Oculte um indicador pelo seu olho e depois clique no olho geral: todos somem. Clique de novo: voltam todos, menos o que estava oculto individualmente.
7. Clique no botão Indicadores: a lista abre na vertical, com as bolinhas do botão nas cores dos indicadores. Oculte, edite e remova uma média: o menu continua aberto e o botão acompanha (cor esmaecida, quantidade). Clique fora ou Esc: fecha.
8. No menu, arraste uma pílula (pelo nome) para cima ou para baixo: ela muda de lugar enquanto o mouse anda. Ao soltar, o editor não abre. Recarregue: a ordem persiste. Um clique simples no nome continua abrindo o editor, e o olho e o × continuam funcionando. Com o editor aberto, arrastar o slider de opacidade não move a pílula. Repita na engrenagem do painel de Volume com duas médias.
9. Numa EMA 50, escolha Intervalo "Semanal": o nome vira "EMA 50 · S". Troque a vela do gráfico entre D, 4h e 1h: a linha fica no mesmo lugar, e no S fica igual a uma EMA 50 normal. Desligue "Suavizar": aparecem os degraus semanais. Numa ação do Yahoo, "3 dias" aparece desativado.

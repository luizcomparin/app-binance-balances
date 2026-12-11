---
titulo: Ferramentas de desenho e régua de medição
resumo: Linha de tendência, raio, horizontal, retângulo, canal paralelo, retração de Fibonacci, medição de preço e posição comprada/vendida (long/short, com quantidade pelo risco, risco/retorno e resultado do trade), salvos por moeda, com copiar/colar (Ctrl+C/Ctrl+V) e desfazer/refazer (Ctrl+Z/Ctrl+Y); configurações por desenho e estilos salvos (todas as ferramentas); régua temporária com Shift+clique mostrando variação, velas, tempo e volume.
arquivos: [public/components/price-chart/chart/drawings.js, public/components/price-chart/chart/channel.js, public/components/price-chart/chart/fibonacci.js, public/components/price-chart/chart/horizontalLine.js, public/components/price-chart/chart/rectangle.js, public/components/price-chart/chart/position.js, public/components/price-chart/chart/trendLine.js, public/components/price-chart/chart/drawingStyles.js, public/components/price-chart/drawingSettings.js, public/components/price-chart/drawingSettings.css, public/components/price-chart/drawingStyleLibrary.js, public/components/price-chart/chart/undoHistory.js, public/components/price-chart/chart/drawingToolbar.js, public/components/price-chart/chart/measureTool.js, public/components/price-chart/chart/createChart.js]
rotas: []
eventos: []
storage: [priceChartDrawingStyles, price-chart-drawings, price-chart-drawings-visible, price-chart-draw-toolbar]
---

# Desenhos e régua

## Desenhos (`chart/drawings.js`)

Ferramentas (`TOOLS`):

| Ferramenta | Cliques |
|---|---|
| `trend` (linha de tendência) | 2 |
| `ray` (raio) | 2 |
| `hline` (linha horizontal) | 1 |
| `rect` (retângulo) | 2 |
| `channel` (canal paralelo) | 3 (2 pontos + deslocamento `dp`; `log: true` quando `dp` está em log do preço) |
| `fib` (retração de Fibonacci) | 2 (início e fim do movimento) |
| `measure` (medição de preço) | 2 |
| `long` (posição comprada) | 1 (a entrada; alvo, stop e largura nascem com o tamanho padrão) |
| `short` (posição vendida) | 1 (idem) |

Uso:

- Escolha a ferramenta na barra; cada clique marca um ponto. Terminado o desenho, a ferramenta volta ao cursor (como no TradingView).
- **Olho** (início da barra, `.lwc-draw-eye`): exibe/oculta todos os desenhos da moeda (inclusive as etiquetas das linhas horizontais no eixo). Ocultos, não dá para selecionar nem arrastar, e a seleção é desfeita (o Del não apaga o que não se vê). Escolher uma ferramenta volta a exibir. O estado fica em `price-chart-drawings-visible` (`drawings.setVisible` / `isVisible`, avisado à barra por `onVisibleChange`). A régua do Shift não é afetada.
- Clicar num desenho seleciona. Arrastar pelo corpo move; arrastar pelas bolinhas edita. O retângulo tem bolinhas nos 4 cantos e no meio das 4 arestas: as do meio redimensionam só em um eixo (as de cima/baixo só o preço, as dos lados só o tempo). No `TOOLS`, `null` no tempo ou no preço de um handle marca essa bolinha de meio de aresta; o 4º item do handle (`"t"` ou `"p"`, lido por `handleEdits`) limita a bolinha a um eixo sem mudar onde ela fica (usado nas posições). Sobre elas o cursor vira seta de redimensionar no eixo dela (`ns-resize` em cima/baixo, `ew-resize` nos lados), pelas classes `is-draw-resize-ns`/`is-draw-resize-ew` do contêiner (em `chart.css`).
- **Del/Backspace** apaga o selecionado (ignorado dentro de inputs). **Esc** cancela o desenho em andamento ou tira a seleção.
- **Ctrl+Z** desfaz e **Ctrl+Y** (ou **Ctrl+Shift+Z**; no Mac, Cmd) refaz: criar, apagar, mover pelo corpo e editar pelas bolinhas (inclusive a largura do canal). Também pelos botões **↶ ↷** da barra (`.lwc-draw-undo`/`.lwc-draw-redo`), esmaecidos quando não há passo. Detalhes:
  - O histórico é **por moeda** (`histories`, um `createUndoHistory` de `chart/undoHistory.js` para cada) e **só na memória**: recarregar a página zera o histórico, mas os desenhos continuam salvos. Limite de 100 passos (`UNDO_LIMIT`).
  - Cada passo é uma cópia inteira de `items` (`snapshot()`, com `structuredClone`) de antes da mudança, gravada por `record()` em `finishDraft`, `paste`, `remove` e no fim do arraste. O arraste guarda a cópia no `pointerdown` (`drag.before`) e só grava se algo mudou (`drag.moved`): um clique para selecionar não vira passo. Qualquer mudança nova apaga o refazer.
  - Desfazer ou refazer (`restore()`) troca `items`, salva em `price-chart-drawings`, mantém a seleção se o desenho ainda existe e volta a exibir os desenhos se o olho os tinha ocultado.
  - Com um desenho pela metade, Ctrl+Z só cancela esse desenho; durante um arraste, nada acontece. As teclas são ignoradas dentro de inputs e com a aba do gráfico de preço fechada (`container.getClientRects()` vazio), para não desfazer o que não se vê.
- **Ctrl+C** copia o desenho selecionado e **Ctrl+V** cola (no Mac, Cmd). Detalhes:
  - A cópia entra com o **meio do desenho no mouse** e já selecionada. Com o mouse fora do gráfico, entra ao lado do original (mesma moeda e original à vista) ou no meio do gráfico. Se fosse cair em cima de um desenho do mesmo tipo (Ctrl+V repetido, por exemplo), é afastada em passos de 20 px (`PASTE_NUDGE`).
  - Vale entre moedas: copie numa, troque de moeda e cole. Em **outra moeda** ou na **escala log**, a altura do desenho é mantida em proporção (%); na mesma moeda em escala linear, em preço (`copyAtPrice`, testada em `test/public/drawings.test.js`). No tempo, o desenho anda em velas inteiras.
  - O desenho copiado (`clipboard`) fica **só na memória** da página: não usa a área de transferência do sistema e some ao recarregar.
  - Colar é um passo do Ctrl+Z, cancela um desenho pela metade e volta a exibir os desenhos se o olho os tinha ocultado. Segurar Ctrl+V cola uma vez só.
  - As teclas são ignoradas dentro de inputs e com a aba do gráfico fechada. Com texto selecionado na página, o Ctrl+C continua copiando o texto; selecionar um desenho (`select()`) desfaz a seleção de texto.
- Depois do primeiro ponto de um desenho, **botão direito**, **Esc** ou **Del/Backspace** cancelam o desenho em andamento (sem apagar o selecionado) e a ferramenta volta ao cursor (`drafting()` em `drawings.js`).
- Os pontos são guardados como `{ ms, price }` (instante, não índice). Por isso valem em qualquer tamanho de vela e não se deslocam quando o histórico antigo carrega. Antes ou depois dos dados, o índice é extrapolado pela duração da vela.
- O desenho é feito num primitive anexado à série principal (`drawings.primitive`), na camada `bottom`: fica atrás das velas e das médias (o preço na frente de tudo). A régua do Shift continua na camada `top`.
- **Escala logarítmica** (`isLog()`, vindo de `createChart`): as linhas são retas na tela entre os pontos, em qualquer escala. O canal criado ou editado na escala log guarda `dp` como distância em log do preço (`log: true`, `channelOffset`/`shifted`), e a base dele (`priceOnLine`) é interpolada no log, para as duas linhas ficarem paralelas na tela. Visto na outra escala, o canal deixa de ser paralelo, como no TradingView. Arrastar um desenho pelo corpo na escala log move os pontos em proporção (%), não em preço.
- **Linha horizontal** (`hline`, em `chart/horizontalLine.js`): no estilo Padrão (`HLINE_DEFAULT`), azul, 2 px, contínua, com a etiqueta de preço no eixo e sem texto. Configurável:
  - **Linha:** cor (a etiqueta no eixo acompanha), espessura, traço e **Etiqueta de preço no eixo** (liga/desliga).
  - **Texto** escrito na linha (até 100 caracteres, uma linha só; `cleanText`), com cor, tamanho, **alinhamento** ao longo da linha (esquerda, centro ou direita, a 8 px da borda) e **posição** (acima ou abaixo da linha). O desenho muda a cada tecla. Texto vazio ou só com espaços não aparece.
  - Clicar no texto também seleciona a linha: `hlineTextBox` estima a área dele (sem canvas, 0,6 × o tamanho da fonte por caractere). `hlineTextPlace` e `hlineTextBox` são testadas em `test/public/horizontalLine.test.js`.
- **Linha de tendência** (`trend`, em `chart/trendLine.js`): no estilo Padrão (`TREND_DEFAULT`), azul, 2 px e contínua. Configurável: cor, espessura e traço; e **Estender para a esquerda/direita**, que prolonga a reta além do ponto de menor/maior x até sair do gráfico (`trendSegment`, testada em `test/public/trendLine.test.js`). Com as extensões, dá para pegar a linha em qualquer ponto dela; as bolinhas continuam nos pontos salvos. **Shift** segurado depois do 1º clique trava a linha na direção mais próxima do mouse entre o eixo x (horizontal: mesmo preço do 1º ponto), o eixo y (vertical: mesma vela) e as diagonais de 45° na tela (`snapAngle`, testada no mesmo arquivo; aplicada em `snapTrend`, na prévia e no 2º clique). Apertar ou soltar o Shift sem mexer o mouse já atualiza a prévia. Nesse momento o Shift + clique é da linha, não da régua (`drawings.isSnapping()` vira o `isBlocked` de `createMeasureTool`).
- **Raio** (`ray`, também em `chart/trendLine.js`): no estilo Padrão (`RAY_DEFAULT`), azul, 2 px e contínuo. Configurável: cor, espessura e traço (`normalizeRayStyle`). Não tem extensões: ele já sai do 1º ponto e passa pelo 2º até a borda. O **Shift** trava a direção do mesmo jeito que na linha de tendência (eixo x, eixo y ou 45°).
- **Retângulo** (`rect`, em `chart/rectangle.js`): no estilo Padrão (`RECT_DEFAULT`), borda azul de 2 px e fundo azul a 15%. Configurável: cor, espessura e traço da borda; fundo (liga/desliga, cor e opacidade); linha do meio (tracejada na metade da altura, com cor); e **Estender para a esquerda/direita**, que leva as arestas de cima e de baixo e o fundo até a borda do gráfico, sem a aresta vertical daquele lado (`rectShape`, testada em `test/public/rectangle.test.js`). As bolinhas continuam nos pontos salvos. **Texto** dentro do retângulo (até 100 caracteres, uma linha só, o mesmo `cleanText` da linha horizontal), com cor, tamanho e alinhamento **horizontal** (esquerda, centro, direita) e **vertical** (em cima, no meio, embaixo), a 6 px das bordas. Com o retângulo estendido ou saindo da tela, o texto se alinha à parte visível dele (`rectTextPlace`, testada no mesmo arquivo).
- **Canal paralelo** (`channel`, em `chart/channel.js`): no estilo Padrão (`CHANNEL_DEFAULT`), linhas azuis de 2 px, fundo azul a 15% e linha do meio tracejada. Configurável: cor, espessura e traço das duas linhas; fundo (liga/desliga, cor e opacidade); linha do meio (liga/desliga e cor); e **Estender para a esquerda/direita**, que prolonga as três linhas e o fundo na mesma inclinação até sair do gráfico (`channelShape`, testada em `test/public/channel.test.js`, que usa o `trendSegment` da linha de tendência). As bolinhas continuam nos pontos salvos.
- **Retração de Fibonacci** (`fib`, em `chart/fibonacci.js`): clique no início do movimento (nível 1) e depois no fim (nível 0), como no TradingView. Detalhes:
  - No estilo Padrão (`FIB_DEFAULT`): 0, 0,236, 0,382, 0,5, 0,618, 0,786 e 1, cada um com cor, faixa e etiqueta "nível (preço)". São salvos os dois pontos e o `style`; os preços são recalculados por `fibRows`.
  - São 16 níveis, todos com valor e cor editáveis. Os desligados no Padrão são 1,272, 1,618, 2,618, 3,618, 4,236, 1,414, 2, -0,272 e -0,618.
  - **Projeção:** acima de 1, o nível passa do **início** do movimento; abaixo de 0, passa do **fim**. Para projetar além do fim com 1,272, 1,618 etc., ligue **Inverter** (troca o 0 com o 1). Projeção que daria preço zero ou negativo não aparece, sem esconder os outros níveis.
  - Os níveis são proporção do **preço**, também na escala log: o preço de cada nível não muda ao trocar de escala (só o espaçamento na tela).
  - As etiquetas ficam à esquerda das linhas ou, sem espaço ali, dentro do desenho. Com os níveis muito juntos, `fibLabels` mostra só os mais importantes (0, 1, 0,618, 0,5…).
  - Para selecionar ou mover, pegue por uma das linhas (níveis ou a diagonal tracejada). A área entre elas não captura o mouse, para não atrapalhar arrastar o gráfico.
- **Medição de preço** (`measure`): é a mesma régua do Shift + clique, só que durável (salva, selecionável, arrastável e apagável como os outros desenhos). Usa `measureLines` e `paintMeasure` de `measureTool.js`. É configurável (`MEASURE_DEFAULT`/`normalizeMeasureStyle`, também em `measureTool.js`): cor de alta e de queda, opacidade do fundo, setas (liga/desliga), quais linhas a etiqueta mostra (variação, barras e tempo, volume; `measureLabel`, testada em `test/public/measureTool.test.js`; tudo desligado = sem etiqueta) e o tamanho do texto. O Padrão é o visual da régua do Shift, que não tem configurações. O texto (variação, barras, tempo, volume) é recalculado a cada desenho, então reflete o tamanho de vela atual. Para selecionar, clique dentro da área.
- **Posição comprada/vendida** (`long`/`short`, em `chart/position.js`), como no TradingView. Detalhes:
  - Um clique marca a **entrada**; o desenho nasce com o alvo e o stop a 1/10 da altura do gráfico (no mínimo 40 px) e largura de 1/6 da largura (no mínimo 10 velas), em `newPosition` (`drawings.js`). No long o alvo fica acima e o stop abaixo; no short, o contrário.
  - Pontos salvos (3): `[entrada (início), alvo (fim), stop (início)]`. `validDrawing` exige o fim depois do início e os preços na ordem do lado (`validPositionPrices`).
  - **Bolinhas:** entrada à esquerda (tempo e preço), alvo e stop à esquerda (só o preço, seta vertical) e o fim da linha de entrada à direita (só o tempo, seta horizontal). Arrastar uma bolinha não deixa o alvo ou o stop passar da entrada, nem a entrada passar deles (`clampPositionPrices`, via `fixPosition`), e o fim fica pelo menos 1 vela depois do início. Pelo corpo, move tudo.
  - **Números** (`positionStats`): risco = % do tamanho da conta ou valor fixo; **quantidade** = risco ÷ distância até o stop, arredondada para baixo nas casas escolhidas; valor no alvo e no stop (na moeda de cotação), variações em preço e % e **risco/retorno** (distância do alvo ÷ distância do stop).
  - **Resultado do trade** (`positionOutcome`), nas velas entre o início e o fim: entra na 1ª vela que passa pela entrada e sai na 1ª que toca o stop ou o alvo (as duas na mesma vela: conta o stop, o caso conservador). A etiqueta do meio mostra "Aguardando entrada", "P&L aberto" (pelo fechamento da última vela do intervalo), "Alvo atingido" ou "Stop atingido", com a quantidade, e o risco/retorno embaixo; fica verde com resultado ≥ 0 e vermelha abaixo. Como é recalculado a cada desenho, acompanha a vela ao vivo e o tamanho de vela atual.
  - **Etiquetas** (`positionLabels`): "Alvo: variação (%), Valor: …" do lado de fora da zona de lucro, "Stop: …" do lado de fora da zona de prejuízo, e a central sobre a linha de entrada.
  - **Configurações** (`POSITION_DEFAULT`/`normalizePositionStyle`, mesmos campos nas duas, cada uma com os seus estilos salvos): tamanho da conta, risco em % da conta ou em valor, risco, casas da quantidade; cores do alvo, do stop e da linha de entrada e opacidade do fundo; quando mostrar as etiquetas (sempre, ou só com o mouse em cima/selecionada), quais mostrar (alvo, resultado e risco/retorno, stop), cor e tamanho do texto. Os números usam o campo `kind: "num"` do diálogo (a normalização limita: conta e risco > 0; risco em % até 100).
  - Testadas em `test/public/position.test.js`.
- A etiqueta de preço no eixo de cada linha horizontal é uma **linha de preço nativa invisível** (`createPriceLine` com `lineVisible: false`), mantida por `syncAxisLabels()`: criada, movida (ao arrastar), recolorida (cor da linha) e removida junto com o desenho ou quando a etiqueta é desligada nas configurações, e recriada na série nova quando o modo Linha/Velas muda (no `attached` do primitive).
  - **Não use `priceAxisViews` no primitive.** O Lightweight Charts 5.0.8 não encaixa essas etiquetas no arranjo que afasta as etiquetas sobrepostas, e com elas presentes as outras (ordens abertas, preços médios, médias) iam parar empilhadas no topo do eixo, longe das suas linhas. O problema aparecia só nas moedas com linhas horizontais desenhadas.
- `createDrawings(chart, { container, getSeries, getPoints, getInterval, isBusy, isLog, onToolChange, onVisibleChange, onHistoryChange, getDefaultStyle, onSelectionChange, onOpenSettings })` devolve `{ primitive, setTool, setVisible, isVisible, undo, redo, editStyle, move(param), setAsset(asset) }`. `onHistoryChange({ canUndo, canRedo })` avisa a barra a cada mudança e ao trocar de moeda.

**Barra** (`chart/drawingToolbar.js`): flutua sobre o gráfico e pode ser arrastada pela alça. A posição fica em `price-chart-draw-toolbar`. `createDrawingToolbar(wrap, onSelect, onToggleVisible, { onUndo, onRedo, onSettings })` devolve `{ setActive, setVisible, setHistory, setConfigurable }`. Ordem dos botões: alça, olho, ↶, ↷, engrenagem, divisória (`.lwc-draw-sep`) e as ferramentas.

**Persistência:** `price-chart-drawings` = `{ MOEDA: [desenhos] }`. Cada desenho é validado ao carregar (`validDrawing`).

## Configurações e estilos dos desenhos

**Engrenagem** da barra (`.lwc-draw-settings`): habilitada só com um desenho selecionado (hoje todas as ferramentas são configuráveis). Ela, ou um duplo clique no desenho, abre o diálogo de `drawingSettings.js`.

- O desenho muda enquanto se edita. **Ok**, **Enter** ou clicar fora confirmam, num único passo do Ctrl+Z. **Cancelar**, **✕** ou **Esc** voltam ao que era. Só o que foi confirmado é salvo (`drawings.editStyle()` devolve `set`, `commit` e `cancel`).
- O diálogo abre do lado oposto ao desenho e pode ser arrastado pelo título. Com ele aberto, as teclas não chegam aos desenhos (Del não apaga, Ctrl+Z não desfaz). Se o desenho deixa de estar selecionado (troca de moeda), a edição é cancelada.
- As configurações ficam em `style`, dentro de cada desenho em `price-chart-drawings`. Desenho sem `style` usa o Padrão.

**Estilos** (menu "Estilo" no rodapé do diálogo, `drawingStyleLibrary.js`): conjuntos de configurações salvos por ferramenta.

- **Padrão** é fixo. Nos salvos: ⟳ regrava com as configurações atuais, ✎ renomeia e ✕ exclui. Essas ações valem na hora, mesmo se a edição for cancelada.
- **★** marca o estilo dos próximos desenhos (sem escolha, o Padrão).
- Aplicar **copia** as configurações: mudar ou excluir um estilo não altera os desenhos já feitos.
- São **globais**: valem para todas as moedas e todos os [layouts](templates.md). Por isso `priceChartDrawingStyles` está em `EXCLUDED_KEYS`. Entram no Exportar/Importar do menu Layouts.

**Regra:** toda ferramenta de desenho nova já nasce configurável, com as configurações cabíveis (ver [convenções → Nova ferramenta de desenho](../../arquitetura/convencoes.md#nova-ferramenta-de-desenho)).

**Tornar outra ferramenta configurável:**

1. Registre-a em `DRAWING_STYLES` (`chart/drawingStyles.js`) com `defaults`, `normalize` e `fields`. O diálogo, os estilos e o exportador passam a atendê-la sozinhos.
2. Use `styleOf(d)` ao desenhá-la em `drawings.js`.
3. Texto livre no diálogo: campo `{ kind: "text", k, label, title, max }` (o desenho muda a cada tecla; a normalização não deve aparar espaços, senão não dá para digitá-los). Número: `{ kind: "num", k, label, title, min, max, step }` (a normalização limita o valor, e o campo mostra o valor já limitado).

## Régua (`chart/measureTool.js`)

- **Shift + clique** marca o início, o mouse estica a área, um clique fixa a medida e o próximo clique apaga. **Esc** cancela. É temporária: para uma medida que fica, use a ferramenta "Medição de preço" da barra.
- `measureLines(pts, i1, i2, p1, p2, interval)` (texto, testada em `test/public/measureTool.test.js`) e `paintMeasure(scope, x1, y1, x2, y2, label)` (canvas) são exportadas e usadas também por `drawings.js`.
- Mostra a variação de preço (valor e %), o número de velas, o tempo (`formatSpan`) e o volume em USDT entre os pontos. Azul para alta, vermelho para queda.
- Os pontos ficam ancorados no tempo da vela (+ velas extras além das pontas).
- A régua em andamento tem **prioridade** sobre os desenhos nos cliques (`isBusy`). A exceção é a linha de tendência ou o raio com o 1º ponto marcado: aí o Shift + clique fixa a linha travada e não começa uma régua (`isBlocked`). Trocar o tamanho da vela limpa a medida.

## Integração (`createChart.js`)

- Os dois primitives são reanexados quando a série é recriada (troca Linha/Velas).
- No crosshair, `measure.move(param) || drawings.move(param)` esconde o tooltip enquanto se desenha ou mede.
- `clear()` limpa a régua e chama `drawings.setAsset(null)`.

## Casos de borda

- **Arrastar um desenho não pode chamar `preventDefault()` no `pointerdown`.** O Lightweight Charts só ouve eventos de mouse, e o `preventDefault` no `pointerdown` suprime os `mousemove` até soltar o botão: a cruz pontilhada do gráfico ficaria parada enquanto se arrasta ou redimensiona. Quem impede o gráfico de arrastar junto é o handler de `mousedown` (captura, com `preventDefault` e `stopPropagation`).
- A tecla Esc também é tratada por vários outros listeners globais (modais, popovers, seletor). O handler da régua não ignora inputs.

## Como verificar

1. Desenhe um canal, troque a vela de D para 4h (o canal fica no lugar), troque de moeda e volte (o desenho foi salvo) e apague com Del.
2. Faça Shift+clique, mova o mouse e clique para medir; o próximo clique apaga a medida.
3. Escolha "Linha de tendência", clique no primeiro ponto e aperte o botão direito (de novo com Esc e com Del): a linha some, não abre o menu do navegador e a ferramenta volta ao cursor.
4. Escolha "Medição de preço" na barra, marque dois pontos: a medida fica. Troque de moeda e volte (continua lá), arraste pelas bolinhas e apague com Del.
5. Em **Log**, desenhe um canal paralelo: as duas linhas ficam paralelas; arraste-o pelo corpo e por uma bolinha da paralela (continua paralelo).
6. Clique no olho da barra: todos os desenhos somem (e as etiquetas das horizontais no eixo); recarregue (continuam ocultos); escolha uma ferramenta: voltam a aparecer.
7. Desenhe uma linha horizontal e um retângulo, arraste o retângulo e apague a linha com Del. Aperte Ctrl+Z três vezes: a linha volta (com a etiqueta no eixo), o retângulo volta ao lugar e depois some. Ctrl+Y (e o botão ↷) refaz tudo. Os botões ↶ ↷ ficam esmaecidos quando não há passo. Troque de moeda: o histórico é o dela; volte e o da anterior continua lá. Clicar num desenho sem arrastar não cria passo. Com um desenho pela metade, Ctrl+Z só cancela o desenho. Dentro de um campo de texto e em outra aba, Ctrl+Z não mexe nos desenhos.
8. Desenhe um retângulo e passe o mouse: aparecem 8 bolinhas (cantos e meio das arestas); nas do meio o cursor vira seta vertical (cima/baixo) ou horizontal (lados). Arraste a do meio de cima: só a altura muda; arraste a do meio da direita: só a largura muda. Ctrl+Z desfaz.
9. Selecione um retângulo, aperte Ctrl+C, leve o mouse para outro ponto e aperte Ctrl+V: a cópia aparece centrada no mouse. Ctrl+V de novo sem mexer o mouse: a nova cópia fica ao lado. Troque para uma moeda de preço bem diferente e cole: o retângulo tem a mesma altura em %. Ctrl+Z desfaz cada colagem. Repita com um canal em **Log** (continua paralelo) e com uma linha horizontal (a etiqueta aparece no eixo).
10. Escolha "Retração de Fibonacci", clique num fundo e depois num topo: o nível 0 fica no topo e o 1 no fundo, com o preço de cada nível. Arraste uma bolinha (os níveis se ajustam) e uma linha (move tudo); arrastar entre as linhas move o gráfico. Alterne para **Log**: os preços dos níveis não mudam. Recarregue (continua lá) e apague com Del.
11. Sem seleção, a engrenagem da barra fica esmaecida; selecione um Fibonacci e clique nela. Ligue o 1,618, mude a espessura e aperte Esc (volta ao que era). Repita e confirme com Ok; Ctrl+Z desfaz tudo num passo. Salve como novo estilo, marque ★ e faça outro Fibonacci: já nasce com ele. Aplique um layout: o estilo continua no menu. Em **Layouts**, exporte e importe: o arquivo leva os estilos.
12. Selecione um retângulo antigo (sem configurações): continua igual. Abra a engrenagem (ou dê duplo clique nele), mude a cor e o traço da borda, desligue o fundo, ligue a linha do meio e "Estender para a direita": o desenho muda na hora e vai até a borda direita, sem a aresta desse lado. Esc volta ao que era; Ok confirma e Ctrl+Z desfaz num passo. Salve como estilo, marque ★ e desenhe outro retângulo: já nasce com ele. Copie e cole: a cópia leva o estilo. Escreva "Zona de compra" no Texto: aparece no centro enquanto digita; troque o alinhamento horizontal e o vertical (os 9 cantos e meios) e mude cor e tamanho. Ligue "Estender para a direita": o texto centralizado fica no meio da parte visível.
13. Selecione uma linha de tendência antiga: continua igual. Na engrenagem, mude cor, espessura e traço e ligue as duas extensões: a reta atravessa o gráfico inteiro, na mesma inclinação. Arraste uma bolinha (a reta acompanha) e confirme com Ok; Ctrl+Z desfaz num passo. Salve como estilo com ★ e desenhe outra linha: já nasce com ele.
14. Selecione um raio antigo: continua igual. Na engrenagem, mude cor, espessura e traço e confirme com Ok: o raio muda e continua saindo do 1º ponto até a borda. Ctrl+Z desfaz num passo. Salve como estilo com ★ e desenhe outro raio: já nasce com ele; uma linha de tendência nova não é afetada.
15. Selecione um canal paralelo antigo: continua igual. Na engrenagem, mude cor, espessura e traço, troque a cor e a opacidade do fundo, desligue a linha do meio e ligue as duas extensões: as linhas e o fundo atravessam o gráfico, paralelos. Arraste a bolinha da paralela (a largura muda) e confirme com Ok; Ctrl+Z desfaz num passo. Salve como estilo com ★ e desenhe outro canal: já nasce com ele desde o primeiro clique. Repita em **Log**.
16. Selecione uma linha horizontal antiga: continua igual, com a etiqueta no eixo. Na engrenagem, mude a cor (a etiqueta no eixo acompanha), a espessura e o traço; desligue a etiqueta de preço (some do eixo) e ligue de novo. Escreva "Suporte forte" no Texto: aparece enquanto digita, acima da linha, à direita. Troque o alinhamento para Esquerda e Centro e a posição para Abaixo; mude a cor e o tamanho. Clique fora para confirmar, clique no texto (a linha é selecionada) e arraste. Ctrl+Z desfaz num passo; Esc durante a edição volta ao que era. Copie e cole: a cópia leva o texto. Recarregue: continua lá.
17. Selecione uma medição de preço antiga: continua igual. Na engrenagem, troque as cores de alta e de queda (arraste a bolinha do fim para cima e para baixo do início: a cor muda), a opacidade do fundo, desligue as setas, desligue o volume (a etiqueta perde a linha) e mude o tamanho do texto. Desligue as três linhas: a etiqueta some. Ok confirma; Ctrl+Z desfaz num passo. Faça uma régua com Shift + clique: continua com o visual de sempre.
18. Escolha "Posição comprada (long)" e clique num preço: aparecem a zona verde (alvo) acima e a vermelha (stop) abaixo, com as etiquetas. Arraste a bolinha do alvo para baixo da entrada (para nela), a do stop, a da entrada e a da direita (só a largura). Coloque a posição sobre velas antigas que tocaram a entrada e depois o alvo: a etiqueta do meio mostra "Alvo atingido"; leve o fim para antes do alvo: "P&L aberto". Na engrenagem, mude o tamanho da conta e o risco (a quantidade e os valores mudam), troque para "Valor", mude as cores, desligue a etiqueta do stop e escolha "Com o mouse em cima": as etiquetas somem ao tirar o mouse. Ok confirma; Ctrl+Z desfaz num passo. Salve como estilo com ★ e crie outra: já nasce com ele. Repita com "Posição vendida (short)" (alvo embaixo). Copie e cole, troque de moeda e volte (continua lá), e apague com Del.
19. Escolha "Linha de tendência", clique no 1º ponto e segure Shift: ao mover o mouse a prévia fica horizontal, vertical ou a 45°, conforme a direção mais próxima. Solte o Shift sem mexer o mouse: a prévia volta a seguir o mouse; aperte de novo: trava na hora. Clique com Shift: a linha é criada travada e nenhuma régua começa. Na horizontal, a etiqueta do preço dos dois pontos é a mesma. Repita com o "Raio": a direção trava igual e ele continua até a borda. Sem ferramenta, Shift + clique continua abrindo a régua.

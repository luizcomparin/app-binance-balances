---
titulo: Layouts do gráfico
resumo: Perfis salvos com todas as configurações do gráfico de preço (tempo gráfico, camadas, indicadores, painéis, engrenagens e desenhos), para trocar de "modelo de gráfico" com um clique; ficam no localStorage, com exportar/importar JSON.
arquivos: [public/components/price-chart/chartTemplates.js, public/components/price-chart/uniqueName.js, public/components/price-chart/popPlacement.js, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/PriceChartPanel.js, public/components/topbar/Topbar.js]
rotas: []
eventos: []
storage: [priceChartTemplates]
---

# Layouts do gráfico

> **Nomes:** na tela, **Layout** é o conjunto do gráfico inteiro (este doc) e **Estilo** é o conjunto de configurações de um desenho ([desenhos-e-regua](desenhos-e-regua.md#configurações-e-estilos-dos-desenhos)). No código e no `localStorage`, o layout ainda se chama "template" (nome antigo), para não perder o que já está salvo.

## O que faz

O botão **Layouts** fica na barra do gráfico, ao lado de "Ajustar zoom". Ele mostra o nome do layout ativo.

Colado a ele fica o **atalho de salvar** (só o ícone de disquete): um clique grava as mudanças no layout ativo. É o único jeito de sobrescrever um layout, e o salvamento é sempre explícito: mexer no gráfico **não** altera o layout sozinho. Com mudanças não salvas, ele mostra um **ponto amarelo** no canto; sem mudanças, fica desabilitado (só rolar o gráfico também o habilita, sem o ponto: ver Casos de borda). Não aparece com o Padrão (ou nenhum layout) ativo; nesse caso, as mudanças no Padrão só aparecem na etiqueta "modificado" do menu. Antes de gravar, `quickSave()` relê os layouts do `localStorage`, para não apagar os salvos em outra aba; se o layout ativo mudou na outra aba, só atualiza o botão.

O menu fica sempre dentro da janela (`keepPopInWindow`, em `popPlacement.js`): desliza para o lado se não couber na largura e, em telas baixas, a lista de layouts encolhe e rola, com os botões abaixo dela à vista.

O menu tem:

- **Padrão (fábrica):** fixo, não pode ser excluído. Aplicá-lo apaga todas as configurações do gráfico (inclusive desenhos) e grava as de `DEFAULT_TEMPLATE_PREFS`:
  - velas, escala linear, vela D, período de 1 ano;
  - camadas: preço médio dinâmico, ordens abertas, ordens realizadas, Volume, RSI, Liquidações (painel) e Fear & Greed Index;
  - indicadores: EMA 20 (`#ff1f1f`, 70%), EMA 50 (`#ff7b00`, 100%) e EMA 200 (`#ffdd00`, 100%);
  - lista de moedas: BTC, XRP, ETH, SOL, LTC, BNB e USDT/BRL, além das da carteira. Quem já usava o Padrão antes de a lista entrar nele a recebe uma única vez, sem marcar "modificado" (`addDefaultWatchlist`).

  O resto fica no padrão de cada módulo. Um navegador **sem nenhuma configuração do gráfico nem layouts salvos** já abre com o Padrão ativo: `seedDefaultTemplate` grava as chaves quando `chartTemplates.js` carrega. Por isso ele precisa ser o **primeiro import** de `PriceChartPanel.js` (os outros módulos leem as próprias chaves ao serem importados). Quem já tem algo salvo não é afetado.
- **Layouts salvos:** clicar aplica o layout (a página recarrega). O ativo tem ✓ e, se mudou, a etiqueta "modificado". Com moeda fixa, a linha mostra "📌 <moeda>" (só informa), e as contas em que está fixado aparecem como etiquetas. O único botão da linha é a **engrenagem** ("Configurações"), que abre um dropdown com:
  - 📌 **Abrir sempre em <moeda>:** desligado por padrão. Clicar fixa a moeda aberta agora, e o layout passa a trocar para ela ao ser aplicado. Fixado, o item vira "Não abrir sempre em <moeda>" e solta.
  - ☐ **Fixar na conta Acumulação / Trade:** trocar para essa conta no seletor do topo abre o gráfico neste layout (ver [Layout fixado na conta](#layout-fixado-na-conta)). Dá para marcar as duas; o dropdown segue aberto ao marcar.
  - ✎ **Renomear.**
  - ✕ **Excluir:** pede confirmação. Não muda o gráfico atual.

  O dropdown fecha ao escolher um item (menos os de conta), clicar fora, rolar a lista ou apertar Esc (o Esc seguinte fecha o menu). Ele fica fora de `#price-chart-templates` no DOM, para a rolagem do menu não o cortar; `placeSettings` o posiciona junto da engrenagem (acima dela, se não couber embaixo).
- **+ Salvar como novo layout:** pede o nome. A opção "Abrir sempre em <moeda>" vem desmarcada. O novo layout vira o ativo.
- **Exportar / Importar:** baixa todos os layouts **e os estilos de desenho** (com o ★) num `.json` (backup, troca de computador) ou soma os de um arquivo exportado. Funciona mesmo sem layouts salvos, se houver estilos. Os desenhos em si só vão dentro dos layouts salvos. Estilos idênticos aos que já existem não são duplicados, e o ★ do arquivo só vale se não houver um escolhido aqui. Nomes repetidos ganham " (2)".

Ao aplicar outro layout com o ativo modificado, aparece uma confirmação antes de descartar as mudanças.

## Página (front)

- `chartTemplates.js`:
  - funções puras (testadas): `isTemplateKey`, `snapshotPrefs`, `applyPrefs`, `seedDefaultTemplate`, `addDefaultWatchlist`, `samePrefs`, `normalizeStore`, `parseImport`, `exportPayload`, `templateForAccount`, `toggleAccount` (e `uniqueName`, em `uniqueName.js`);
  - menu: `initChartTemplates()`, chamado no fim de `initPriceChartPanel`;
  - `chartTimeframeSettled()`, chamado pelo `loadChart` (ver abaixo).
- DOM (`PriceChartPanel.html`): `#price-chart-templates-wrap`, `-btn`, `-label`, `-dot`, `-quick-save`, `#price-chart-templates` (menu), `-settings` (dropdown da engrenagem), `-list`, `-new`, `-form`, `-name`, `-asset`, `-export`, `-import`, `-file`.

## O que entra num layout

Entra **toda chave do `localStorage` que começa com `priceChart` ou `price-chart-`**, exceto as de `EXCLUDED_KEYS`:

| Fica fora | Por quê |
|---|---|
| `priceChartAsset` | A moeda só entra pelo 📌 (campo `asset` do layout) |
| `priceChartPosition` | Muda a cada arrasto; entra pelo campo `position` do layout (ver Casos de borda) |
| `priceChartOrdersTab` | Aba abaixo do gráfico, não é aparência do gráfico |
| `priceChartWatchlistOrder/Open/Colors/Tab` | Ordem, cores, lista aberta e aba (Binance Spot \| Yahoo) são da pessoa, não do modelo. As moedas adicionadas e excluídas e os ativos da aba Yahoo (`priceChartWatchlistAssets`, campo `yahoo`) **entram** no layout |
| `price-chart-draw-toolbar` | Posição da barra de desenho na tela |
| `priceChartDrawingStyles` | Estilos de desenho: globais, os mesmos em todos os layouts |
| `priceChartYahooMeta` | Moeda e nome dos ativos do Yahoo: cache da resposta das velas, não configuração |
| `priceChartTemplates` | Os próprios layouts |

Isso inclui **os desenhos de todas as moedas** (`price-chart-drawings`): trocar de layout troca o "caderno de análises" inteiro. Também inclui tempo gráfico, tipo e escala, camadas e suas opções, indicadores, painéis, engrenagens (RSI, MACD, CVD, liquidações, mapa, projetor) e altura dos painéis.

**Capturar pelo prefixo** faz uma camada nova, com chave `priceChartX`, entrar nos layouts sem registro. Se uma chave nova **não** for configuração do gráfico, ela precisa ir para `EXCLUDED_KEYS`.

## Fluxo

1. **Salvar:** `snapshotPrefs(localStorage)` → `{ chave: valor }`, guardado em `prefs`. Esse snapshot também vira a `baseline`, o estado de referência do aviso de "modificado".
2. **Aplicar:** `applyPrefs` apaga as chaves do gráfico e grava as do layout. As chaves que o layout não tem voltam ao padrão, o que deixa layouts antigos coerentes quando surgem camadas novas. Com 📌, também grava `priceChartAsset` e a aba da lista de moedas desse ativo (`priceChartWatchlistTab`: Yahoo para um id `Y:`, senão Binance Spot). O 📌 mostra o ativo sem o prefixo ("📌 MSTR", `assetLabel`). Depois marca `baselinePending` e chama `location.reload()`. Cada módulo do gráfico lê as próprias chaves ao carregar, então nenhum módulo precisou mudar.
3. **Depois da recarga:** o primeiro `loadChart` chama `chartTimeframeSettled()` e então a `baseline` é tirada, quando os módulos já gravaram os próprios padrões.
4. **Aviso de modificado:** não existe um evento comum de "configuração mudou". Por isso o módulo compara `snapshotPrefs` com a `baseline` 300 ms depois de qualquer `change`, `input`, `click`, `pointerup` ou `keyup` na página. São ~50 chaves, então a comparação é barata.

## Layout fixado na conta

Campo `accounts` do layout (`"main"`, `"trade"`). Cada conta tem no máximo um layout: fixar outro solta o anterior (`toggleAccount`).

- Só vale **ao trocar de conta** no seletor do topo ([contas](../contas.md)): `Topbar.js` chama `applyAccountTemplate(conta)` antes de `setViewAccount`. Recarregar a página ou fixar o layout na conta já aberta não aplica nada.
- **Moeda:** continua a mesma, a não ser que o layout também tenha o 📌 de moeda.
- **Conta sem layout fixado:** o gráfico continua como está.
- **Layout fixado já ativo:** nada é reaplicado, e as mudanças não salvas continuam.
- **Mudanças não salvas** (ou nenhum layout ativo): pede confirmação antes de descartá-las. Cancelar mantém a conta atual.
- **Importar:** a conta do arquivo só vale se nenhum layout daqui já estiver fixado nela.

## Cache e estado persistido

`priceChartTemplates`: `{ active, baseline, baselinePending, list: [{ id, name, asset, accounts, position, prefs, savedAt }] }`. `active` é o `id` do layout, `"default"` (Padrão) ou `null` (nenhum). Formato do arquivo exportado: `{ app, kind: "price-chart-templates", version: 1, templates: [...], drawingStyles: {...} }` (arquivos antigos, sem `drawingStyles`, continuam valendo).

## Casos de borda e armadilhas

- **O localStorage é por origem (`localhost:<PORT>`).** Se o `PORT` mudar ou os dados do navegador forem limpos, os layouts somem, como as demais preferências. Use **Exportar** como backup.
- **Período mudado pela rolagem:** rolar o gráfico muda o período selecionado sem gravar, então não acende o ponto amarelo nem pede confirmação ao trocar de layout. O disquete fica habilitado mesmo assim, e salvar (disquete ou novo layout) grava esse período (`hasUnsavedRange`/`beforeSave`, passados a `initChartTemplates`).
- **Posição do gráfico:** funciona do mesmo jeito. Mover o gráfico (eixos X e Y) habilita o disquete sem marcar "modificado"; salvar copia `priceChartPosition` para `position`, que também vai no arquivo exportado, e aplicar a grava de volta. Regras em [velas-e-timeframe](velas-e-timeframe.md#posição-do-gráfico-chartpositionjs). Layouts antigos, sem `position`, abrem na janela do período.
- Layouts de versões futuras com chaves desconhecidas são aplicados como estão, e os módulos ignoram valores inválidos.
- Armazenamento cheio (muitos desenhos) faz o salvamento falhar com um alerta, e nada é perdido.

## Checklist ao alterar

- Chave nova de configuração do gráfico: use o prefixo `priceChart` e ela entra sozinha. Chave do gráfico que não é configuração: adicione em `EXCLUDED_KEYS` e atualize a tabela acima.
- Mudança nas funções puras: rode `npm test` (`test/public/chartTemplates.test.js`).

## Como verificar

1. `npm run dev` e abra `/site/grafico-de-preco`.
2. Mude a vela para S, ligue o RSI e faça um desenho. Em **Layouts**, use "+ Salvar como novo layout", com nome "Semanal" e "Abrir sempre em BTC" marcado. O botão passa a mostrar "Semanal", sem ponto.
3. Mude a vela para 4h: aparece o ponto amarelo no disquete ao lado do botão, e no menu a etiqueta "modificado". Clique no disquete: o ponto some e o ícone fica apagado. Mude a vela de novo para o próximo passo.
4. Aplique "Padrão (fábrica)": aparece a confirmação, a página recarrega em velas, D, 1 ano, com Volume, RSI, Liquidações, Fear & Greed, as EMAs 20/50/200 e sem desenhos.
5. Abra outra moeda e aplique "Semanal": a página recarrega no BTC, com 4h (salvo no passo 3), RSI e o desenho.
6. Com um layout salvo ativo e sem mudanças, dê zoom até o período mudar: o disquete habilita, sem ponto. Salve e recarregue: o período volta.
7. Na engrenagem do layout, fixe e solte a moeda, renomeie e clique em Excluir: cancelar a confirmação mantém o layout.
8. Fixe um layout na Acumulação e outro na Trade e alterne as contas no topo: cada uma abre no seu, na mesma moeda (ou na do 📌). Com mudanças não salvas, aparece a confirmação; cancelar mantém a conta.
9. Exporte, exclua o layout e importe o arquivo: ele volta.

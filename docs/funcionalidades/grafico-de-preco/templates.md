---
titulo: Templates do gráfico
resumo: Perfis salvos com todas as configurações do gráfico de preço (tempo gráfico, camadas, indicadores, painéis, engrenagens e desenhos), para trocar de "modelo de gráfico" com um clique; ficam no localStorage, com exportar/importar JSON.
arquivos: [public/components/price-chart/chartTemplates.js, public/components/price-chart/PriceChartPanel.html, public/components/price-chart/PriceChartPanel.css, public/components/price-chart/PriceChartPanel.js]
rotas: []
eventos: []
storage: [priceChartTemplates]
---

# Templates do gráfico

## O que faz

O botão **Templates** fica na barra do gráfico, ao lado de "Ajustar zoom". Ele mostra o nome do template ativo.

Colado a ele fica o **atalho de salvar** (só o ícone de disquete): um clique grava as mudanças no template ativo. É o único jeito de sobrescrever um template, e o salvamento é sempre explícito: mexer no gráfico **não** altera o template sozinho. Com mudanças não salvas, ele mostra um **ponto amarelo** no canto; sem mudanças, fica desabilitado. Não aparece com o Padrão (ou nenhum template) ativo; nesse caso, as mudanças no Padrão só aparecem na etiqueta "modificado" do menu. Antes de gravar, `quickSave()` relê os templates do `localStorage`, para não apagar os salvos em outra aba; se o template ativo mudou na outra aba, só atualiza o botão.

O menu tem:

- **Padrão (fábrica):** fixo, não pode ser excluído. Aplicá-lo apaga todas as configurações do gráfico (inclusive desenhos) e grava as de `DEFAULT_TEMPLATE_PREFS`:
  - velas, escala linear, vela D, período de 1 ano;
  - camadas: preço médio dinâmico, ordens abertas, ordens realizadas, Volume, RSI, Liquidações (painel) e Fear & Greed Index;
  - indicadores: EMA 20 (`#ff1f1f`, 70%), EMA 50 (`#ff7b00`, 100%) e EMA 200 (`#ffdd00`, 100%).

  O resto fica no padrão de cada módulo. Um navegador **sem nenhuma configuração do gráfico nem templates salvos** já abre com o Padrão ativo: `seedDefaultTemplate` grava as chaves quando `chartTemplates.js` carrega. Por isso ele precisa ser o **primeiro import** de `PriceChartPanel.js` (os outros módulos leem as próprias chaves ao serem importados). Quem já tem algo salvo não é afetado.
- **Templates salvos:** clicar aplica o template (a página recarrega). O ativo tem ✓ e, se mudou, a etiqueta "modificado". Por linha:
  - 📌 **moeda fixa:** desligado por padrão. Clicar fixa a moeda aberta agora, e o template passa a trocar para ela ao ser aplicado. Clicar de novo solta.
  - ✎ renomear e ✕ excluir. Excluir não muda o gráfico atual.
- **+ Salvar como novo template:** pede o nome. A opção "Abrir sempre em <moeda>" vem desmarcada. O novo template vira o ativo.
- **Exportar / Importar:** baixa todos os templates num `.json` (backup, troca de computador) ou soma os de um arquivo exportado. Nomes repetidos ganham " (2)".

Ao aplicar outro template com o ativo modificado, aparece uma confirmação antes de descartar as mudanças.

## Página (front)

- `chartTemplates.js`:
  - funções puras (testadas): `isTemplateKey`, `snapshotPrefs`, `applyPrefs`, `seedDefaultTemplate`, `samePrefs`, `normalizeStore`, `uniqueName`, `parseImport`, `exportPayload`;
  - menu: `initChartTemplates()`, chamado no fim de `initPriceChartPanel`;
  - `chartTimeframeSettled()`, chamado pelo `loadChart` (ver abaixo).
- DOM (`PriceChartPanel.html`): `#price-chart-templates-wrap`, `-btn`, `-label`, `-dot`, `-quick-save`, `#price-chart-templates` (menu), `-list`, `-new`, `-form`, `-name`, `-asset`, `-export`, `-import`, `-file`.

## O que entra num template

Entra **toda chave do `localStorage` que começa com `priceChart` ou `price-chart-`**, exceto as de `EXCLUDED_KEYS`:

| Fica fora | Por quê |
|---|---|
| `priceChartAsset` | A moeda só entra pelo 📌 (campo `asset` do template) |
| `priceChartOrdersTab` | Aba abaixo do gráfico, não é aparência do gráfico |
| `priceChartWatchlistOrder/Open/Colors` | A watchlist é da pessoa, não do modelo |
| `price-chart-draw-toolbar` | Posição da barra de desenho na tela |
| `priceChartTemplates` | Os próprios templates |

Isso inclui **os desenhos de todas as moedas** (`price-chart-drawings`): trocar de template troca o "caderno de análises" inteiro. Também inclui tempo gráfico, tipo e escala, camadas e suas opções, indicadores, painéis, engrenagens (RSI, MACD, CVD, liquidações, mapa, projetor) e altura dos painéis.

**Capturar pelo prefixo** faz uma camada nova, com chave `priceChartX`, entrar nos templates sem registro. Se uma chave nova **não** for configuração do gráfico, ela precisa ir para `EXCLUDED_KEYS`.

## Fluxo

1. **Salvar:** `snapshotPrefs(localStorage)` → `{ chave: valor }`, guardado em `prefs`. Esse snapshot também vira a `baseline`, o estado de referência do aviso de "modificado".
2. **Aplicar:** `applyPrefs` apaga as chaves do gráfico e grava as do template. As chaves que o template não tem voltam ao padrão, o que deixa templates antigos coerentes quando surgem camadas novas. Com 📌, também grava `priceChartAsset`. Depois marca `baselinePending` e chama `location.reload()`. Cada módulo do gráfico lê as próprias chaves ao carregar, então nenhum módulo precisou mudar.
3. **Depois da recarga:** o primeiro `loadChart` chama `chartTimeframeSettled()` logo após `fitInterval`, e então a `baseline` é tirada. Não dá para tirá-la no init, porque o carregamento ainda pode gravar chaves: com o período "1 ano", por exemplo, a vela 1h sobe para 4h e é salva.
4. **Aviso de modificado:** não existe um evento comum de "configuração mudou". Por isso o módulo compara `snapshotPrefs` com a `baseline` 300 ms depois de qualquer `change`, `input`, `click`, `pointerup` ou `keyup` na página. São ~50 chaves, então a comparação é barata.

## Cache e estado persistido

`priceChartTemplates`: `{ active, baseline, baselinePending, list: [{ id, name, asset, prefs, savedAt }] }`. `active` é o `id` do template, `"default"` (Padrão) ou `null` (nenhum). Formato do arquivo exportado: `{ app, kind: "price-chart-templates", version: 1, templates: [...] }`.

## Casos de borda e armadilhas

- **O localStorage é por origem (`localhost:<PORT>`).** Se o `PORT` mudar ou os dados do navegador forem limpos, os templates somem, como as demais preferências. Use **Exportar** como backup.
- **Vela fina com período longo:** um template salvo com vela 1h e período "1 ano" volta como 4h, porque o `loadChart` ajusta a vela ao período em qualquer carga da página, não só nos templates. Para guardar 1h, salve com um período que caiba (por exemplo, 30d). Ver débito B16 em [debitos-tecnicos.md](../../debitos-tecnicos.md).
- Templates de versões futuras com chaves desconhecidas são aplicados como estão, e os módulos ignoram valores inválidos.
- Armazenamento cheio (muitos desenhos) faz o salvamento falhar com um alerta, e nada é perdido.

## Checklist ao alterar

- Chave nova de configuração do gráfico: use o prefixo `priceChart` e ela entra sozinha. Chave do gráfico que não é configuração: adicione em `EXCLUDED_KEYS` e atualize a tabela acima.
- Mudança nas funções puras: rode `npm test` (`test/public/chartTemplates.test.js`).

## Como verificar

1. `npm run dev` e abra `/site/grafico-de-preco`.
2. Mude a vela para S, ligue o RSI e faça um desenho. Em **Templates**, use "+ Salvar como novo template", com nome "Semanal" e "Abrir sempre em BTC" marcado. O botão passa a mostrar "Semanal", sem ponto.
3. Mude a vela para 4h: aparece o ponto amarelo no disquete ao lado do botão, e no menu a etiqueta "modificado". Clique no disquete: o ponto some e o ícone fica apagado. Mude a vela de novo para o próximo passo.
4. Aplique "Padrão (fábrica)": aparece a confirmação, a página recarrega em velas, D, 1 ano, com Volume, RSI, Liquidações, Fear & Greed, as EMAs 20/50/200 e sem desenhos.
5. Abra outra moeda e aplique "Semanal": a página recarrega no BTC, com 4h (salvo no passo 3), RSI e o desenho.
6. Exporte, exclua o template e importe o arquivo: ele volta.

---
titulo: Watchlist e seletor de moeda
resumo: Lista lateral com as moedas da carteira e as adicionadas pela pessoa (barra de pesquisa que filtra a lista, botão + com busca na Binance, × para excluir, preço, 24h, cor de indicação, arrastar para reordenar) e seletor com busca no título do gráfico; mesma ordem e cores nos dois.
arquivos: [public/components/price-chart/watchlist.js, public/components/price-chart/watchlistStore.js, public/components/price-chart/watchlistSearch.js, server/services/marketAssets.js, server/lib/marketAssets.js, public/components/price-chart/assetPicker.js, public/components/price-chart/chartQuote.js, public/components/price-chart/PriceChartPanel.js]
rotas: [GET /balances, GET /market-assets, GET /live]
eventos: [BALANCES_UPDATED, PRICES_UPDATED, WATCH_QUOTES_UPDATED]
storage: [priceChartWatchlistAssets, priceChartWatchlistOrder, priceChartWatchlistOpen, priceChartWatchlistColors, priceChartAsset]
---

# Watchlist e seletor de moeda

## Watchlist (`watchlist.js`)

- O botão ☰ (`#price-chart-watchlist-btn`) mostra ou esconde a lista `#price-chart-watchlist`. O estado fica lembrado.
- Cada linha mostra a moeda, `USDT`, o preço e a variação de 24h. A moeda aberta fica destacada.
- Clicar abre a moeda. **Arrastar** reorganiza a lista (salva).
- A **bolinha** abre o seletor de cor nativo (cor de indicação). O **botão direito** na bolinha tira a cor.
- A **barra de pesquisa** no topo (`#price-chart-watchlist-filter`) filtra as moedas da lista a cada tecla, mantendo a ordem (`filterWatchlist`): sigla que contém o termo, par ("SOL/USDT") ou "BRL" para o USDT/BRL. Esc limpa (de novo, sai do campo). O termo não é salvo, e a barra some enquanto a busca do + está aberta. Sem resultado, mostra "Nenhuma moeda da lista com ...". Tempo real, cores e arraste seguem funcionando na lista filtrada.
- O **+** do cabeçalho abre a busca para adicionar moedas e o **×** da linha (ao passar o mouse) exclui, com confirmação. Ver [Adicionar e excluir moedas](#adicionar-e-excluir-moedas).
- `watchlistAssets()`: as moedas de `state.currentAssets` **sem USDT e sem BRL**, mais a entrada **USDT / BRL** e as adicionadas, menos as excluídas (`buildWatchlist`). Primeiro na ordem salva; depois as da carteira por valor e as adicionadas. `watchlistColors()`.
- **USDT / BRL** (`usdtBrlEntry`): entra no lugar do antigo BRL/USDT. Tem `asset: "USDT"`, preço `state.usdtBrlPrice` e 24h `state.usdtBrlChange24hPct` (de `usdt_brl_change_24h_pct` em `/balances`). A participação e o valor vêm do saldo de USDT (ou do de BRL, se não houver USDT). Sem cotação USDT/BRL ou sem nenhum dos dois saldos, só aparece se tiver sido adicionada (com a cotação do catálogo).
- `initWatchlist({ getCurrent, onSelect, getLivePrice })` devolve `{ refresh, reloadQuotes }`. O PriceChartPanel chama `refresh` em `BALANCES_UPDATED`, ao abrir uma moeda e quando as velas mais recentes chegam (`loadChart`). Com a lista fechada, o render é pulado.
- **Tempo real:** a lista é atualizada em `PRICES_UPDATED` (até 1 vez por segundo) com `patchKeyedList`: com as mesmas moedas, na mesma ordem e com a mesma moeda aberta, troca só preço e 24h, sem recriar as linhas (arraste e seletor de cor seguem funcionando). Refazer a lista inteira (moeda nova, reordenação, troca da moeda aberta) espera o fim de um arraste e o seletor de cor sem foco (escolher a cor tira o foco). Ver [tempo-real](../tempo-real.md).
- **Preço sincronizado com o gráfico:** os saldos e as velas são cargas separadas (fotos de momentos diferentes). Para a lista não mostrar um preço e o gráfico outro, a **moeda aberta** usa o fechamento da última vela do gráfico (`getLivePrice` → `view.points.at(-1).close`) em vez do preço de `/balances`. `withLivePrice(item, live)` troca o preço e recalcula a variação de 24h sobre a mesma abertura (`preço / (1 + 24h%)`). As outras moedas seguem com o preço dos saldos. Quando houver atualização em tempo real (WebSocket), esse ajuste pode ser trocado pelo preço do stream.

## Adicionar e excluir moedas

- **Só afeta a lista e o seletor do título.** As moedas adicionadas não entram em `state.currentAssets`: saldos, cards, gráficos de distribuição e simulações não mudam.
- **Chave `priceChartWatchlistAssets`:** `{ added, hidden }` (`watchlistStore.js`). Ela faz parte dos [layouts](templates.md): a mudança vale na hora, e o disquete a grava no layout ativo. O layout Padrão traz BTC, XRP, ETH, SOL, LTC, BNB e USDT/BRL em `added`. A ordem e as cores continuam iguais em todos os layouts.
- **Adicionar** (`watchlistSearch.js`, `#price-chart-watchlist-add`): a busca ocupa o lugar da lista. Mostra até 50 moedas, por volume de 24h; ✓ marca as que já estão na lista. `searchCatalog` aceita sigla ou par ("SOL", "SOL/USDT"). A Binance não informa o nome da moeda nessas consultas, então "Solana" não encontra nada. Limite: 50 adicionadas (`MAX_ADDED`).
- **Excluir:** a moeda vai para `hidden` e fica fora da lista mesmo que esteja (ou venha a entrar) na carteira, até ser adicionada de novo pelo +. As excluídas que não têm par no catálogo (ex.: `LDBTC`) aparecem no fim da busca.
- **Catálogo e preços:** `GET /market-assets` (`marketAssetRows`: pares `XUSDT` em negociação e `USDTBRL`) traz preço e 24h de todas. É buscado ao abrir a página, a cada `BALANCES_UPDATED` e ao abrir a busca (`loadCatalog`, no mínimo 5 s entre buscas). Com o Ao vivo ligado, `setLiveWatch` põe as adicionadas em `/live?watch=`, e os preços chegam em `WATCH_QUOTES_UPDATED`.
- **Arrastar** usa `mergeOrder`: as moedas da ordem salva que não estão na lista atual (são de outro layout) mantêm o lugar.
- **Moeda fora da carteira:** o gráfico abre normalmente, mas sem preço médio, P&L nem marcadores de ordens executadas (ver [decisoes](../../decisoes.md)).

## Seletor do título (`assetPicker.js`)

- O botão "XRP / USDT ▾" (`#price-chart-title-btn`) abre `#asset-picker`, com busca (`#asset-picker-search`) e lista (`#asset-picker-list`).
- Teclado: ↑ ↓ navegam, Enter escolhe, Esc fecha só a lista. Clique fora também fecha.
- Usa `watchlistAssets()` e `watchlistColors()`, portanto a mesma ordem e as mesmas cores. Mostra %, USDT e 24h; moeda sem saldo mostra "fora da carteira" no lugar de % e USDT. O USDT aparece como "USDT/BRL" e é encontrado também pela busca "BRL".

## Cotação do gráfico (`chartQuote.js`)

Funções puras com a regra de qual moeda de cotação o gráfico usa:

- `quoteOf(asset)`: `"BRL"` para o USDT, `"USDT"` para as demais; ativo do Yahoo (`Y:MSTR`), a moeda nativa do registro (`yahooCurrency`, padrão USD; ver [velas](velas-e-timeframe.md)). `pairLabel(asset, sep)`: "XRP/USDT", "USDT/BRL", "MSTR/USD" (sem o prefixo `Y:`).
- `chartAssetOf(asset)`: BRL → USDT. `openPriceChart("BRL")` (ex.: link do BRL na aba Saldos ou `priceChartAsset` antigo) abre o USDT/BRL.
- `orderPriceOnChart` e `executedTotalOnChart`: preço das ordens abertas e total das executadas na cotação do gráfico. Ordem na própria cotação do gráfico (ex.: `USDTBRL` no USDT/BRL) usa o valor dela, sem conversão. Outra cotação converte pelo valor em USDT (no USDT/BRL, × `state.usdtBrlPrice`).
- Usadas pelas linhas de ordens abertas e marcadores (`chartData.js`), tooltips, título, resumo, "Preço atual" e DCA. Preço médio, médios projetados e simulador dependem do P&L, que não existe para o USDT: ficam desabilitados no USDT/BRL. Painéis de futuros, mapa de liquidação e liquidações reais ficam indisponíveis (não há perpétuo do USDT).
- `initAssetPicker({ getCurrent, onSelect })` devolve `{ close, isOpen }`.

## Persistência

`priceChartWatchlistAssets` (adicionadas e excluídas, entra nos layouts), `priceChartWatchlistOrder`, `priceChartWatchlistOpen`, `priceChartWatchlistColors` e `priceChartAsset` (última moeda vista, gravada por `openPriceChart`).

## Casos de borda

- Antes de os saldos chegarem, aparecem só as moedas adicionadas; sem nenhuma, as duas listas mostram "Saldos ainda carregando...".
- Moeda adicionada sem cotação (catálogo ainda não carregou, ou o par saiu de negociação) mostra "--" e pode ser excluída.

## Como verificar

1. Digite "so" na barra de pesquisa da lista: só as moedas com "SO" na sigla ficam, na mesma ordem, e os preços seguem mudando ao vivo; Esc volta a lista inteira.
1. Abra a lista, arraste uma moeda, marque uma cor e recarregue: a ordem e a cor persistem.
1. A lista mostra "USDT BRL" (e não BRL/USDT), com preço em reais. Clicar abre "USDT / BRL" com as velas do par, as ordens abertas e os marcadores das ordens executadas do `USDTBRL` nos preços em BRL.
2. Com a moeda aberta, o preço dela na lista é igual ao último preço do eixo do gráfico; depois de **Atualizar**, os dois continuam iguais.
3. Abra o seletor do título: a mesma ordem e as mesmas cores aparecem lá.
4. No **+**, adicione uma moeda que não está na carteira: ela aparece na lista com preço ao vivo, e o layout fica "modificado". Saldos e Gráficos de Distribuição não mudam.
5. Clique no **×**: Cancelar mantém a moeda, OK a tira da lista. Salve como novo layout, aplique o Padrão e volte: cada um mostra a própria lista.

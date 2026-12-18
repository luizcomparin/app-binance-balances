# Decisões intencionais

São comportamentos que **parecem** errados ou incompletos, mas são escolhas do projeto. **Não "corrija"** nenhum deles sem pedido explícito. Ao tomar uma decisão nova de produto ou arquitetura, registre-a aqui com o motivo.

## Produto

| Decisão | Motivo | Onde |
|---|---|---|
| **Cards fixos USDT, BTC, XRP e ETH** no topo e cores fixas dessas moedas nos gráficos de distribuição (o resto vai para "Outros") | São as moedas que a pessoa acompanha. Cards dinâmicos (top N) foram considerados e descartados | `StatGrid.js` (`FIXED_CARD_ASSETS`), `StatGrid.html`, `ChartsPanel.js` (`HIGHLIGHT`) |
| **Somente leitura por padrão** na Binance. A negociação (plano em [backlog/negociacao-spot.md](backlog/negociacao-spot.md)) usa outra chave (da subconta de Trade na conta real, ou da testnet), fica desligada a cada vez que o server sobe e, na conta real, confere ao ligar e antes de cada ordem que a chave só lê e negocia Spot e que a conta não é a principal | Segurança: a chave da conta principal só tem "Habilitar leitura", e o app avisa se ela pode sacar ou negociar. Toda escrita passa por `server/trading/client.js`, com lista fechada de chamadas | `apiKeySettings.js`, `server/trading/*` |
| **Preço médio "dinâmico"** (custo médio ponderado: as vendas reduzem a quantidade sem mudar o médio; zerou, recomeça) como médio principal | É o mesmo usado no P&L. O "preço médio fixo" (todas as compras) existe só na comparação DCA | `positions.js`, `dca.js` |
| Quantidade sem trade conhecido (depósito, Convert, Earn) **herda o mesmo preço médio** | Melhor do que ignorá-la. A `coverage` < 95% mostra ⚠ | `positions.js`, `BalancesPanel.js` |
| P&L, Ordens Executadas, marcadores e DCA cobrem **só as moedas em carteira hoje** | Limita o número de pares consultados em `myTrades` (peso da API) | `tradeHistory.js` |
| Conversão de trades em BRL/BTC/ETH/BNB pelo **fechamento diário** da data | Precisão suficiente com custo baixo (1 vela por dia) | `tradeHistory.js` (`rateToUSDTAt`) |
| **Mapa de liquidação é estimativa** e diz isso na interface. Os parâmetros (alavancagens, pesos 0,4/0,3/0,3, faixas de 0,25%) são suposições do modelo. Com a chave da Coinalyze, o modelo é **calibrado** pelas liquidações reais da Binance (só ela: o open interest do modelo é da Binance), mas continua estimativa. A divisão por alavancagem só troca a padrão quando acerta mais num trecho que ficou fora do ajuste, para não se ajustar ao ruído | Não existe dado público de posições | `liquidationMap.js`, `liquidationModel.js` |
| Faixa estatística e chance de tocar com **aviso de "não é previsão"** | Modelo lognormal sem tendência | `PriceChartPanel.js` (`renderStats`) |
| Aba padrão = **Gráfico de preço**. Timeframe padrão = **D + 1 ano**. Moeda padrão = última vista → BTC → a maior | Uso mais comum | `Tabs.html`, `PriceChartPanel.js` |
| Velas **intradiárias em hora local**, diárias e maiores no **dia UTC** | Mesmo comportamento da Binance | `chart/axis.js` |
| **Só os tamanhos de vela que a Binance oferece** (1s a 1M, todos no menu do botão Intervalo), sem velas montadas pelo app (2 semanas, 5 dias…) | Implementação simples e segura, pedida assim: velas, tempo real (stream) e contagem regressiva vêm prontos da Binance. Velas montadas exigiriam juntar velas no server, alinhar os grupos e montar a vela ao vivo | `timeframe.js` (`INTERVAL_MS`), `priceChart.js` (`CHART_INTERVALS`) |
| O eixo de preço automático inclui o preço médio de compra, o de empate (até 3× o médio de compra) e os projetados, mas **não** o preço médio de venda nem as ordens abertas. O médio de venda costuma ficar bem acima do preço e, como chega com o P&L (depois das velas), mudava a área padrão do eixo segundos depois de abrir o gráfico; o valor dele continua na legenda | Ordens muito distantes achatariam o gráfico, e também o empate de um resto mínimo de moeda depois de vendas no prejuízo (centenas de vezes o preço). O resumo "↑ N acima" cobre isso | `createChart.js` (`autoscaleInfoProvider`), `overlays.js` |
| O **eixo de tempo** fica logo abaixo do painel de preço, acima do volume e dos outros painéis | As datas ficam junto das velas, sem precisar rolar até o último painel. A biblioteca só desenha o eixo no fim, então a linha dele é movida no DOM | `createChart.js` (`placeTimeAxis`) |
| Indicadores, volatilidade e DCA são calculados **no front** | Usam as velas que já estão carregadas e evitam rotas novas | `movingAverage.js`, `bollinger.js`, `volatility.js`, `dca.js` |
| No **replay**, Ao vivo e Negociação são desligados e voltam sozinhos ao sair, a negociação **sem** novo pedido de confirmação | Pedido da pessoa. A conferência da chave no server continua, e recarregar a página no meio não religa a negociação | `liveTrading.js` (`suspend`, `resume`), `PriceChartPanel.js` (`exitReplay`) |
| No replay, a vela em andamento do semanal e do mensal não aparece | Ela mostraria o resto da semana ou do mês, que ainda não aconteceu na data | `replay.js` (`visibleCount`) |
| Filtro de período dos históricos é **local** (a lista vem inteira) | Uma requisição por moeda, e trocar o período é instantâneo | `periodFilter.js` |
| Liquidações reais dependem de uma chave **opcional** da Coinalyze | Sem chave, o resto do app funciona igual | `liquidations.js` |

## Técnica

| Decisão | Motivo | Onde |
|---|---|---|
| **Sem build, sem framework, sem TypeScript**; bibliotecas por CDN com versão fixa | Projeto pessoal e local, de manutenção simples | `public/index.html` |
| **Chaves editáveis pelo dashboard**, gravadas no `.env` **depois** de responder | O nodemon reinicia o server ao ver o `.env` mudar | `routes.js`, `config.js` |
| O secret **nunca volta** para a página (só `keyHint`) | Segurança | `apiKeySettings.js` |
| Tempo real por **ponte no server com SSE** (`/live`), e não com o navegador conectado direto na Binance | Toda chamada externa passa pelo server, e foto (REST) e tempo real leem do mesmo estado (`marketStore`), então não divergem | `services/live.js`, `core/live.js` |
| **Alertas vigiados pelo server**, gravados em `data/alerts.json` e avisados por notificação nativa via PowerShell | Funcionam com o navegador fechado e sem dependência nova. É o único dado que o server guarda em disco além do `.env` | `server/alerts/*`, `services/alerts.js` |
| Com alerta ativo, a página **não pausa** o tempo real com a aba escondida; sem alerta, pausa | Pedido da pessoa: só gastar rede e processamento em segundo plano quando há alerta | `core/live.js` |
| Saldos e ordens da **conta principal** "ao vivo" por ***polling***, e não pelo *user data stream* | A chave da conta principal é só leitura e só faz GET. O *polling* a cada 30–60 s gasta menos de 3% do peso. A **conta de negociação** usa o *user data stream* pela WebSocket API (desde a N5 da [negociação](funcionalidades/negociacao.md)), e os eventos só disparam releituras | [backlog/tempo-real.md](backlog/tempo-real.md) (F4), `server/trading/userStream.js` |
| No tempo real, o gráfico atualiza só a última vela e as médias a cada vela recebida; painéis e sobreposições a cada 5 s | O `chart.update()` completo refaz tudo e pesaria se rodasse a cada segundo | `PriceChartPanel.js` (`LIVE_FULL_RENDER_MS`), `createChart.js` (`tick`) |
| A watchlist mostra, para a moeda aberta no gráfico, o preço da última vela (`withLivePrice`), e não o do miniTicker | No tempo real, o miniTicker (~1 s) e a vela (~2 s) chegam em momentos diferentes: sem isso, lista e gráfico voltariam a mostrar preços diferentes | `watchlist.js`, `PriceChartPanel.js` (`getLivePrice`) |
| Gráficos de distribuição redesenham no máximo a cada 30 s com o tempo real, sem animação | Chart.js recria os gráficos a cada render: a cada segundo pesaria e piscaria | `ChartsPanel.js` (`LIVE_CHARTS_MS`) |
| O botão **Atualizar** continua existindo com o tempo real ligado | Nem tudo é ao vivo: long/short, liquidações de Bybit/OKX (Coinalyze), Fear & Greed, mapa de liquidação, históricos e sinais só mudam com uma busca nova. E ele serve de "força tudo agora" se algo parecer velho | `Topbar.js` (`refreshAll`) |
| Os caches curtos do server (15–60 s) ficam como estão com o tempo real | Protegem o peso da API em recargas seguidas, e não deixam a foto atrás do tempo real: `/balances`, `/positions` e a página mais recente de velas usam os valores ao vivo por cima do cache (`overlayLivePrices`, `liveCandle`) | `lib/cache.js`, `stream/marketStore.js` |
| "Atualizado há X min" some com o tempo real conectado | A carteira se atualiza sozinha; o texto ficaria parado na última carga e enganaria. A bolinha do Ao vivo diz o estado | `Topbar.js` (`renderLastUpdate`) |
| Cache curto no server (15 s ou mais) mesmo quando a pessoa clica em "Recarregar" ou "Atualizar" | Proteger o limite de peso da Binance em recargas seguidas | `lib/cache.js` |
| Cache **incremental** de `myTrades` em memória (sem disco) | A primeira carga é cara, as seguintes são baratas. Reiniciar o server refaz tudo | `binance/account.js` |
| Serviços de futuros e liquidações respondem **200 + `available: false`** em vez de erro | O front mostra uma mensagem específica por `reason` sem tratar exceção | `futuresData.js`, `liquidationMap.js`, `liquidations.js` |
| Rotas `/site/<slug>` servem o mesmo `index.html` | Cada aba tem URL própria (F5 e link direto) sem roteador no front | `server.js`, `Tabs.js` |

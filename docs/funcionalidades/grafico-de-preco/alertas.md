---
titulo: Alertas com som e notificação do Windows
resumo: Alertas de preço (também de ativos do Yahoo Finance), de indicador (RSI, médias, MACD, Bollinger, volume) e de ordem executada, vigiados pelo server (funcionam com o navegador fechado) e avisados por notificação do Windows com som. Configurados na janela "Alertas (x)" da barra do gráfico ou direto no gráfico (linha arrastável, Alt+A, mira); valem para as duas contas.
arquivos: [server/services/alerts.js, server/alerts/engine.js, server/alerts/yahooFeed.js, server/alerts/priceRule.js, server/alerts/indicatorRule.js, server/alerts/orderRule.js, server/alerts/model.js, server/alerts/toast.js, server/alerts/notifier.js, server/alerts/notify.ps1, server/alerts/store.js, public/components/price-chart/alerts/alertsMenu.js, public/components/price-chart/alerts/alertForm.js, public/components/price-chart/alerts/alerts.css, public/components/price-chart/chart/alertLines.js, public/components/price-chart/chart/createChart.js, public/components/price-chart/PriceChartPanel.js, public/core/alertLink.js, public/core/live.js, public/components/price-chart/PriceChartPanel.html]
rotas: [GET /alerts, POST /alerts, PUT /alerts/:id, POST /alerts/:id/active, DELETE /alerts/:id, POST /alerts/test, POST /alerts/muted, DELETE /alerts/history]
eventos: [ALERTS_UPDATED]
storage: [alertLineStyle]
---

# Alertas

## O que faz

O botão **Alertas (x)**, ao lado do Replay, mostra quantos alertas estão ativos (nas duas contas) e abre a janela onde se cria, edita, pausa e exclui.

| Tipo | Dispara quando | Padrão |
|---|---|---|
| **Preço** | a moeda do gráfico **sobe até**, **cai até** ou **cruza** o valor | uma vez, e desliga |
| **Indicador** | a condição do indicador **passa a valer**, contando a vela em formação (ver abaixo) | repete, no máximo uma vez por vela |
| **Ordem executada** | uma compra e/ou venda da conta é executada (todas as moedas ou só a do gráfico) | repete a cada ordem |

### Indicadores

Escolha o indicador e o tempo gráfico (15 min, 1h, 4h, Diário ou Semanal; vem o do gráfico, quando é um desses). Os valores são os mesmos dos painéis do gráfico: o server usa as mesmas funções.

| Indicador | Condição | Parâmetros (padrão) |
|---|---|---|
| RSI | cruzar acima / abaixo do nível | período 14, nível 70 |
| Preço × média móvel | o fechamento cruzar a média para cima / para baixo | EMA ou SMA, período 200 |
| Cruzamento de médias | a rápida cruzar a lenta para cima (cruz dourada) / para baixo | EMA ou SMA, 50 e 200 |
| MACD × linha de sinal | o MACD cruzar o sinal para cima / para baixo | 12/26/9, como no painel |
| MACD × zero | o MACD cruzar o zero para cima / para baixo | 12/26 |
| Bandas de Bollinger | o preço sair acima da banda superior / abaixo da inferior | período 20, 2 desvios |
| Volume acima da média | o volume da vela passar de N vezes a média das velas **anteriores** | média de 20, 2× |

- **Durante a formação da vela** (decisão de 14/12/2026): a condição é calculada a cada atualização da vela em andamento, como se ela fechasse ali. O alerta dispara quando a condição passa de falsa para verdadeira, **no máximo uma vez por vela**. Se apagar e acender de novo na mesma vela, não repete.
- **Já vale ao ligar:** não dispara. Precisa deixar de valer e voltar.
- **Histórico:** usa as últimas 1000 velas do tempo gráfico. Moeda com menos velas do que o indicador precisa (ex.: SMA 500 no semanal de uma moeda recente) não deixa criar o alerta, e a mensagem diz quantas velas há.
- **Recuperação:** depois de uma queda ou com o server desligado, as velas **fechadas** do período são conferidas (só o fechamento delas é conhecido). Várias passagens viram um aviso só, com a hora da última.

### No gráfico

- Cada alerta de preço **ativo** da moeda aberta vira uma linha amarela tracejada, com a etiqueta no eixo: "Alerta ↑" (sobe até), "↓" (cai até) ou "↕" (cruza). Aparecem os alertas das duas contas; o de outra conta mostra o nome dela, e a observação também entra na etiqueta.
- **Espessura e traço** das linhas (1 a 4 px; contínua, tracejada, tracejada longa ou pontilhada) ficam na janela, em "Linha dos alertas de preço no gráfico", com uma amostra. Valem para todas as linhas e ficam salvos no navegador (`alertLineStyle`), fora dos layouts, como os estilos de desenho. A cor é sempre a amarela dos alertas.
- **Arrastar a linha** muda o preço do alerta, que volta a vigiar a partir de agora. Um aviso sob o botão confirma o preço. Se o alerta ficou do outro lado do preço atual (ex.: "sobe até" abaixo do preço), o aviso diz que ele só dispara depois de o preço voltar.
- **Clicar na linha** abre a janela na edição do alerta.
- **Alt+A**, com o gráfico na tela, abre a janela com um alerta novo no preço sob o mouse (sem o mouse no gráfico, no preço de agora).
- **Mira** ao lado do campo de preço: a janela fecha, o clique no gráfico escolhe o preço e ela volta. Esc ou botão direito cancelam.
- Os alertas de indicador não têm linha no gráfico.
- No **replay** as linhas somem (o gráfico é do passado) e nada disso funciona.
- Com uma ferramenta de desenho escolhida, a régua em andamento ou a escolha de preço da boleta, o clique é delas, não da linha. Em cima de uma linha de alerta, o arraste é da linha, e não do desenho que estiver por baixo.

- **Conta:** o alerta é da conta exibida quando foi criado. Ele dispara com qualquer conta na tela, e a notificação diz qual é.
- **Som:** os do Windows. Curto por padrão; **Insistente** deixa a notificação na tela e repete o som até ela ser fechada. **Testar** mostra uma notificação com o som escolhido. **Silenciar todos** mantém as notificações, sem som.
- **Clicar na notificação** abre o gráfico da moeda, na conta do alerta.
- **Últimos disparos:** os 50 mais recentes.
- **Só avisa:** nunca cria nem cancela ordens.
- Funciona com o navegador fechado, enquanto o server estiver rodando.

## Regras

- **Passagem, não estado.** Um preço que já está além do alvo não dispara: ele precisa voltar e passar de novo. Encostar no alvo conta.
- **Pavios contam.** A fonte são as velas de 1 minuto. A máxima e a mínima de antes do alerta, no mesmo minuto, não contam (`newRange`).
- **Repetição (preço):** com "Repetir", há um intervalo mínimo entre avisos (5 min por padrão).
- **Nada se perde com a conexão caída, o PC suspenso ou o server desligado:** ao voltar, o período é lido no REST (até 30 dias) e o aviso traz a hora em que aconteceu. Várias passagens no período viram um aviso só.
- **Ordem executada:** inclui a cancelada ou expirada depois de executar em parte. A execução parcial de uma ordem que **continua aberta** não avisa.
- **Atraso das ordens:** até cerca de 1 minuto (leitura a cada 45 s, e os saldos podem vir do cache de 15 s).
- Mais de 3 ordens numa leitura: duas notificações individuais e uma com o resto. Uma ordem que serve a vários alertas avisa uma vez, com o som do insistente.
- Editar ou ligar um alerta recomeça a vigia a partir de agora.

## Consumo

- **Sem alerta ativo**, o server não abre conexão nem consulta nada para os alertas, e a página pausa o tempo real com a aba escondida, como sempre.
- **Com alerta ativo**, o server assina só as moedas com alerta, e a página **continua em tempo real com a aba escondida** (`core/live.js`), se o "Ao vivo" estiver ligado.
- Os alertas de ordem gastam cerca de 2% do limite da Binance por conta.

## Server

- `alerts/engine.js` (`createAlertEngine`): o motor. Recebe tudo de fora e é testado com Binance, relógio e notificação falsos.
  - **Preço:** conexão própria (`createStreamClient`, `<par>@kline_1m`). `feed` avalia cada vela. `catchUp` busca o buraco quando a conexão volta, quando falta vela (`isContiguous`) ou ao subir.
  - **Preço sem stream** (`market.polled`, ativo do Yahoo Finance): fica fora da conexão; `pollPrices`, a cada `POLL_MS` (60 s), chama `catchUp` quando `deps.pollDue(market)` deixa. Falha na leitura: tenta de novo depois de 60 s (não 10 s).
  - **Indicadores:** uma série por par e tempo gráfico com alerta (`indicatorSeries`): as últimas 1000 velas pelo REST (`loadSeries`, que também confere as velas fechadas desde `checkedBar`) e a vela em formação pelo stream (`<par>@kline_<tempo>`, na mesma conexão dos alertas de preço). Vela faltando (`mergeLivePoint` devolve `null`) ou reconexão buscam de novo. `evaluateSeries` avalia cada alerta.
  - **Ordens:** `checkOrders` compara ordens abertas e saldos com a leitura anterior. `symbolsToCheck` diz em quais pares buscar `allOrders`: os das ordens que sumiram e os formados por duas moedas com saldo diferente (pega as ordens a mercado). Se a leitura falha, a base antiga fica e nada se perde.
  - `problems`: falhas em andamento (leitura, gravação, notificação). A janela mostra, e o botão fica vermelho.
- `services/alerts.js`: liga o motor à Binance, ao Yahoo (`yahooFeed.js`), ao arquivo e às notificações.
- `alerts/yahooFeed.js` (`createYahooFeed`): o preço de um ativo do Yahoo para o motor. `resolveMarket` devolve `{ symbol: "Y:MSTR", polled: true, quote: "USD" }`; `fetchCandles` lê as velas de 1 min recentes (`yahooRecentCandles`, a mesma cauda de 60 s do gráfico) ou, para um buraco de mais de 4 dias, as páginas da série inteira (`buildYahooChart`); `pollDue` usa a `session` que veio com as velas e `yahooRefreshDue` (`yahooRefresh.js`, a regra do gráfico).
- `alerts/indicatorRule.js`: validação (`parseIndicatorCondition`), textos (`describeIndicator`), estado da condição em cada vela (`indicatorStates`, com `rsi`, `movingAverage`, `macd` e `bollinger` de `public/components/price-chart/chart/`) e `scanIndicator` (passagem, uma vez por vela, recuperação das fechadas). O alerta guarda `on`, `checkedBar` e `lastBar` no arquivo.
- `alerts/notifier.js` + `notify.ps1`: notificação pela API do Windows via PowerShell, sem dependência. O XML vai em base64 numa variável de ambiente, e nada do alerta entra na linha de comando. Na primeira vez, registra o nome "Binance Balances" em `HKCU\Software\Classes\AppUserModelId\BinanceBalances.Alertas`.
- `alerts/store.js`: `data/alerts.json`, fora do git. Arquivo ilegível é guardado com outro nome e avisado. `ALERTS_FILE` aponta outro arquivo, para testes.
- `server.js` só chama `alerts.start()` depois de abrir a porta, para um segundo server não avisar em dobro.

## Página

- `alertsMenu.js`: janela (`<dialog>` nativo, `#price-chart-alerts-pop`), formulário e listas. `alertForm.js`: funções puras do formulário.
- O estado chega pelo evento `alerts` do `/live` e pela resposta de cada ação; os dois viram `ALERTS_UPDATED`. Com o "Ao vivo" desligado, a página relê ao abrir a janela e ao voltar para a aba.
- `chart/alertLines.js` (`createAlertLines`): as linhas (linhas de preço nativas da série principal, refeitas quando ela é trocada) e o arraste. Escuta o `pointerdown` em captura e é criada **antes** dos desenhos (`createChart.js`), para o arraste ser dela; `stopImmediatePropagation` e o `mousedown` impedem o gráfico de arrastar junto. O preço solto é arredondado nas casas do eixo. `lineAt`: função pura do acerto (a tolerância cresce com a espessura). `normalizeAlertLineStyle` e `setStyle`: espessura e traço; `alertsMenu.js` lê e grava `alertLineStyle` e repassa ao gráfico (`onLineStyle` → `chart.setAlertLineStyle`).
- `PriceChartPanel.js`, seção "alertas": `renderAlertLines` (em `ALERTS_UPDATED`, troca de moeda e `REPLAY_CHANGED`), o Alt+A (`chart.cursorPrice()`) e a mira (`pickChartPrice`).
- `alertForm.js`: `INDICATOR_FIELDS` (parâmetros e padrões de cada indicador; os campos do formulário têm os mesmos nomes), `suggestedInterval`, `chartAlertLines` (quais linhas e as etiquetas), `alertInput` (o alerta salvo como corpo do `PUT`, com outro preço) e `sideWarning` (o aviso do outro lado).
- `core/alertLink.js`: lê `?moeda=` e `?conta=` do link da notificação, grava como última moeda e conta vistas e limpa a URL. É o primeiro import de `index.js`.

## Casos de borda e armadilhas

- **Não perturbe** do Windows pode esconder as notificações curtas e o som. Elas ficam na central de notificações.
- **Notificações do app desligadas no Windows:** aparece como problema na janela.
- **Replay:** os alertas seguem vigiando o preço real, e o formulário não sugere o preço do passado.
- **Muitas abas escondidas com alerta ativo:** cada uma mantém uma conexão, e o navegador aceita 6 por site. Feche as que não usa.
- As ordens abertas dos alertas **não** usam `getOpenOrders`: ela guarda a assinatura que o tempo real compara, e a página deixaria de saber da mudança.

## Ativo do Yahoo Finance

Com um ativo do Yahoo aberto (id `Y:<símbolo>`, [ativos-yahoo](ativos-yahoo.md)), só há **alerta de preço** (E6 da [spec](../../specs/acoes-yahoo-finance.md)).

- **Formulário:** "Novo alerta de preço", com Indicador e Ordem executada desligados no tipo e o aviso "MSTR é do Yahoo Finance: só alerta de preço, conferido a cada minuto com o pregão aberto…" (`yahooPriceOnly` em `alertsMenu.js`; `YAHOO_ALERT_KINDS` e `yahooAlertNote` em `alertForm.js`). Mira, Alt+A, linha no gráfico, arrastar e editar funcionam como nas criptos.
- **Texto:** na moeda do ativo ("MSTR/USD subir até 500,00", "PETR4.SA/BRL cair até 30,00"); a moeda vem do Yahoo quando o alerta é ligado (`market.quote`).
- **Server:** `parseAlertInput` aceita o id `Y:` só no tipo preço (indicador e ordem: `400` "… só para moedas da Binance"). O Yahoo não tem stream: a cada minuto, o motor lê as velas de 1 min (`yahooFeed.js`), pelo `yahooGet` e pela cauda de 60 s do gráfico (um gráfico aberto no mesmo ativo não custa nada a mais). As regras são as mesmas: passagem, pavios do minuto, repetição, recuperação.
- **Só com o pregão aberto:** pela `session` das velas (`yahooRefreshDue`): aberto, a cada minuto; encerrado, uma leitura 1 min depois do fim (a vela final) e, nos dias seguintes, uma conferência a cada 15 min no horário do pregão (o Yahoo mantém o pregão antigo até o novo começar). Sem informação do pregão, a cada minuto. Fora disso, nenhum pedido. O câmbio (`USDBRL=X`) tem "pregão" de quase 24 h.
- **Atraso:** até ~1 min (a leitura a cada minuto e a cauda de 60 s), mais o atraso do próprio Yahoo (B3 e outras bolsas podem vir com ~15 min). Uma passagem lida com atraso avisa com "aconteceu em …". Um pregão que começa fora do horário conhecido (troca de horário de verão) pode ser visto só na conferência seguinte, até 15 min depois; nada se perde, o aviso vem com a hora certa.
- **Server desligado:** ao voltar, as velas de 1 min desde a última lida (o Yahoo guarda 29 dias de 1 min).
- **Clicar na notificação** abre o gráfico do ativo (`?moeda=Y:MSTR`, aceito em `core/alertLink.js`).
- Alertas de indicador e de ordem executada continuam só para moedas da Binance: o motor de indicadores usa as velas e o stream da Binance, e o app não tem conta fora dela.

## Como verificar

1. Crie um alerta "Cruzar" a poucos dólares do preço do BTC: o botão vira "Alertas (1)" e, na passagem, aparece a notificação com som. O contador volta a 0.
2. Clique na notificação: abre o gráfico da moeda, na conta do alerta.
3. Abra o gráfico do BTC, ponha o mouse num preço e aperte **Alt+A**: a janela abre com esse preço. Crie: aparece a linha amarela "Alerta ↕".
4. Passe o mouse na linha (o cursor vira seta vertical) e arraste: o aviso "Alerta movido para..." aparece e o gráfico não anda junto. Clique na linha: abre a edição.
5. Crie um alerta **Indicador**, RSI, 15 min, "Cruzar acima do nível", com o nível um pouco acima do RSI 14 de 15 min no painel: em pouco tempo ele dispara, e a notificação diz "RSI 14 cruzou acima de ...". Tente criar uma SMA 500 no semanal de uma moeda recente: aparece "Histórico insuficiente".
6. Marque **Insistente** e clique em **Testar**: o som se repete até fechar.
7. Com alerta ativo, troque de aba no navegador: em DevTools → Network, o `/live` continua aberto. Sem alerta ativo, ele fecha.
8. Com um alerta de ordem, execute uma ordem: o aviso chega em até cerca de 1 minuto.
9. Abra a MSTR (aba Yahoo da lista) e a janela: o tipo só tem Preço, com o aviso do Yahoo. Crie um "Cruzar" perto do preço: "MSTR/USD cruzar …" na lista e a linha no gráfico. Num dia de pregão, ele dispara em até ~1 minuto depois da passagem; com o mercado fechado, nenhum pedido ao Yahoo (só a conferência no horário do pregão). Tente um alerta de indicador pelo `POST /alerts` com `asset: "Y:MSTR"`: `400`.

## Próximas etapas

Ideias avaliadas e ainda não implementadas (variação %, preço médio, P&L e sinais), com as pendências de decisão: [ideias-futuras](../../backlog/ideias-futuras.md#novos-tipos-de-alerta).

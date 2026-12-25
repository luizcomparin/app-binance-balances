---
titulo: Negociação Spot (modo Negociável, boleta, ordens e cancelamento)
resumo: Criar e cancelar ordens Spot pelo app, desligado por padrão (o app sobe em "Negociação off"). Chave de negociação separada, por enquanto só na testnet, atrás de uma lista fechada de chamadas, de proteções nas rotas locais e de uma revalidação no server; se algo sair do padrão, erro em vez de seguir.
arquivos: [public/core/decimalField.js, server/trading/signing.js, server/trading/guards.js, server/trading/settings.js, server/trading/errors.js, server/trading/requester.js, server/trading/client.js, server/trading/service.js, server/trading/middleware.js, server/trading/state.js, server/trading/userEvents.js, server/trading/userStream.js, server/trading/eventHub.js, server/services/trading.js, server/lib/nudge.js, public/core/trading.js, public/core/liveTrading.js, public/components/order-ticket/OrderTicket.html, public/components/order-ticket/OrderTicket.css, public/components/order-ticket/OrderTicket.js, public/components/order-ticket/orderFilters.js, public/components/order-ticket/orderFees.js, public/components/order-ticket/ticketText.js, public/components/order-edit/OrderEditModal.html, public/components/order-edit/OrderEditModal.css, public/components/order-edit/OrderEditModal.js, public/components/order-edit/orderEdit.js, public/components/price-chart/chart/orderLines.js]
rotas: [GET /trading/status, POST /trading/mode, GET /trading/ticket/:asset, POST /trading/order/test, POST /trading/order, POST /trading/order/replace, DELETE /trading/order, GET /trading/open-orders/:asset, DELETE /trading/open-orders/:asset, GET /trading/events, POST /trading/unresolved/ack]
eventos: [TRADING_MODE_CHANGED, TRADING_STREAM_CHANGED, TRADING_ACCOUNT_EVENT, CHART_ASSET_CHANGED]
storage: []
---

# Negociação Spot

> Plano, fases e progresso: [backlog/negociacao-spot.md](../backlog/negociacao-spot.md). Concluídas: N0 a N6 (testnet e conta real, na subconta de Trade). Da N7, feitos TP/SL na compra e taxa estimada; alterar a ordem pela linha do gráfico; falta o OCO avulso.

## O que faz

- O app **sempre sobe em "Negociação off"**. A chave de leitura da conta principal (`BINANCE_API_KEY`) continua só leitura e nunca é usada para negociar.
- A negociação usa uma **chave separada** (`TRADING_*` no `.env`), hoje só da **testnet** da Binance (dinheiro fictício).
- Ligar o modo "Negociável" testa a chave na Binance e exige que ela possa negociar (`canTrade`). O estado fica só em memória: reiniciar o server volta para "Negociação off".
- Com o modo ligado:
  - dados da boleta: filtros do par, último preço, melhores ofertas do livro, saldos da conta de negociação e limite por ordem;
  - **ordem de teste** (`POST /api/v3/order/test`), que valida sem mandar ao livro e devolve as taxas;
  - **envio de ordens** (`POST /api/v3/order`) depois de uma confirmação na boleta;
  - **compra limite com TP/SL** (`POST /api/v3/orderList/opo` e `/opoco`) e **taxa estimada** da ordem;
  - **ordens abertas** do par na conta de negociação, com **cancelar** uma ou todas (dois cliques);
  - **tempo real da conta de negociação** (*user data stream*): ordens e saldos se atualizam sozinhos, inclusive ordens feitas fora do app ou executadas depois.
- **Princípio:** se algo sair do padrão (dado estranho da Binance, resposta que não confere, valor fora do passo, operação simultânea, resultado desconhecido), o app **dá erro e para**, nunca segue em silêncio.

## Página

### Interruptor "Negociação off" ⇄ "Negociável" (`.trading-toggle`, `Topbar.js`)

- Fica no topo, antes do "Ao vivo". Ao abrir a página, mostra sempre **Negociação off**, porque o server sobe assim.
- Fica **desabilitado** sem chave de negociação ou com erro de configuração. O `title` explica o motivo.
- Ligar pede confirmação (`confirm`) e chama `POST /trading/mode`, que testa a chave. Em caso de erro, aparece um `alert` com a mensagem. Desligar é imediato.
- Ligado, fica âmbar com o texto "Negociável (testnet)".
- **O [replay do gráfico](grafico-de-preco/replay.md) pausa a negociação:** ela é desligada ao entrar e religada ao sair, sem novo pedido de confirmação, mas passando pela mesma conferência da chave no server (`suspend`/`resume` em `core/liveTrading.js`). Durante o replay, a mira de preço e a prévia no gráfico não funcionam.
- **Ligar o Negociável também liga o "Ao vivo"** ([tempo real](tempo-real.md)), se estiver desligado: preços e a vela do gráfico passam a se atualizar sozinhos. Desligar o Negociável não mexe no "Ao vivo".
- **Para negociar, sempre ao vivo** (`core/liveTrading.js`): desligar o "Ao vivo" desliga a negociação antes, inclusive se ela foi ligada em outra aba. Se a negociação não desligar, o "Ao vivo" continua ligado e um aviso mostra o erro. Se a página abrir com a negociação já ligada no server e o "Ao vivo" desligado, ele é ligado.
- **Conexão caiu, negociação desligada** (`core/liveTrading.js`): quando o "Ao vivo" passa a "reconectando" (página sem o server, ou server sem o stream da Binance), a negociação é desligada na hora.
  - Sem resposta do server, a página tenta de novo a cada 3 s até confirmar, mesmo que a conexão volte antes.
  - O botão mostra "Negociação off (conexão caiu)". Ela **não religa sozinha**, e ligar com a conexão caída é recusado com um aviso.
  - As ordens já enviadas continuam na Binance.
  - Não contam como queda: recarregar ou sair da página, aba escondida (pausa; com [alerta](grafico-de-preco/alertas.md) ativo ela não pausa, e aí uma queda desliga a negociação também com a aba escondida), troca de moeda no gráfico, a renovação programada do stream (a cada 23 h) e a queda só do canal da conta (*user data stream*).
- `core/trading.js` guarda o status e o token da sessão (só em memória) e emite `TRADING_MODE_CHANGED`. Num 403, relê o status: o server pode ter reiniciado, o que gera token novo e volta o modo a Negociação off.

### Boleta (`#order-ticket`, `components/order-ticket/`)

- **Barra fixa na parte de baixo da tela**, logo acima da barra de status (`position: sticky; bottom: var(--statusbar-height)`).
  - É o último slot de `.app` em `AppShell.html`, então gruda no fundo da janela durante a rolagem e não cobre o fim da página.
  - Só aparece com o modo ligado. Pode ser recolhida (▾/▴ no canto): sobra só a linha "Ordens abertas · par · ambiente".
  - **Sem cabeçalho próprio** (pedido da pessoa, para ocupar menos altura): o par e o ambiente ficam no título das ordens abertas, na cor normal do texto também na conta real (pedido da pessoa), e o ↻ ao lado relê preço, saldos e ordens.
- **Estrutura visual da boleta Spot da Binance**, em colunas (`.ot-main`; uma só abaixo de 900 px):
  - à esquerda, o formulário empilhado (`#ot-form`): Comprar/Vender (um lado por vez), tipos em abas, campos com rótulo à esquerda e unidade à direita, barra de % do saldo, disponível/máximo e os botões;
  - no meio (`.ot-book`), o botão do [livro de ordens](livro-de-ordens.md), que abre a coluna do livro; clicar num preço dele preenche o campo Preço (`fillBookPrice`);
  - à direita (`.ot-aside`), confirmação (com resumo e avisos), erros, resultado e ordens abertas. Assim os avisos não empurram os botões.
  - Em janela baixa, a boleta rola por dentro.
- **Vendo a conta Acumulação, na conta real:** um aviso (`#ot-unavailable`) de que a negociação nela ainda não está implementada ocupa o lugar do formulário e das ordens abertas (`tradingUnavailableFor`, em `ticketText.js`).
  - O [livro de ordens](livro-de-ordens.md) continua, porque não depende da conta; clicar num preço dele não faz nada. O par ainda vem de `GET /trading/ticket`, e um erro ao carregá-lo aparece no aviso.
  - A lista de ordens não é buscada, e não há prévia no gráfico. Recolhida, sobra só o título do aviso.
  - Na **testnet** a boleta aparece vendo a Acumulação: a carteira é fictícia, e a Trade nem pode ser exibida.
  - O que falta para ativar: [subcontas.md](../backlog/subcontas.md#quando-ativar-a-negociação-na-acumulação).
- **Avisos do par** (`#ot-pair-notices`, `pairNotices`):
  - a conta sem permissão para o par, ou o par fora de negociação, mostra um erro que **fica** enquanto o par estiver aberto, sem ser apagado pela validação dos campos;
  - Validar e Enviar ficam bloqueados (`pairTradable`), e o server também recusa.
- **Moeda do gráfico sem par em USDT** (o gráfico USDT/BRL, aberto também por BRL; `ticketAssetFor`): a boleta continua no par anterior e avisa.
- **Ao trocar de moeda, a boleta do par anterior é descartada na hora** (`clearTicketContext`): sem validação, sem confirmação e com Comprar/Vender desabilitados até a boleta do par novo carregar. Disparo, TP e SL são limpos (eram preços do par anterior). Nunca há uma ordem do par antigo com o cabeçalho já no novo. A mensagem de resultado usa o par da ordem enviada.
- **Acompanha a moeda do gráfico de preço:** `openPriceChart` emite `CHART_ASSET_CHANGED`, e `getChartAsset()` dá a moeda inicial. Busca `GET /trading/ticket/<MOEDA>` (par `MOEDA/USDT` no ambiente de negociação). O último preço preenche o campo Preço; o livro (melhor compra / melhor venda) e os saldos alimentam a validação, o disponível e a taxa.
- **Campos:**
  - Comprar/Vender;
  - tipo: Limite, Mercado, Stop-limite e Limite (só maker). **Compra a mercado é sempre pelo Total em USDT**: por quantidade, o gasto real depende da execução (livro raso, deslize) e poderia passar do limite por ordem. Boleta, validação e server recusam compra a mercado por quantidade. Venda a mercado pode ser por quantidade;
  - disparo (só no stop-limite) e preço (a mercado, o campo vira "Preço de mercado"). As setas ▴/▾ de disparo, preço e quantidade andam um passo do par (`stepBy`);
  - **mira nos campos de preço** (Preço, Disparo, TP e SL; `[data-pick-for]`, `togglePricePick`): o próximo clique no painel de preço do gráfico preenche o campo, no passo do par mais próximo (`roundToStep`). Só preenche; validar e enviar continuam iguais.
    - Abre a aba do gráfico, se preciso, **sem rolar a página**; a dica "Clique no preço desejado" acompanha a parte visível do gráfico (`pickChartPrice`, em `PriceChartPanel.js`; o clique é de `chart/pricePick.js`). Enquanto espera, o clique não mexe em desenhos nem na régua.
    - Desistem da escolha: Esc, botão direito, clicar de novo na mira (a de outro campo passa a escolha para ele), trocar de moeda ou de aba, escolher uma ferramenta de desenho, o campo sair da tela (mudar o tipo ou desmarcar TP/SL; `cancelHiddenPick`), recolher a boleta ou desligar o modo.
    - Com o gráfico em outro par (USDT/BRL) ou ainda sem velas, avisa e não começa;
  - **prévia no gráfico** (`renderPreview` → `orderPreview` em `ticketText.js` → `setChartOrderPreview` em `PriceChartPanel.js`): linhas tracejadas, com etiqueta e preço no eixo, que acompanham cada mudança nos campos: preço da ordem ("Prévia: C 0,00022 · 7,85 USDT", no padrão da etiqueta das ordens abertas; verde na compra e vermelha na venda), disparo do stop-limite (amarela), TP (verde) e SL (vermelha). As etiquetas do TP e do SL mostram a distância até o preço da compra e o ganho ou a perda em USDT, **sem as taxas** ("Prévia: TP +8,5% · +0,10 USDT"); sem quantidade, só a %; sem preço, nenhum dos dois.
    - Aparecem quando a pessoa escolhe um dos preços (digitando, nas setas, na mira ou no livro) ou preenche a quantidade; o preço de mercado que o app preenche sozinho não vira linha.
    - Cada uma some sem preço válido ou com o campo fora da tela (tipo da ordem, TP/SL desmarcado). Todas somem a mercado, com a ordem enviada, a boleta recolhida, o modo desligado ou o gráfico em outro par.
    - As linhas não mudam a escala do gráfico: um preço fora da faixa visível só aparece ao ajustar o eixo;
  - Quantidade e Total (USDT), ligados entre si: o último editado manda no outro. Nas ordens com preço, a quantidade é arredondada para baixo ao passo do par, e o **Total passa a mostrar o valor real dela** (`fitTotal`): 5,28 USDT a 35.642,99 viram 0,00014 BTC = 4,99 USDT. Na digitação, o ajuste só acontece ao sair do campo ou no Enter. O valor pedido fica em `ticket.wantedTotal`, e uma mudança de preço parte dele. A mercado, o Total não é ajustado. A ordem a mercado usa o passo de quantidade de mercado (`MARKET_LOT_SIZE`), como a validação e o server;
  - barra de % do saldo (`#ot-slider`, 0 a 100; a % aparece num balão) com atalhos de 25/50/75/100% nos losangos (compra: do USDT; venda: da moeda). **A barra anda nas quantidades possíveis do par** (`sliderStep`): com 8,13 USDT, cada 0,00001 BTC vale uns 4,4% do saldo, e o marcador só para nesses pontos, ficando onde foi solto. Com saldo maior (um passo do par abaixo de 0,5% dele) e na compra a mercado, anda de 1 em 1%. O balão mostra a **% real** que a ordem usa; os atalhos arredondam para baixo. Ela acompanha o que for digitado (`balancePercent`), e 0% limpa quantidade e total;
  - **Disponível** e **Compra/Venda máx.** do lado escolhido (`renderAvailable`): pelo saldo e pelo preço do campo, sem considerar a taxa nem o limite por ordem. O mínimo do par aparece dentro do campo Total;
  - **TP/SL** e **Taxa estimada**: ver as seções abaixo;
  - **números em pt-BR** (`core/decimalField.js`, também na janela de alterar ordem): vírgula decimal e ponto de milhar, posto pelo app enquanto se digita. Por dentro, e para a Binance, o valor é texto com ponto decimal e sem milhar; a conversão é de texto para texto, sem ponto flutuante.
    - No campo, ponto é sempre milhar; a tecla "." vira vírgula. O app reagrupa a cada tecla: apagar o fim de "556.776" dá "55.677", nunca 556,77.
    - **Colar** substitui o campo e aceita pt-BR ("1.234,56") ou o formato do site ("1,234.56", "0.00000273"). O que dá para ler de dois jeitos ("2.345", "2,345") é recusado com aviso, sem mexer no campo. Inserção que o app não controla (extensão, preenchimento automático) esvazia o campo e avisa.
    - Toda leitura e escrita de campo passa por `readText`/`readNumber`/`writeField`. Texto inválido vira erro, e o server só aceita o formato da Binance (`normalizeOrderInput` recusa vírgula).
- **Validação local** (`orderFilters.js`, puro; a mesma função roda de novo no server):
  - `parseFilters` lê os filtros do `exchangeInfo`;
  - `floorToStep` arredonda para baixo ao passo do par (preço ao `tickSize`, quantidade ao `stepSize`), em aritmética inteira exata (`BigInt`) sobre o texto decimal: um valor que já está no passo nunca perde um passo por erro de ponto flutuante;
  - `validateOrder` aponta **erros**: mínimos e máximos de preço, quantidade e valor; saldo; **limite por ordem** (`maxNotional` = `TRADING_MAX_ORDER_USDT`). Na **venda com preço** (limite, stop-limite), o teto usa o maior entre o preço digitado, o atual e a melhor oferta de compra, porque uma venda abaixo do mercado executa na hora pelo preço de mercado; só-maker que cruzaria o livro; disparo faltando;
  - e **avisos**: executa na hora (cruza o livro); preço a mais de 10% do atual; fora da faixa da média recente (`PERCENT_PRICE_BY_SIDE`); stop que dispara na hora; ordem acima de 50% do saldo (`LARGE_SHARE`).
- **"Executa na hora":** compara com as **melhores ofertas do livro** (`bestBid`/`bestAsk`; sem elas, com o último preço). Comprar exatamente no último preço normalmente **não** cruza o livro.
- **Erros** dos campos aparecem enquanto se digita (`#ot-messages`). O **resumo** e os **avisos** (ex.: "Preço 28,0% distante do preço atual.") só aparecem na confirmação. Exemplo de resumo: "Comprar 0,00123 BTC a 49.000,12 USDT (limite) ≈ 60,27 USDT (6,0% do saldo em USDT)".
- **Validar:** ordem de teste (`POST /trading/order/test`). Mostra a aceitação e a taxa padrão (maker/taker), ou o erro traduzido. **Nada vai para o livro.**
- **Comprar/Vender <MOEDA>** (verde/vermelho; Enter no formulário também) abre a **confirmação** dentro da boleta.
  - Funciona como uma prévia: mostra o resumo exato (`#ot-summary`), a mesma frase com os números no padrão americano (`#ot-summary-en`; as duas saem da ordem que será enviada, `describeOrder`), os avisos (`#ot-confirm-warnings`) e os botões "Confirmar compra/venda" e "Voltar". O ambiente está no título das ordens abertas.
  - **Qualquer mudança nos campos fecha a confirmação**, que vale só para a ordem que mostrava (`ticket.pending`).
  - **Aviso vermelho logo acima do botão** (`#ot-confirm-price`, `worsePrice`): compra acima, ou venda abaixo, do preço atual e/ou da melhor oferta do livro, com a diferença em %. Não vale a mercado nem no stop-limite, em que passar do preço atual é o normal.
    - Com a confirmação aberta, o preço e as ofertas são relidos na abertura e a cada 5 s (`refreshConfirmPrice`): os avisos acompanham o mercado, e a ordem mostrada não muda. Sem conseguir reler, um aviso vermelho diz que a comparação pode estar velha.
  - A confirmação abre com o **foco em "Voltar"**, e cliques em "Confirmar" nos primeiros 0,5 s são ignorados (`CONFIRM_GUARD_MS`). Um Enter duplo ou segurado, o mesmo que abriu a confirmação, nunca envia a ordem.
- **Confirmar:**
  1. Gera um `clientOrderId` novo (`newClientOrderId` em `ticketText.js`: `app-` + 16 caracteres aleatórios; se o gerador falhar, erro) e chama `POST /trading/order`, com os botões travados até a resposta.
  2. Em sucesso, a linha de atividade informa o que aconteceu. A mensagem de `describeOrderResult` ("Compra aberta no livro: 0,002 BTC. ID …" ou "Venda executada: … a preço médio … USDT") só aparece **sem tempo real da conta**, quando não há atividade (`withoutRedundantOk`); avisos e erros aparecem sempre. Depois, limpa quantidade e total (evita reenviar sem querer) e recarrega os saldos e a lista.
  3. Uma resposta sem ordem é tratada como erro: nada é limpo, e a pessoa confere.
  4. **Conexão com o server local caiu** no meio do envio (ex.: o nodemon reiniciando), 5xx sem JSON ou resposta 200 ilegível: `tradingFetch` marca como **resultado desconhecido**, e a boleta mostra o identificador da ordem e o aviso para conferir antes de mandar de novo. Nunca aparece um "Failed to fetch" seco.
  4. Em resultado desconhecido, mostra o identificador e pede para conferir antes de tentar de novo.

### TP/SL (`#ot-tpsl`)

- Só na **compra** Limite ou Limite (só maker), porque é o que a lista de ordens da Binance aceita. Nos outros casos a caixa desmarca e trava, com o motivo ao lado (`bracketBlocked`). Se o server ainda estiver numa versão sem TP/SL, o motivo é "reinicie o server". O par também precisa aceitar (`bracketSupport`: `otoAllowed`, `opoAllowed`, `ocoAllowed` e os tipos `TAKE_PROFIT`/`STOP_LOSS`).
- Dá para informar o take profit, o stop loss ou os dois (com os dois, um cancela o outro). Cada campo é o **preço de disparo**. Ao ser atingido, a venda sai **a mercado**: no stop isso garante a saída, mas o preço final pode ser diferente do disparo.
- **Uma só chamada** cria a compra e as vendas: `orderList/opo` (um) ou `orderList/opoco` (os dois). Foram escolhidas no lugar de `oto`/`otoco` porque a venda usa **o que a compra recebeu**. Com quantidade fixa, a taxa descontada na moeda deixaria faltar saldo e a venda seria recusada.
- **O TP/SL só entra quando a compra executar por inteiro.** Uma compra parcial ainda não tem proteção. A boleta avisa isso nos avisos.
- **Validação** (`validateBracket`, na boleta e de novo no server): TP acima do preço da compra; SL abaixo do preço da compra e do mercado, se ela executar na hora; disparo no passo do par; venda, já sem a taxa, acima do mínimo do par (a Binance só confere isso depois da compra).
- **Faixa de preço:** o TP e o SL são vendas, e os disparos também precisam caber na faixa de venda do par (`PERCENT_PRICE_BY_SIDE`), que é em torno do preço **atual**, não do preço da compra. Se não couberem, a Binance recusa tudo (`-1013`). Com uma compra muito abaixo do mercado, um SL pode ser impossível: no PEPE (vendas só a partir de 80% do preço atual), a compra precisa estar a menos de 20% do mercado. A confirmação **avisa** com o limite aproximado (`bracketRangeWarnings`), sem bloquear, porque a Binance usa a média recente e a boleta só tem o último preço.
- **Nunca vira uma compra sem proteção:** disparo ilegível ou inválido é erro, e se a Binance recusar a lista nada é criado.
- O limite por ordem vale para a compra. As vendas do TP/SL não passam por ele.
- Ids: o da compra é o `clientOrderId`; os outros são ele mais `-tp`, `-sl` e `-l` (a lista). A resposta é conferida ordem a ordem (`legMismatches`). Com resultado desconhecido, o server consulta a compra **e** as vendas (`lookupSubmission`); faltando alguma, trava.
- **Compra executada na hora:** o server consulta as vendas 1 s depois (`checkProtection`). Se a Binance não as ativou, aparece em vermelho que a posição está **sem proteção**. Se a compra executar mais tarde, uma recusa aparece na atividade da conta (tempo real).
- **Validar** testa só a compra: a Binance não tem ordem de teste para listas. A boleta avisa.
- **Cancelar** qualquer ordem do conjunto cancela todas; o segundo clique diz "Cancelar o conjunto?".
- Formato conferido na documentação da Binance em 12/12/2026. **Ainda não verificado com uma ordem de verdade**, nem na testnet.

### Taxa estimada (`#ot-fee`, `orderFees.js`)

- Usa as taxas da conta no par (`GET /api/v3/account/commission`, em cache por 10 min): padrão + especial + imposto, cada uma com maker ou taker mais comprador ou vendedor.
- **Maker ou taker** (`feeRole`): só-maker = maker; limite que cruza o livro, mercado e stop-limite = taker; limite que espera no livro = maker.
- O desconto do BNB entra se estiver ligado e houver BNB livre na conta. O valor aparece em USDT; o `title` diz em que moeda a taxa é descontada.
- Sem quantidade, mostra só a porcentagem. Se as taxas não puderem ser lidas, mostra "indisponível", com o motivo no `title`, e a negociação continua.
- É só desta ordem: a venda do TP/SL paga a taxa dela quando executar.

### Ordens abertas e cancelamento (`#ot-orders`, na boleta)

- Lista as ordens abertas **do par na conta de negociação** (`GET /trading/open-orders/<MOEDA>`). A tabela tem cabeçalho (some com a lista vazia) e as colunas lado, tipo, preço (e disparo), quantidade (e executado), total, origem ("app" se o `clientOrderId` começa com `app-`, senão "fora do app") e "Atualizada em" (`updateTime` da Binance, no fuso local).
- **Ordenação:** clicar no cabeçalho de "Preço", "Total" ou "Atualizada em" alterna entre decrescente (▼), crescente (▲) e o padrão (`nextOrdersSort`, `sortOpenOrders`). O padrão é "Atualizada em", mais recente primeiro; nessa coluna ele já é o decrescente, então o clique alterna só entre os dois. ⇅ marca a coluna inativa. Ordens sem preço ou total (a mercado, ou TP/SL esperando a compra) ficam sempre no fim. A escolha vale até recarregar a página.
- As tabelas do resto do app mostram a **conta principal** (chave de leitura), não a de negociação.
- Recarrega ao abrir a boleta, ao trocar de moeda, depois de enviar e de cancelar, e no ↻.
- **Ao trocar de moeda, a lista do par anterior sai da tela na hora.** O título mostra "(carregando…)" até chegar a do par novo, que é buscada mesmo que a boleta falhe.
- **"Cancelar todas" age só sobre o par da lista que está na tela** (`cancelAllTarget`). Lista não carregada, vazia ou com ordem de outro par = erro, sem cancelar nada.
  - A página manda os IDs das ordens que você viu (`expectedOrderIds`). O server confere que são **exatamente** as abertas agora e, se a lista mudou (ordem nova, executada…), recusa com 409, **sem cancelar nada**.
  - Se a resposta do cancelamento se perde (resultado desconhecido), não vira "ok" nem quando não sobra ordem aberta: sem a resposta, não dá para saber se foram só as da tela. O app pede para conferir o histórico. A contagem de canceladas conta cada perna de OCO.
  - Confirmado na conta real em 11/12/2026: criar uma ordem limite abaixo do preço e "Cancelar todas" cancelou a ordem, com a atividade ao vivo mostrando a ordem aberta e depois cancelada.
  - Depois do cancelamento, confere **o que a Binance cancelou de fato**. Uma resposta de lista se reconhece por `listOrderStatus`; ordens comuns também trazem `orderListId` (-1), então esse campo não serve para distinguir. Uma ordem criada entre a conferência e o cancelamento, no site ou por outro programa, vira erro claro com o ID dela. Lista cancelada sem os detalhes das ordens também é erro.
- A lista é buscada ao ligar o modo **mesmo que a boleta falhe**, para as ordens sempre aparecerem para cancelar. Ela distingue "carregando", "indisponível (erro)" e "nenhuma ordem".
- **Eventos da conta não atrapalham uma ação em curso:** a releitura que eles disparam espera a confirmação de ordem ser fechada e um botão de cancelar "armado" desarmar.
  - Durante Validar, Enviar ou Cancelar, a releitura fica para o fim da ação (`actionFinished`).
  - Uma recarga que chega com a confirmação aberta não recalcula a boleta até ela fechar.
- O corpo do "Cancelar todas" aceita até 16 kb, o que cobre as 200 ordens abertas por par permitidas pela Binance. A lista tem teto de 1.000 IDs. Erros ao ler o corpo nas rotas de negociação respondem em JSON, nunca com a página HTML do Express.
- **Cancelar** (uma) e **Cancelar todas** (só aparece com ordens) pedem **dois cliques**.
  - Cancelar (uma ou todas) com a conta ao vivo não mostra mensagem de sucesso: a linha de atividade já diz (`withoutRedundantOk`).
  - O primeiro "arma" o botão ("Confirmar?" / "Confirmar: cancelar N?"), que desarma sozinho em 4 s.
  - Durante o cancelamento, todos os botões de cancelar ficam travados.
  - "Cancelar todas" também cancela ordens feitas fora do app nesse par (o `title` avisa).
- **Ordem travada:** um aviso vermelho (`#ot-unresolved`) mostra o identificador, o motivo e o que fazer (`describeUnresolvedAction`), com o botão **"Já conferi"** (dois cliques, `POST /trading/unresolved/ack`). Enquanto o aviso existir, o server **recusa novas ordens** (409).
  - **Resultado desconhecido** (sem confirmação): o ↻ da lista consulta de novo. Ela **só sai sozinha com certeza**: a ordem encontrada é **exatamente** a enviada, ou a Binance confirma, passados 10 s, que ela não existe.
  - **Resposta que não confere** com o que foi enviado, ou ordem encontrada diferente da enviada: **só sai com "Já conferi"**, para a ordem do aviso.
- As mensagens usam `textContent`, porque o texto pode vir da Binance.

### Alterar a ordem pela linha do gráfico (`#order-edit`, `components/order-edit/`)

- Com o modo ligado, as linhas das ordens abertas do [gráfico](grafico-de-preco/sobreposicoes-e-legenda.md) ficam manipuláveis (`chart/orderLines.js`), com cursor de clique:
  - **um clique** seleciona a linha (contínua e mais forte); clicar fora ou Esc desfaz;
  - **com a linha selecionada, apertar e arrastar** muda o preço; o total da etiqueta acompanha. Soltar abre a janela com o preço novo. Arrastar uma linha não selecionada move o gráfico, como sempre;
  - **dois cliques** abrem a janela com os valores da ordem.
- **Só quando a conta exibida é a negociada** (`syncOrdersEditable`: conta real, vendo a Trade, fora do replay). As linhas são das ordens da conta exibida: na testnet e vendo a Acumulação, elas são da conta principal, que é só leitura.
- **Lápis (✎) no início da etiqueta:** marca as ordens que podem ser alteradas pela linha. Segue a mesma regra acima, então não aparece vendo a Acumulação, mesmo com o modo ligado, nem nas ordens que o app não altera (`editBlocked`: TP/SL, executadas em parte etc.). Com a etiqueta escondida na engrenagem de Ordens abertas, só a linha selecionada o mostra.
- **A janela** tem preço, quantidade e total, cada um com o **original** ao lado. Mudar um atualiza os outros (`linkEdit`): o preço recalcula o total, ou a quantidade, se o último editado foi o total. Campo diferente do original ganha borda amarela.
  - Campos e originais em pt-BR, com as mesmas regras de digitação e colagem da boleta.
  - Com uma alteração válida, mostra o resumo da ordem nova em duas linhas, como na confirmação da boleta (`describeOrder`): em pt-BR e com os números no padrão americano (`#oe-summary`, `#oe-summary-en`).
  - Valida como a boleta (`validateOrder`), contando como livre o saldo preso na ordem original (`freedByCancel`).
  - Mesmo **aviso vermelho** da boleta acima do botão (`#oe-alert`, `worsePrice`): compra acima ou venda abaixo do preço atual. O preço e as ofertas são relidos a cada 5 s com a janela aberta (`refreshPrice`), sem mexer nos campos.
  - Abre com o foco em "Voltar". Enter não envia, e cliques em "Confirmar alteração" nos primeiros 0,5 s são ignorados.
  - Fechar sem confirmar devolve a linha ao preço da ordem. Trocar de moeda ou desligar o modo fecha a janela.
- **Confirmar** chama `POST /trading/order/replace`, que usa o `cancelReplace` da Binance: cancela a original e cria a nova numa chamada só. A ordem nova tem outro ID e vai para o fim da fila do livro.
  - Deu certo: a janela fecha e a linha nova aparece na hora (`replaceOpenOrder`). Se a ordem executou na hora, o resultado fica na janela.
  - **Original cancelada e nova recusada** (`-2021`): aviso com o motivo, e a linha sai. O app não tenta de novo.
  - Resultado desconhecido: mostra o identificador da ordem nova e trava novas ordens, como no envio.
- **Não dá para alterar** (`editBlocked`; a linha não arrasta, e os dois cliques explicam o motivo): parte de um conjunto (TP/SL, OCO), já executada em parte, stop-limite já disparado, tipos que a boleta não cria, iceberg, trailing e validade diferente de GTC.
- No **stop-limite** muda só o preço limite; o disparo aparece na janela e continua o mesmo.

### Tempo real da conta de negociação (N5)

- Com o modo ligado, o server se inscreve no ***user data stream*** da conta de negociação pela **WebSocket API** (`userDataStream.subscribe.signature`). O *listenKey* foi retirado pela Binance.
- O server repassa à página pelo canal SSE `GET /trading/events`. A página abre o canal só com o modo ligado; o token vai em `?token=`, porque o `EventSource` não manda cabeçalhos.
- **Os eventos só disparam releituras.** A lista de ordens e os saldos continuam vindo das consultas REST, já validadas. Um evento só faz a boleta recarregar (agrupado em 400 ms), nunca é usado como número.
  - Ordem do par aberto vira uma **linha de atividade** (`#ot-activity`, sob o título "Histórico", que só aparece quando há linhas; últimas 5, `describeExecution`). Exemplos: "Ordem 123 aberta…", "Ordem 123 executada: compra de 0,00031 BTC a 46.967,25 (total … a preço médio …)", "cancelada", "expirou", "rejeitada: saldo insuficiente".
  - Isso mostra também execuções que acontecem depois (uma ordem limite que executa com a página aberta) e ordens feitas fora do app.
- **A ordem criada aparece no gráfico na hora.** Com a conta de Trade exibida, a resposta da Binance vira a linha da ordem no mesmo instante em que a prévia sai (`showPlacedOrder` em `PriceChartPanel.js` → `addPlacedOrder` em `chartData.js`). Só entra ordem que ficou aberta (`placedOpenOrder`); o TP/SL vem na releitura.
- **O resto do dashboard acompanha logo:** cada evento da conta faz o server reler saldos e ordens da subconta em cerca de 0,2 s (`createNudge` → `refreshAccount` em `services/live.js`, no máximo uma vez a cada 3 s), sem esperar o *polling* de 45 s. Vale para ordem criada, executada ou cancelada, inclusive fora do app.
- **Indicador** ao lado do título das ordens abertas (`#ot-stream`, `describeStreamStatus`), visível só quando o tempo real **não** está funcionando:
  - "conectando a conta…" (âmbar);
  - "sem tempo real da conta" (vermelho, com o motivo no `title`): nesse caso, use o ↻.
- **Reconexão sem perder nada:** a cada (re)inscrição o server manda `resync`, e a página recarrega tudo (eventos do intervalo não chegam). Evento com formato inesperado vira `invalid`: recarrega e mostra um aviso na atividade.
- **Canal recusado pelo server** (`core/trading.js`):
  - a página relê o status e reabre o canal com espera crescente (2 s, 4 s…);
  - depois de **3 falhas seguidas**, para e mostra "sem tempo real da conta" com o motivo. Nunca fica num laço reabrindo. Desligar e ligar o modo zera o contador e tenta de novo.
- **Falha ao ler o status** não é tratada como "Negociação off": o interruptor mantém o **último estado conhecido** com um contorno tracejado vermelho e o erro no `title`.
- A **conta principal** (Acumulação) continua com o *polling* do [tempo real](tempo-real.md): a chave dela é só leitura, por decisão.

### Gráfico num ativo do Yahoo Finance

Um id `Y:<símbolo>` (ex.: `Y:MSTR`, [spec](../specs/acoes-yahoo-finance.md)) não forma par na Binance: `ticketAssetFor` devolve `null`, a boleta continua no par que estava e, com a negociação ligada, avisa "Ativo fora da Binance: MSTR (Yahoo Finance) não é negociável. A boleta continua em BTC/USDT." (`CHART_ASSET_CHANGED` em `OrderTicket.js`). Nenhum `/trading/*` sai com esse id, e escolher o preço no gráfico pede para abrir o par da boleta.

## Configuração (`.env`)

| Variável | Uso |
|---|---|
| `TRADING_ENV` | `testnet` (padrão) ou `real` (dinheiro de verdade, na subconta de Trade). Outro valor = erro (`parseTradingEnv`) |
| `TRADING_API_KEY` | API Key da chave de negociação |
| `TRADING_PRIVATE_KEY_PATH` | Caminho do `.pem` da chave **privada** Ed25519 (recomendada) ou RSA. Guarde fora do projeto. `*.pem` está no `.gitignore` |
| `TRADING_API_SECRET` | Alternativa: secret de uma chave HMAC (descontinuada pela Binance) |
| `TRADING_MAX_ORDER_USDT` | Valor máximo de **uma** ordem em USDT. Na testnet, vazio = 1000. Na **conta real é obrigatório**: vazio ou inválido deixa a **negociação** indisponível (`parseMaxOrderUsdt`, `tradingError`), mas a visão da Trade no dashboard continua funcionando. Nunca vira "sem limite" |

Uma variável `TRADING_*` com outro nome no `.env` (ex.: erro de digitação) deixa a negociação indisponível, com erro que lista os nomes válidos (`unknownTradingVars`). Nunca é ignorada. A checagem olha só os nomes **do `.env`**: uma variável `TRADING_*` do sistema (ex.: do Windows) não conta.

A configuração é lida uma vez (`getTradingContext`, `server/trading/settings.js`). Para trocar, edite o `.env` e reinicie o server (em `npm run dev` o nodemon reinicia sozinho).

**Criar a chave da testnet:**
1. Entre em `https://testnet.binance.vision` com o GitHub.
2. Gere um par Ed25519, por exemplo com `openssl genpkey -algorithm ed25519 -out trading-testnet.pem` e `openssl pkey -in trading-testnet.pem -pubout`.
3. Em "Register Public Key", cadastre a chave **pública** com as permissões TRADE, USER_DATA e USER_STREAM. FIX não é usado.
4. Coloque a API Key e o caminho do `.pem` privado no `.env`.

### Conta real (subconta de Trade)

A negociação real acontece **só numa subconta de Trade**, criada com e-mail virtual: ela não tem login próprio no site e é operada por API; os saldos dela aparecem na conta principal, em Sub Accounts. A conta principal (Acumulação) continua só leitura. Travas, todas testadas:

- `TRADING_ENV=real` exige `TRADING_MAX_ORDER_USDT` definido.
- **Ao ligar o modo e antes de cada ordem** (reaproveitado por 1 min), o server confere:
  - **As permissões da chave** (`GET /sapi/v1/account/apiRestrictions`, `checkTradingKeyRestrictions`): precisa ter leitura e trading Spot. Saque, transferência interna, transferência universal, margem, futuros, portfolio margin, opções, negociação via FIX **ou qualquer permissão desconhecida** ligada = recusa. Ligar uma permissão no site com o modo ligado bloqueia a próxima ordem.
  - **Que a conta não é a principal** (`checkTradingAccount`): o `uid` da conta de negociação tem de ser diferente do da conta principal, lido pela chave de leitura. Também exige `canTrade`, `accountType` `SPOT` e uma lista de permissões. Sem conseguir ler a conta principal, recusa; nunca supõe.
- **Permissão por par** (`canTradeSymbol`, antes de cada ordem, também na testnet): a conta precisa ter ao menos uma permissão em **cada** conjunto de `permissionSets` do par.
  - Na conta real, a conta traz grupos de negociação (ex.: `TRD_GRP_066`), não `"SPOT"`.
  - Dado ausente ou malformado = erro.
  - A boleta mostra um erro se o par não for permitido (`symbolAllowed`).
- Na página: título das ordens abertas com **CONTA REAL** na boleta, interruptor vermelho e confirmação com "ATENÇÃO: CONTA REAL… DINHEIRO DE VERDADE".

**Passo a passo no site (a pessoa faz):**
1. Criar a subconta (Sub Accounts → Account Management → Create Sub Account, com **e-mail virtual**).
2. Em Sub Accounts → API Management, criar a chave da subconta como **Self-generated** (Ed25519) e colar a chave **pública** gerada pelo app.
   - Permissões: **só** Enable Reading e Enable Spot & Margin Trading. Nunca saque nem transferências.
   - Opcional: *Symbol Whitelist* com os pares que você quer negociar.
3. Transferir **pouco** USDT da principal para a subconta (Sub Accounts → Asset Management → Transfer, sem taxa).
4. No `.env`: `TRADING_ENV=real`, `TRADING_API_KEY`, `TRADING_PRIVATE_KEY_PATH` (o `.pem` privado da conta real) e `TRADING_MAX_ORDER_USDT`.

**Confirmado ao vivo em 11/12/2026:**
- A subconta aceita chave Ed25519 ("Autogerada"), e ela negocia sem restrição de IP. A Binance avisa que uma chave sem IP restrito e com permissão além de leitura é **apagada se ficar 30 dias sem criar ordens**; se isso acontecer, o app mostra "A Binance recusou a chave", e é preciso criar outra.
- `apiRestrictions` funciona com chave de subconta. A opção "Ativar trading Spot, de Margem e de Ações Tokenizadas" liga só `enableSpotAndMarginTrading`, sem campo novo.
- O `uid` da subconta é diferente do da principal.
- `permissions` da conta real = grupo de negociação (`TRD_GRP_066`), não `"SPOT"`. A regra antiga recusou (como deveria, por ser dado inesperado) e foi trocada pela de `permissionSets`.

## Server

### Camadas

Os módulos com regras recebem as dependências (fetch, contexto, estado) e são testados sem rede e sem `.env`. Os módulos de "ligação" só montam as instâncias reais.

- `trading/signing.js` (puro): `createSigner` deduz o tipo pelo segredo (PEM = Ed25519/RSA com assinatura base64; texto = HMAC hex). `buildSignedQuery` monta a query e codifica a assinatura.
- `trading/guards.js` (puro): regras de segurança.
  - `parseTradingEnv` e `parseMaxOrderUsdt` (obrigatório na conta real);
  - `checkTradingKeyRestrictions` e `checkTradingAccount` (conta real);
  - `isAllowedCall`: a **lista fechada** de chamadas à Binance;
  - `isAllowedHost` / `isAllowedOrigin` / `tokensMatch`;
  - `classifyFailure`: recusada × resultado desconhecido;
  - `binanceErrorMessage`: erros em PT-BR (o `-2010` pelo motivo);
  - `normalizeOrderInput`: formato da ordem, `clientOrderId` com prefixo `app-` e `newOrderRespType=FULL`.
- `trading/errors.js` (puro): `TradingError` com `kind` = `local` (o app recusou) | `rejected` (a Binance recusou) | `unknown` (não dá para saber).
- `trading/requester.js` (`createTradingClient`): o cliente HTTP.
  - Só a lista fechada sai. Parâmetros só texto, número finito ou booleano. Escrita sem assinatura é recusada.
  - Peso por minuto lido dos cabeçalhos. Perto do limite, ou depois de um 429/418, **recusa** em vez de esperar: ordem não fica em fila.
  - Guarda os cabeçalhos `X-MBX-ORDER-COUNT-*` (`lastOrderCounts`). Timeout de 15 s, que vale para a requisição **e para a leitura do corpo da resposta**: cabeçalhos que chegam com o corpo travado também estouram o prazo, senão a operação travaria todas as seguintes.
  - Relógio próprio. `serverNow`/`resyncTime` dão a hora da Binance e medem de novo a diferença para o *user data stream*.
  - Depois de `-1021` (relógio), ressincroniza. **Leitura** repete uma vez sozinha. **Escrita nunca é reenviada**: volta recusada ("nada foi feito; o relógio foi corrigido, tente de novo").
  - HTTP 408 (timeout do backend) = resultado desconhecido, com ou sem `-1007`.
  - Leitura com falha do lado da Binance (5xx, `-1007`) = 502, para não parecer pedido errado do app.
  - **Conta real:** a pausa por 429/418 é **compartilhada** com o cliente de leitura do dashboard (`sharedPause`), porque os dois falam com api.binance.com pelo mesmo IP. A pausa recebida por um vale para os dois.
  - Numa escrita, 5xx, `-1007`, timeout, falta de resposta ou **resposta 200 ilegível** = `kind: "unknown"`.
- `trading/client.js`: instância do cliente (`tradingRequest`), a **única porta de escrita** do app na Binance. `binance/client.js` continua só com GET.
- `trading/service.js` (`createTradingService`): as regras de negócio.
  - **Uma operação de escrita por vez** (`exclusive`). Outra simultânea = 409.
  - **O modo é conferido de novo imediatamente antes de cada escrita** (ordem, ordem de teste, cancelar, cancelar todas). Desligar o modo durante a validação, que faz várias consultas, impede a escrita.
  - Um "ligar" cuja conferência falha **desliga** o modo, se ele já estava ligado por outra aba.
  - **Troca de modo:** um "ligar" só vale se nenhum "desligar", e nenhum "ligar" que falhou nas conferências, veio depois dele (409). Dois "ligar" bem-sucedidos simultâneos terminam ligados, sem falso erro.
  - **Revalidação no server** antes de enviar (`validateOnServer`), com os mesmos `parseFilters`/`validateOrder` da boleta (importados de `public/components/order-ticket/orderFilters.js`) e dados buscados na hora: filtros, preço, livro, saldo, `canTrade`, status do par, tipo aceito pelo par e limite por ordem.
  - **Valor fora do passo do par é recusado**, não arredondado. Par fora de USDT é recusado.
  - **Resposta conferida:** par, `clientOrderId`, lado, tipo, `orderId`, quantidade, preço e preço de disparo têm de bater com o enviado. Se não baterem, erro `unknown` e trava.
  - **Nunca reenvia.** Resultado desconhecido → consulta por `origClientOrderId` (3× com 1 s). Se encontrar: `reconciled: true`. Se não: erro e **trava** (`unresolved`).
  - Com trava, novas ordens dão 409.
  - A conclusão de uma consulta só vale para a trava que ela consultou: se a trava mudou durante a consulta ("Já conferi", ou outra ordem travou), o resultado é descartado.
  - Trava **sem confirmação** (`needsAck: false`): sai quando uma consulta posterior encontra a ordem **igual à enviada** (`orderMismatches`), ou confirma (`-2013`) que ela não existe depois de 10 s. Se a ordem encontrada for diferente, a trava passa a exigir confirmação. A consulta é feita ao listar as ordens abertas e antes de cada nova ordem.
  - Trava de **resposta que não confere** (`needsAck: true`): nunca sai sozinha. Só sai com `acknowledgeUnresolved` (`POST /trading/unresolved/ack` com o `clientOrderId` da ordem travada; outro id = 409).
  - **Alterar** (`replaceOrder`): relê a ordem na Binance e recusa (409) se ela não pode ser alterada ou se preço e quantidade não são os que a pessoa viu. Lado, tipo e disparo vêm dessa leitura, nunca da página.
    - `STOP_ON_FAILURE`: sem cancelar, não cria. `ONLY_NEW`: se a ordem começou a executar, a Binance não cancela, e a nova não compra a mais.
    - Stop cujo disparo o preço já atingiu é recusado antes (`stopReached`): a Binance só recusaria depois de cancelar a original.
    - A falha traz o resultado de cada metade (`TradingError.data`, lido em `requester.js`), e `replaceOutcome` diz se a original continua aberta. Sem certeza, consulta a ordem nova e trava.
  - **Cancelamento** confere par, `orderId` e status `CANCELED`. Para uma perna de lista (OCO etc.), a Binance cancela a lista inteira e responde no formato de lista: vale se a lista acabou (`ALL_DONE`) e a ordem pedida está entre as canceladas. A ordem devolvida usa o `origClientOrderId`, porque o `clientOrderId` da resposta é o do pedido de cancelamento.
  - **Cancelar todas** confere cada item (`CANCELED`, ou `ALL_DONE` em listas). Sem ordens (`-2011`) = erro claro. Resultado desconhecido → consulta as abertas: nenhuma = ok, alguma = erro.
  - Dados estranhos da Binance (preço inválido, saldos ilegíveis, `exchangeInfo` de outro par, ordens de outro par na lista) = erro.
- `trading/middleware.js`: `createTradingGuards({ port, token })` e `handleTrading`. Um erro inesperado sai como 500 com `kind: "unknown"`, e nunca parece sucesso.
- `trading/state.js`: `isTradingEnabled` (em memória, começa `false`) e `SESSION_TOKEN` (aleatório a cada vez que o server sobe).
- `trading/userEvents.js` (puro): `buildSubscribeParams` assina a inscrição (payload em ordem alfabética: `apiKey`, `recvWindow`, `timestamp`). `parseUserEvent` lê `executionReport` (no cancelamento, o id da ordem vem de `C`), `outboundAccountPosition`, `balanceUpdate`, `listStatus`, `eventStreamTerminated` e `serverShutdown`; campo faltando ou inválido = erro. `isFatalSubscribeError` identifica os erros de chave, assinatura e permissão.
- `trading/userStream.js` (`createUserStream`): a conexão.
  - Só fica "live" quando a Binance confirma a inscrição (`subscriptionId`). Sem resposta à inscrição em 15 s, refaz a conexão.
  - Conexão que falha antes de abrir (o WebSocket do Node 22 só dispara `error` nesse caso, sem `close`) ou que não abre em 15 s conta como queda: tenta de novo, com espera crescente.
  - A inscrição é assinada com a **hora da Binance** (`tradingServerNow`), como as requisições. Em `-1021` (relógio fora da janela), mede de novo a diferença (`resyncTradingTime`) e só **depois** reconecta. Depois de 3 `-1021` seguidos, para, pedindo para acertar o relógio do Windows.
  - *Heartbeat* com `session.status` a cada 60 s: sem resposta em 15 s, ou se a sessão perdeu a inscrição, a conexão é refeita.
  - Renova antes das 24 h. Reconecta em queda, `eventStreamTerminated` e `serverShutdown`, com espera crescente (`reconnectDelay` do `streamClient`).
  - Erro de chave **para** as tentativas (status `error`). Sem `WebSocket` nativo (Node anterior ao 22), também para com erro claro.
  - Emite `resync` a cada inscrição. Mensagem ilegível ou evento estranho = `invalid`.
- `trading/eventHub.js` (`createEventHub`): o canal SSE das páginas, com *keep-alive*. `closeAll` ao desligar o modo.
- `services/trading.js`: instâncias com as dependências reais.
  - `cached` para o `exchangeInfo` (10 min).
  - O *user data stream* liga e desliga junto com o modo.
  - O status inclui `userStream`.

### Proteções das rotas (`server/trading/middleware.js`, usadas em `server/routes.js`)

| Middleware | O que barra |
|---|---|
| `localDashboardOnly` | `Host` que não seja `localhost`/`127.0.0.1`/`[::1]` na porta do app (*DNS rebinding*) e `Origin` de outro site. Na porta 80, aceita a forma sem porta, que é a que o navegador manda |
| `tradingToken` | Falta do token da sessão no cabeçalho `X-App-Token`. A página lê o token em `GET /trading/status`, e outro site não consegue ler essa resposta (CORS) |
| `jsonBody` | Corpo que não seja JSON, o que força a pré-checagem de CORS no navegador. Vale para todas as escritas (`POST`/`DELETE`) |
| `requireEnabled` (no serviço) | Qualquer operação de negociação com o modo desligado (403) |

Os erros saem como `{ error, kind, code, clientOrderId }`.

**Limite honesto:** um programa malicioso rodando no próprio computador consegue pedir o token, assim como consegue ler o `.env`. Contra isso, a defesa é a chave: sem permissão de saque e, de preferência, com IP restrito.

## Como verificar

- `npm test` (sem rede):

  | Arquivo de teste | O que cobre |
  |---|---|
  | `test/server/tradingSigning.test.js` | Vetor HMAC da documentação da Binance, Ed25519 e RSA |
  | `test/server/tradingGuards.test.js` | Ambiente, limite por ordem, lista fechada, Host/Origin, token, classificação de falhas, erros em PT-BR, formato da ordem |
  | `test/server/tradingRequester.test.js` | Cliente contra uma Binance falsa: nada fora da lista sai; nenhuma escrita é repetida em 5xx, timeout, rede ou resposta ilegível; `-1021` repete uma vez; 429 e peso recusam sem tocar a rede |
  | `test/server/tradingService.test.js` | Serviço contra uma Binance falsa, conferindo **o que sairia**: nada com o modo desligado; uma escrita por pedido; recusas **antes** de escrever (saldo, limite por ordem, passo, mínimo, par, status, `canTrade`, dados estranhos, só-maker); resposta que não confere trava; reconciliação e trava após resultado desconhecido; duas ordens simultâneas; cancelamentos conferidos |
  | `test/server/tradingReplace.test.js` | Alterar ordem: o que sai no `cancelReplace`, saldo liberado, recusas antes de escrever, falha parcial, resultado desconhecido e resposta que não confere |
  | `test/public/decimalField.test.js` | Conversão pt-BR ⇄ Binance: ida e volta exata, do campo até a ordem, digitação, apagar, cursor, colagem e recusas |
  | `test/public/orderEdit.test.js` | O que pode ser alterado, ligação entre os campos e a interação com a linha (clique, arraste, clique duplo, Esc) |
  | `test/server/tradingMiddleware.test.js` | Proteções das rotas e `handleTrading` |
  | `test/public/orderFilters.test.js` | Passos, filtros, saldo, livro, limite por ordem, TP/SL e avisos da boleta |
  | `test/public/orderFees.test.js` | Taxa estimada: maker/taker, comprador/vendedor, desconto do BNB, taxa ilegível |
  | `test/server/tradingUserEvents.test.js` | Assinatura da inscrição e leitura dos eventos (exemplos reais da testnet); formato inesperado = erro |
  | `test/server/tradingUserStream.test.js` | Conexão com WebSocket falso e timers simulados: "live" só após a confirmação, eventos antes dela ignorados, `resync`, reconexão com espera crescente, `eventStreamTerminated`/`serverShutdown`, *heartbeat*, renovação de 24 h, erro de chave para tudo, `stop` |
  | `test/server/tradingEventHub.test.js` | Canal SSE: cabeçalhos, *broadcast*, conexão quebrada, *keep-alive*, `closeAll` |
  | `test/public/ticketText.test.js` | Gerador de `clientOrderId`, textos de resultado, de ordens abertas (e a ordenação delas), da atividade e do indicador |

- Sem chave de negociação: `GET /trading/status` mostra `configured: false, enabled: false`. Rotas de escrita sem token, com `Host` falso ou com `Origin` de outro site → 403. O resto do app funciona como antes.
- Página **sem** chave de negociação: o interruptor mostra "Negociação off" desabilitado, com o motivo no `title`. A boleta não aparece.
- **Conta real, vendo a Acumulação**, com o modo Negociável ligado: aviso no lugar da boleta e das ordens abertas, e o livro abre e se atualiza. Trocando para Trade, a boleta volta.
- Página **com** a chave da testnet no `.env`:
  1. Ligue o interruptor (confirmação) e veja a boleta embaixo, com TESTNET e o par do gráfico no título das ordens abertas, o preço no campo e o saldo da testnet.
  2. Preencha uma compra limite e confira o arredondamento e o total (o resumo e os avisos só aparecem na confirmação). Clique em **Validar** e espere "A Binance aceitou a ordem de teste".
  3. Clique na mira do campo Preço e depois no gráfico: o campo recebe o preço clicado, e o total acompanha. Repita e cancele com Esc. Faça o mesmo no Disparo (stop-limite), no TP e no SL.
     - Digite um preço: a linha de prévia aparece no gráfico e acompanha preço, quantidade e lado. O mesmo no Disparo (stop-limite), no TP e no SL. Elas somem em Mercado, ao recolher a boleta e depois de enviar a ordem.
  4. Clique em **Comprar BTC**, confira a confirmação, mude a quantidade (a confirmação fecha), envie de novo e confirme.
     - Um limite abaixo do livro deve aparecer na atividade ("Ordem … aberta") e na lista de ordens abertas.
     - Uma venda a mercado pequena deve aparecer na atividade ("Ordem … executada … a preço médio").
  5. Teste valor abaixo do mínimo, saldo insuficiente, acima do limite por ordem e só-maker cruzando o livro.
  6. Na lista, clique em **Cancelar** uma vez (vira "Confirmar?" e volta sozinho em 4 s) e depois duas vezes (cancela). **Cancelar todas** pede o segundo clique com a contagem.
  7. **TP/SL** (na testnet): compra limite abaixo do preço, com os dois disparos. Confira a confirmação, as três ordens na lista e cancele uma (todas saem). Depois, uma compra que executa na hora: o TP e o SL devem ficar ativos. Passe para Vender ou Mercado: a caixa trava com o motivo.
  8. Troque a moeda no gráfico (a boleta e a lista acompanham), role a página (a boleta continua no fundo) e desligue (ela some).
     - Na conta real, com a conta de Trade exibida: ao confirmar uma ordem limite, a linha dela substitui a prévia na hora; ao cancelar, a linha some em até ~3 s.
  9. Tempo real da conta: nenhum aviso de tempo real aparece ao lado do título das ordens abertas. Crie ou cancele uma ordem pelo site da testnet (ou por outra aba): a lista, os saldos e a atividade mudam sozinhos, sem ↻.
- **Alterar pela linha** (conta real, vendo a Trade, com uma ordem limite longe do preço): o cursor vira mão em cima da linha.
  1. Dois cliques: a janela abre. Mude cada campo e veja os outros acompanharem; "Voltar" não altera nada.
  2. Clique na linha, depois aperte e arraste: ela acompanha o mouse, e soltar abre a janela com o preço novo e o original. "Voltar" devolve a linha.
  3. Confirme: a linha fica no preço novo, e a lista da boleta mostra a ordem com outro ID.
  4. Numa compra com TP/SL, a linha não arrasta e os dois cliques mostram o motivo. Vendo a Acumulação ou com "Negociação off", a linha volta a ser só desenho.
- Reinicie o server com a boleta aberta: a próxima ação dá 403, e a página volta a Negociação off.

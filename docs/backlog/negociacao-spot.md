# Plano: negociação Spot pelo app (criar e cancelar ordens reais)

> **Situação (dezembro de 2026):** N0 a N6 concluídas e unidas na `main` em 12/12/2026; falta a N7 (extras, opcional). N0 concluída em 10/12/2026 (ver [Fatos confirmados na N0](#fatos-confirmados-na-n0-10122026)). Os fatos da API devem ser **conferidos de novo na documentação da Binance** antes de cada fase, porque endpoints e regras de chave mudam.

Plano de tirar o app do modo "somente leitura" e permitir criar e cancelar ordens **Spot** reais pela API da Binance, com segurança como prioridade. Plano irmão: [subcontas.md](subcontas.md) (conta de Acumulação + subconta de Trade), que define **em qual conta** as ordens vão ser feitas.

## Decisões já tomadas (com a pessoa)

| Decisão | Escolha | Observação |
|---|---|---|
| Ativar a negociação | **Interruptor no topo do app**: "Somente leitura" ⇄ "Negociável" | Desligado, o app se comporta como hoje. Ver [Modo de negociação](#modo-de-negociação-interruptor) |
| Boleta de compra e venda | **Flutuante, fixa na margem inferior da tela** (`position: sticky; bottom: 0`) | Ver [Boleta](#boleta-de-compra-e-venda-flutuante) |
| *User data stream* | Entra no plano, como bônus da liberação de escrita | Ver [Bônus](#bônus-user-data-stream) |
| Em qual conta negociar | Na **subconta de Trade**. A conta principal (atual) fica como **Acumulação** | Ver [subcontas.md](subcontas.md) e [Ordem recomendada](#ordem-recomendada-entre-este-plano-e-o-de-subcontas) |

## Fatos confirmados na N0 (10/12/2026)

Estes fatos mudam partes do levantamento original, que fica abaixo como histórico:

- **Chaves HMAC estão descontinuadas** ("HMAC keys are deprecated"). A Binance recomenda chaves **Ed25519**, geradas por você (você envia a chave pública e guarda a privada). Pela FAQ de chaves, uma chave **gerada por você (Ed25519 ou RSA)** é a alternativa à restrição de IP para ter permissões além de leitura. Já a chave HMAC sem IP restrito fica **só leitura**. Isso resolve o problema do IP dinâmico. Mesmo assim, IP restrito continua recomendado quando for possível.
  - **Consequência:** a chave de negociação usa **Ed25519** (o `crypto` do Node assina sem dependência nova). HMAC continua aceito.
- **Resultado desconhecido:** em **HTTP 5xx** a Binance manda não tratar como falha ("the execution status is UNKNOWN and could have been a success"). Em **timeout** ela responde `-1007` ("Send status unknown; execution status unknown"). Nos dois casos, a ordem tem de ser **consultada** antes de qualquer nova tentativa.
- **Limites de ordens:** contados **por conta**, compartilhados entre todas as chaves da conta. O peso é contado **por IP**. Os números vêm do `exchangeInfo` (`rateLimits`) e de `GET /api/v3/rateLimit/order`. Os exemplos da documentação mostram 50 ordens a cada 10 s e 160.000 por dia. Os cabeçalhos são `X-MBX-ORDER-COUNT-<n><S|M|H|D>` (só nas respostas de sucesso).
- **Ordem de teste:** `POST /api/v3/order/test` confirmado. Com `computeCommissionRates=true`, a resposta traz as taxas da ordem. Peso e lista exata de validações não confirmados (a página corta antes dessa seção).
- ***User data stream*:** os métodos com *listenKey* (`POST/PUT/DELETE /api/v3/userDataStream`) foram anunciados como **indisponíveis a partir de 20/02/2026**. O caminho atual é a **WebSocket API** (`wss://ws-api.binance.com:443/ws-api/v3`) com `userDataStream.subscribe.signature`, que funciona com qualquer tipo de chave, ou `userDataStream.subscribe` após `session.logon`, que só aceita Ed25519.
- **Testnet:** REST em `https://testnet.binance.vision/api`, WebSocket API em `wss://ws-api.testnet.binance.vision/ws-api/v3`. A chave é criada com login pelo GitHub e pode ser HMAC, RSA ou Ed25519. Por padrão ela não negocia: é preciso ligar o trading no API Management da testnet.
- **Pré-requisitos da Binance para criar chave:** 2FA ativo, depósito na conta Spot e identidade verificada.

## Ponto de partida (dezembro de 2026)

- O app é **somente leitura** por decisão de segurança: [decisoes.md](../decisoes.md) ("Somente leitura na Binance") e a regra 3 do [AGENTS.md](../../AGENTS.md). O server só tem `signedGet`/`signedGetWith` (`server/binance/client.js`).
- Ao salvar a chave, `server/services/apiKeySettings.js` lê `/sapi/v1/account/apiRestrictions` e **avisa** se a chave pode sacar ou negociar, recomendando uma chave só com "Habilitar leitura".
- O tempo real da conta (saldos e ordens) é feito por ***polling*** porque o *user data stream* exige uma requisição que não é GET ([decisoes.md](../decisoes.md), [tempo-real.md](tempo-real.md) F4).
- Proteções locais que já existem (ver [configuracao-e-seguranca.md](../referencia/configuracao-e-seguranca.md)):
  - o server só escuta em `127.0.0.1`/`::1`;
  - o CORS só aceita a origem do próprio dashboard;
  - o middleware `sameOriginJson` (`server/routes.js`) já protege os POST de configurações. Se houver `Origin`, ela precisa ser do dashboard, e o corpo precisa ser JSON, o que força a pré-checagem de CORS e impede outro site de enviar.

## O que a API da Binance oferece (levantado em 10/12/2026)

### Criar ordem: `POST /api/v3/order`

Peso 1, assinada como as chamadas atuais, e conta 1 no *unfilled order count*. Obrigatórios: `symbol`, `side` (BUY/SELL), `type` e `timestamp`.

| Tipo | Obrigatórios além dos comuns | Comportamento |
|---|---|---|
| `LIMIT` | `timeInForce`, `quantity`, `price` | Ordem limite comum (GTC, IOC ou FOK) |
| `MARKET` | `quantity` **ou** `quoteOrderQty` | A mercado. Com `quoteOrderQty` compra/vende pelo valor em USDT |
| `STOP_LOSS` / `TAKE_PROFIT` | `quantity` + `stopPrice` (ou `trailingDelta`) | Vira ordem a mercado quando o preço atinge o gatilho |
| `STOP_LOSS_LIMIT` / `TAKE_PROFIT_LIMIT` | `timeInForce`, `quantity`, `price` + `stopPrice` (ou `trailingDelta`) | Vira ordem limite quando o preço atinge o gatilho |
| `LIMIT_MAKER` | `quantity`, `price` | Só entra no livro ("post-only"). É rejeitada se fosse executar na hora |

Outros parâmetros úteis:

- `newClientOrderId`: ID livre, único entre as ordens abertas. É gerado automaticamente se não for enviado.
- `newOrderRespType`: `ACK`, `RESULT` ou `FULL`. `MARKET` e `LIMIT` usam `FULL` por padrão, com os preenchimentos.
- `selfTradePreventionMode`: evita que suas próprias ordens se executem entre si.

### Outros endpoints

- **Ordem de teste:** `POST /api/v3/order/test` valida a ordem sem mandá-la ao livro. A confirmar: o que exatamente ela valida (ver [Pendências](#pendências-a-confirmar-antes-de-implementar)).
- **Cancelar e alterar:**
  - `DELETE /api/v3/order` cancela uma ordem, por `orderId` ou `origClientOrderId`.
  - `DELETE /api/v3/openOrders` cancela todas as ordens de um par, inclusive as de listas.
  - `POST /api/v3/order/cancelReplace` cancela e cria outra numa chamada (modo `STOP_ON_FAILURE` ou `ALLOW_FAILURE`).
  - `PUT /api/v3/order/amend/keepPriority` reduz a quantidade sem perder o lugar na fila. Peso 4.
- **Listas de ordens:** `POST /api/v3/orderList/oco` (alvo + stop), `/oto`, `/otoco` e `/opo`. Cancelar uma perna cancela a lista. Os caminhos de OTO/OTOCO ainda estão a confirmar. O "OCO antigo" está marcado como descontinuado.
- **Ambiente de testes:** a **Spot Testnet** (`https://testnet.binance.vision`) tem chaves próprias e saldo fictício. É onde todo o desenvolvimento deve acontecer.

### Filtros que rejeitam ordens (vêm no `exchangeInfo`, que o app já busca em `server/binance/market.js`)

| Filtro | Regra |
|---|---|
| `PRICE_FILTER` | `minPrice ≤ price ≤ maxPrice` e `price` múltiplo de `tickSize`. Vale também para `stopPrice` |
| `LOT_SIZE` / `MARKET_LOT_SIZE` | `minQty ≤ quantity ≤ maxQty` e `quantity` múltiplo de `stepSize` |
| `NOTIONAL` (antigo `MIN_NOTIONAL`) | Valor mínimo e máximo da ordem (`price × quantity`), com flags para ordens a mercado |
| `PERCENT_PRICE_BY_SIDE` | O preço precisa ficar numa faixa em torno da média recente, com faixas diferentes para compra e venda |
| `MAX_NUM_ORDERS` / `MAX_NUM_ALGO_ORDERS` | Máximo de ordens abertas (e de ordens com gatilho) por par |
| `TRAILING_DELTA`, `MAX_POSITION`, `MAX_NUM_ORDER_LISTS` etc. | Casos específicos, a checar se usarmos esses recursos |

A boleta deve **arredondar e validar com esses filtros antes de enviar** (funções puras, com testes em `test/`). Assim a Binance quase nunca rejeita, e os erros que sobrarem aparecem traduzidos.

### Limites de ordens

- Pela FAQ de subcontas, o limite Spot é de **100 ordens a cada 10 s** e **200.000 por dia** por conta. A confirmar na seção "Rate limits" da API Spot.
- A Binance devolve a contagem nos cabeçalhos `X-MBX-ORDER-COUNT-*`. O cliente deve ler esses cabeçalhos, assim como hoje lê o peso.

## Segurança

Esta é a parte mais importante do plano. Hoje o pior que o app pode fazer é mostrar um número errado. Com negociação, um erro custa dinheiro. Cada item abaixo é requisito, não sugestão.

### 1. Revogar a decisão "somente leitura" de forma explícita e documentada

No mesmo commit da primeira fase com escrita:

- atualizar [decisoes.md](../decisoes.md) (linha "Somente leitura na Binance" e a do *polling*);
- atualizar a regra 3 do [AGENTS.md](../../AGENTS.md), que passaria a ser algo como "só os endpoints de ordem Spot listados; nunca saque nem transferência";
- atualizar [configuracao-e-seguranca.md](../referencia/configuracao-e-seguranca.md);
- inverter os avisos de `apiKeySettings.js`: poder **sacar** continua sendo alerta grave, e poder **negociar** passa a ser esperado, mas só quando o modo negociável for usado.

### 2. A chave de API

- **Permissões mínimas:** só "Habilitar leitura" + "Habilitar trading Spot e Margem". **Nunca** saque. **Nunca** "transferência universal" (pelo menos até o plano de subcontas pedir isso, e mesmo assim só na chave da conta principal).
- **Restrição de IP:** a Binance só deixa uma chave **HMAC** (o tipo usado hoje) negociar se ela tiver IP restrito. Sem restrição, ela fica só com leitura. Isso já é uma proteção boa: uma chave vazada não negocia de outro lugar.
  - Problema prático: internet residencial costuma ter **IP dinâmico**. Quando o IP mudar, as ordens passam a falhar até você atualizar a lista de IPs liberados no site. O app precisa mostrar esse erro de forma clara ("IP não autorizado na chave"), e não como erro genérico.
  - A investigar: pela FAQ, a exigência vale para chaves **geradas pelo sistema** (HMAC). Chaves **Ed25519** geradas por você podem ter regra diferente. Se tiverem, o `crypto` do Node assina Ed25519 sem dependência nova. Mesmo assim, IP restrito é o recomendado.
- **Chave por conta:** a chave que negocia deve ser a da **subconta de Trade**. A chave da conta principal (Acumulação) continua **só leitura** ([subcontas.md](subcontas.md)).
- O secret continua só no `.env` e em memória, e nunca volta para o navegador, como hoje.

### 3. Proteção das rotas locais de escrita

Rotas novas (nomes a definir), por exemplo `POST /orders`, `POST /orders/test` e `DELETE /orders/:id`. Todas com:

- **`sameOriginJson`** (já existe): bloqueia requisições de outros sites abertas no navegador (CSRF).
- **Checagem do cabeçalho `Host`:** só `localhost:<PORT>` e `127.0.0.1:<PORT>`. Protege contra *DNS rebinding*, um ataque em que um site faz o próprio domínio apontar para `127.0.0.1`.
- **Token de sessão:** gerado aleatoriamente a cada vez que o server sobe, entregue à página e exigido num cabeçalho próprio (`X-App-Token`). Outro site não consegue ler o token, porque o CORS bloqueia a resposta. Com isso, uma requisição forjada por um site não passa nem se o navegador deixar de mandar o `Origin`.
  - **Limite honesto:** um programa malicioso rodando no próprio computador consegue pedir o token, assim como consegue ler o `.env`. Contra isso, a defesa é a própria chave: sem saque e, de preferência, com IP restrito.
- **Lista fechada de endpoints:** o cliente de escrita só aceita os caminhos de ordem Spot do plano. Qualquer outro caminho (`/sapi/*/withdraw`, transferências, margem, futuros) é recusado no próprio código, mesmo que alguém tente chamá-lo.
- **Validação de entrada** igual à das rotas atuais: `symbol` existente no `exchangeInfo`, `side`/`type` num conjunto fechado, números positivos e finitos.

### 4. Guarda do modo de negociação no server

- O estado "negociável" vive **no server**, não só na página. Com o modo desligado, as rotas de escrita respondem **403** antes de qualquer chamada à Binance. Esconder a boleta não basta.
- **Decidido:** o server sempre **sobe em "Somente leitura"**, e ativar o modo é um gesto consciente a cada sessão. Nem o server nem a página lembram a escolha.

### 5. Idempotência e reenvio

- O app gera o `newClientOrderId` (prefixo próprio, por exemplo `app-`, + aleatório). Isso serve para identificar as ordens feitas pelo app e para evitar duplicatas: a Binance recusa um segundo envio com o mesmo ID enquanto a primeira ordem estiver aberta.
- **Nunca reenviar uma ordem às cegas.** O `signedGetWith` atual tenta de novo após 429 e após erro de relógio (`-1021`). Nesses dois casos a ordem foi recusada, então tentar de novo é seguro. Já em **timeout, queda de rede ou erro 5xx**, o resultado é desconhecido: antes de qualquer nova tentativa, consultar a ordem por `origClientOrderId` (`GET /api/v3/order`).
- Botão de envio desabilitado enquanto a requisição está em andamento (evita clique duplo).

### 6. Confirmação e travas na interface

- **Resumo antes de enviar:** par, lado, tipo, quantidade, preço, valor total em USDT, % do saldo disponível e distância do preço atual.
- **Alertas:**
  - preço limite muito longe do preço atual (por exemplo, compra limite *acima* do preço, que executa na hora);
  - ordem a mercado com valor alto;
  - venda abaixo do preço médio (prejuízo realizado).
- **Opcional:** valor máximo por ordem configurável.
- **Erros da Binance traduzidos para PT-BR**, por exemplo `-2010` (saldo insuficiente / ordem rejeitada), `-1013` (filtro: preço, quantidade ou valor mínimo) e `-2015` (chave, IP ou permissão inválidos).

### 7. Testnet primeiro

- `BASE_URL` configurável (hoje é constante em `server/config.js`), com chaves separadas para a testnet.
- Faixa visível **"TESTNET"** no topo sempre que o app estiver apontado para ela, para nunca confundir os ambientes.
- Todas as fases são verificadas na testnet antes de qualquer ordem real.

### 8. Registro local (opcional)

- Um log local das ordens enviadas pelo app (hora, parâmetros, resposta), fora do git, ajuda a auditar se algo der errado. A decidir.

## Modo de negociação (interruptor)

- **Interruptor no topo do app** (no `Topbar`, perto do "Ao vivo"): **Somente leitura** ⇄ **Negociável**.
- **Somente leitura:** o app funciona exatamente como hoje. Sem boleta e sem botões de cancelar. As rotas de escrita respondem 403 (ver [Guarda no server](#4-guarda-do-modo-de-negociação-no-server)).
- **Negociável:** aparecem a boleta e os botões de cancelar nas tabelas de ordens abertas. Um indicador visual forte (cor do topo ou faixa) mostra que o modo está ligado.
- **O interruptor só fica disponível se a chave configurada puder negociar** (checado via `apiRestrictions`). Se não puder, ele aparece desabilitado com a explicação.
- Ligar o modo pede confirmação. Desligar é imediato.
- Evento novo em `public/core/events.js` (ex.: `TRADING_MODE_CHANGED`) e registro em [eventos-e-estado.md](../referencia/eventos-e-estado.md). Se a escolha for lembrada no navegador, a chave vai para [armazenamento-local.md](../referencia/armazenamento-local.md).

## Boleta de compra e venda (flutuante)

- **Barra flutuante fixa na margem inferior da tela**, com `position: sticky; bottom: 0`. Fica sempre visível enquanto se rola a página, mas sem esconder o fim do conteúdo.
  - Cuidado na implementação: `sticky` gruda em relação ao contêiner que rola, e só enquanto o elemento pai estiver na tela. A boleta deve ser o último filho do contêiner principal que rola. Se isso não funcionar com o layout de abas, a alternativa é `position: fixed` com um `padding-bottom` no conteúdo do tamanho da boleta, para ela não cobrir as tabelas.
  - Só aparece no modo **Negociável**. Pode ser recolhida para uma faixa fina.
- **Campos:**
  - par: vem da moeda selecionada no gráfico, com troca rápida;
  - **Comprar / Vender**;
  - tipo: Limite, Mercado, Stop-limite e Limite-maker no início; OCO numa fase posterior;
  - preço;
  - quantidade **ou** valor em USDT (um calcula o outro);
  - atalhos de 25/50/75/100% do saldo disponível;
  - resumo e botão de enviar.
- **Integração com o gráfico de preço:** clicar no gráfico (ou numa linha de preço médio) preenche o preço da boleta. As ordens abertas já aparecem no gráfico (`chart/overlays.js`). Arrastar a linha de uma ordem para alterá-la: feito em 18/12/2026, via `cancelReplace`.
- **Cancelar:** botão de cancelar em cada ordem aberta (aba Ordens Abertas, `OrdersPanel`, e a aba abaixo do gráfico), com confirmação.
- **Depois de executar:** recarregar as ordens abertas e o saldo e invalidar o cache incremental de `myTrades` do par, para o preço médio e o P&L refletirem a nova compra ou venda.

## Bônus: *user data stream*

Com escrita liberada, o motivo para não usar o *user data stream* deixa de existir ([decisoes.md](../decisoes.md)). Ele empurra os eventos da conta na hora:

- `executionReport`: ordem criada, preenchida (parcial ou total), cancelada ou expirada;
- `outboundAccountPosition`: saldos alterados.

Ganhos:

- substitui o *polling* de `/account` e `/openOrders` da fase F4 do [tempo-real.md](tempo-real.md);
- a ordem executada aparece na hora na tabela, no gráfico e no P&L, o que é importante com a boleta;
- gasta menos peso da API.

Confirmado na N0: o modelo antigo (*listenKey* via `POST /api/v3/userDataStream`) foi retirado em 20/02/2026. O caminho é a **WebSocket API**, com `userDataStream.subscribe.signature`. A conexão continua passando por `createStreamClient` (`server/stream/streamClient.js`), como os streams públicos.

## Fases propostas

| Fase | Conteúdo | Ambiente |
|---|---|---|
| **N0** ✅ | Revisar este plano com os fatos atualizados da API e decidir as pendências (10/12/2026) | — |
| **N1** ✅ | Infraestrutura no server: lista fechada de endpoints, ambiente configurável (testnet), estado do modo de negociação, token de sessão, checagem de `Host`, leitura dos cabeçalhos de contagem de ordens. Testes das funções puras (10/12/2026). **Mudança em relação ao plano:** em vez de um `signedRequest` em `binance/client.js`, um cliente **separado** (`server/trading/client.js`), para o cliente da conta principal continuar só GET e a escrita ter uma porta só. Assinatura Ed25519/RSA além de HMAC | Testnet |
| **N2** ✅ | Boleta sticky + interruptor + validação pelos filtros (funções puras com testes) + `POST /api/v3/order/test`. Ainda **sem envio real** (10/12/2026). Interface verificada em navegador com o server real (modo Somente leitura) e com `/trading/*` simulado (boleta). Falta o teste contra a testnet de verdade, que depende de a pessoa criar a chave. Clicar no gráfico para preencher o preço ficou para a N7 | Testnet |
| **N3** ✅ | Envio de ordens Limite, Mercado, Stop-limite e Limite-maker, com confirmação, idempotência e erros traduzidos (11/12/2026). Verificado na testnet pela rota e pela interface: limite aberta, mercado executada, só-maker recusada, ID duplicado recusado. **Não verificado:** a consulta depois de um resultado desconhecido (5xx/timeout), porque não dá para provocar na testnet. **Extra:** o aviso "executa na hora" passou a usar as melhores ofertas do livro (`bookTicker`), em vez do último preço | Testnet |
| **N4** ✅ | Cancelar ordens (uma e todas do par), com lista própria das ordens abertas da conta de negociação na boleta (11/12/2026). **Junto, endurecimento pedido pela pessoa** ("se algo sair do padrão, é melhor dar erro"): revalidação no server, limite por ordem (`TRADING_MAX_ORDER_USDT`), uma escrita por vez, resposta conferida, trava após resultado desconhecido, cancelamento conferido. Cliente e serviço passaram a receber as dependências e ganharam testes contra uma Binance falsa. Verificado na testnet pela rota e pela interface | Testnet |
| **N5** ✅ | *User data stream* da **conta de negociação** pela WebSocket API (11/12/2026). Formato confirmado numa sonda na testnet. Eventos repassados à página por SSE; **só disparam releituras**. Indicador "conta ao vivo" e atividade na boleta. **Mudança em relação ao plano:** a conta principal (Acumulação) **continua com o *polling***, porque a chave dela é só leitura e ela não negocia; o *stream* é da conta que negocia (testnet agora, subconta de Trade na N6). Verificado na testnet: ordem criada, executada e cancelada por fora da página aparecem sozinhas | Testnet |
| **N6** ✅ | Produção na **subconta de Trade** (11/12/2026). **Decisões da pessoa:** liberar **só pela boleta**, porque a chave de negociação já é separada e a visão completa da Trade (P&L, histórico) fica no [plano de subcontas](subcontas.md); subconta com **e-mail virtual**. **Feito:** `TRADING_ENV=real`, limite por ordem obrigatório, conferência das permissões da chave (só leitura + trading Spot; qualquer outra = recusa) e de que a conta não é a principal (`uid`), ao ligar o modo e antes de cada ordem; selo e interruptor vermelhos. Subconta e chave criadas pela pessoa, e os 4 pontos não documentados confirmados ao vivo (ver [negociacao.md](../funcionalidades/negociacao.md#conta-real-subconta-de-trade)). A conta real usa grupos de negociação, o que levou à regra de `permissionSets`. Verificado na conta real: modo liga, boleta, tempo real "ao vivo"; ordem de teste recusada pelo app por saldo zero. Primeiras ordens reais criadas e canceladas pela pessoa, inclusive com "Cancelar todas". **Falta conferir:** P&L e preço médio da Trade depois da primeira compra executada | Real |
| Revisão | 9 rodadas de revisão de código da branch inteira (11–12/12/2026), com ~50 correções e testes (550 no total). As últimas rodadas acharam casos cada vez mais raros. A última rodada de correções foi conferida só pelo diff, sem nova revisão completa (decisão da pessoa, pelo custo) |
| **N7** (parcial) | **Feito em 12/12/2026:** compra limite com TP/SL (OPO/OPOCO) e taxa estimada. **Feito em 18/12/2026:** alterar a ordem pela linha do gráfico (`cancelReplace`). **Falta:** conferir o TP/SL na testnet, OCO avulso (proteger uma moeda que já se tem), `amend/keepPriority`, log local | Real |

Cada fase entra com docs atualizados no mesmo commit (regra 9 do AGENTS.md). Na fase que criar a funcionalidade, este plano vira o doc `docs/funcionalidades/negociacao.md` e ganha linha na tabela do AGENTS.md.

## Ordem recomendada entre este plano e o de subcontas

**Recomendação: este plano (negociação) primeiro, até a testnet, e o mínimo das subcontas antes de ligar ordens reais.**

- As fases N0–N5 não dependem de subconta nenhuma: rodam na testnet, com chave própria. É ali que estão o grosso do trabalho e todo o risco técnico.
- Mas a decisão é negociar na **subconta de Trade**, e não na conta principal (Acumulação). Hoje o app usa **uma chave só** (`server/config.js`). Se você trocar a chave pela da Trade, perde a visão da Acumulação. Por isso, antes da N6 (ordens reais), entra o mínimo do [plano de subcontas](subcontas.md):
  - criar a subconta de Trade no site (sem código);
  - **perfis de chave** com seletor de conta no app (código, ainda só leitura).
- Fazer as subcontas primeiro também funcionaria, mas atrasaria a parte que mais precisa de tempo de teste.

## Pendências a confirmar antes de implementar

- [x] Chaves Ed25519/RSA geradas por você podem negociar sem IP restrito? **Sim, pela FAQ** (inferido do texto: a chave gerada por você é a alternativa à restrição de IP). Confirmar na prática ao criar a chave real (N6).
- [ ] O que `POST /api/v3/order/test` valida (filtros? saldo?) e o peso dele. A página da documentação corta antes da seção. Verificar na testnet (N2).
- [x] Caminhos e parâmetros de OTO, OTOCO, OPO e OPOCO: `POST /api/v3/orderList/{oto,otoco,opo,opoco}`, conferidos na documentação em 12/12/2026. O OCO atual é `orderList/oco`.
- [x] Limites e cabeçalhos de contagem: ver [Fatos confirmados na N0](#fatos-confirmados-na-n0-10122026).
- [x] Caminho vigente do *user data stream*: WebSocket API (`userDataStream.subscribe.signature`). O *listenKey* foi retirado.
- [x] Lembrar ou não o modo "Negociável" entre sessões: **não**. O server sempre sobe em "Somente leitura" (decisão da pessoa: desativado por padrão).

## Fontes (consultadas em 10/12/2026)

- [Binance Dev — Spot trading endpoints](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/trading-endpoints)
- [Binance Dev — Filters](https://developers.binance.com/docs/binance-spot-api-docs/filters)
- [Binance Dev — General REST API info](https://developers.binance.com/docs/binance-spot-api-docs/rest-api/spot-account-trade)
- [Binance — Updates to API Key Permission Rules](https://www.binance.com/en/support/announcement/11e4c2f44e7a47b9b5fc0e479c0b256f)
- [Binance FAQ — API keys e restrição de IP](https://www.binance.com/en-GB/support/faq/360002502072)
- [Binance Academy — What Are API Keys and Security Types?](https://www.binance.com/en/academy/articles/what-are-api-keys-and-security-types)
- [Binance — Sub-Account FAQ](https://www.binance.com/en/support/faq/binance-sub-account-functions-and-frequently-asked-questions-360020632811) (limites de ordens por conta)

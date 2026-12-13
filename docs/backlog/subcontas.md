# Plano: subcontas de Acumulação e Trade

> **Situação (dezembro de 2026):** a negociação real na subconta de Trade está em uso (N6 da negociação), e a **visão da Trade no dashboard** foi implementada em 11/12/2026: [funcionalidades/contas.md](../funcionalidades/contas.md). Antes: só planejado. Nada foi implementado. Será retomado **depois** do [plano de negociação](negociacao-spot.md), exceto o mínimo que a fase N6 dele exige (ver [Ordem](#ordem-em-relação-ao-plano-de-negociação)). Os fatos abaixo foram levantados em 10/12/2026 e **exigem uma nova investigação** antes da implementação: regras de subconta, limites e endpoints mudam.

Plano de separar o dinheiro em duas carteiras Spot independentes, cada uma com sua interface e seus próprios valores no app, do jeito que a Binance separa Spot e Futuros.

## Decisões já tomadas (com a pessoa)

| Decisão | Escolha | Por quê |
|---|---|---|
| Conta de **Acumulação** | A **conta principal (atual)** | Mantém todo o histórico de trades, e com ele o preço médio e o P&L atuais |
| Conta de **Trade** | Uma **subconta Spot nova** | Isola o dinheiro de operação. É nela que a [negociação](negociacao-spot.md) vai rodar |
| E-mail da subconta de Trade | **Virtual** (11/12/2026) | Sem login próprio; operada por API. A visão da carteira dela no app usa a **chave de API da subconta**, que não depende de login no site |
| Ordem dos trabalhos | Negociação real **só pela boleta** primeiro (N6); a visão completa da Trade no app (seletor de conta, P&L, histórico) vem neste plano, depois (11/12/2026) | A chave de negociação já é separada da de leitura: a principal nunca é trocada |
| Preço médio da subconta | **Opção (c):** a subconta de Trade começa só com **USDT** e só compra lá dentro | O histórico dela já nasce completo, então o custo médio funciona sem adaptação. Ver [Custo médio](#o-problema-do-custo-médio-e-a-escolha) |

## Como funcionam as subcontas na Binance (levantado em 10/12/2026)

Fonte: FAQ oficial de subcontas, atualizada em 20/11/2026.

- **Quem pode:** qualquer usuário com **identidade verificada e 2FA**. Não precisa de VIP. Contas VIP 1+ recebem subcontas criadas automaticamente.
- **Limite:** pessoa física comum tem até **5 subcontas** (o plano usa 1). VIP 3+ têm mais.
- **Criação:**
  - pelo site: ativar a função e depois Sub Accounts → Account Management → Create Sub Account;
  - por API: `POST /sapi/v1/sub-account/virtualSubAccount` (pede chave com trading). Para uma subconta só, o site é mais simples.
- **E-mail:**
  - com **e-mail real** (ainda não usado na Binance), a subconta tem login próprio;
  - com **e-mail virtual**, ela não tem login e só é operada pela conta principal via API.
- **Carteiras:** cada subconta tem Spot, Funding, Margem, Futuros e Earn **próprios**, com saldo e histórico separados.
- **Chave de API:** cada subconta pode ter até 30 chaves, criadas pela conta principal (aba API Management das subcontas). A restrição de IP também pode ser configurada nelas.
- **Transferências** entre a conta principal e a subconta: **instantâneas e sem taxa** (botão Transfer no site, ou `POST /sapi/v1/sub-account/universalTransfer` via API).
- **Restrições:**
  - **saque e transferência para terceiros só saem da conta principal**, o que é bom para a segurança da subconta de Trade;
  - fechar uma subconta é irreversível e exige que ela esteja sem saldo, sem ordens e sem chaves.
- **Taxas:** o volume da subconta soma no nível VIP da conta principal, e os descontos são compartilhados.
- **Limites de ordens:** separados por conta. Para Spot, 100 ordens a cada 10 s e 200.000 por dia.

## Como ficaria no app

### Perfis de chave (a peça central)

> **Como ficou (11/12/2026):** em vez de uma lista de perfis no `.env`, a Trade é lida com a **chave de negociação** (que tem leitura), e cada requisição roda num **escopo de conta** (`?account=main|trade`, `AsyncLocalStorage`). Caches, trades, fotos de saldos/posições e o tempo real são separados por conta. Ver [contas.md](../funcionalidades/contas.md). O texto abaixo é o plano original.

- Hoje `server/config.js` guarda **uma** chave (`credentials`). Vira uma **lista de perfis**, por exemplo `acumulacao` e `trade`, cada um com nome, chave e secret no `.env` (nomes de variáveis a definir; `.env.example` atualizado).
- **Configurações** (`SettingsModal`, `apiKeySettings.js`): cadastrar e testar a chave de cada perfil, com os mesmos avisos de permissão.
  - Na **Acumulação**: chave **só leitura**. Alerta se puder negociar.
  - Na **Trade**: leitura + trading Spot, sem saque, com IP restrito ([negociacao-spot.md → A chave de API](negociacao-spot.md#2-a-chave-de-api)).
- **Caches separados por perfil:** os caches do server com dados da conta (`/account`, ordens, posições, e principalmente o **cache incremental de `myTrades`** em `server/binance/account.js`) precisam ter a conta na chave. Senão, uma conta mostra dados da outra. Os dados de mercado (cotações, velas, futuros) continuam compartilhados.
- **Tempo real:** o *polling* da conta (ou o *user data stream*, se a negociação já tiver chegado lá) roda para a conta selecionada. Ou para as duas, se o total consolidado for mostrado.

### Interface

- **Seletor de conta no topo:** Acumulação / Trade, no estilo da troca Spot × Futuros da Binance. Troca saldos, cards, P&L, ordens e gráfico (linhas de preço médio e ordens da conta escolhida).
- **Cada conta com sua cara:**
  - **Acumulação:** a interface de hoje. Sem boleta, mesmo com o modo "Negociável" ligado: na conta real, um aviso ocupa o lugar dela (13/12/2026), até a [negociação ser ativada](#quando-ativar-a-negociação-na-acumulação).
  - **Trade:** a interface de hoje + boleta e cancelamento quando o modo "Negociável" estiver ligado.
- **Visão consolidada (opcional):** total das duas contas somado nos cards do topo. A decidir.
- A conta selecionada é lembrada no navegador (chave nova em [armazenamento-local.md](../referencia/armazenamento-local.md)), e há um evento novo (ex.: `ACCOUNT_CHANGED`) em [eventos-e-estado.md](../referencia/eventos-e-estado.md).

### Transferências

- **No início, pelo site da Binance.** Transferir pelo app (`universalTransfer`) é outra operação de escrita, que pede a permissão "transferência universal" na chave da **conta principal**, que é justamente a que deve ficar só leitura. Fica fora até haver motivo forte.

### Ver tudo com a chave da conta principal?

A conta principal consegue consultar as subcontas via `/sapi/*/sub-account/*` (lista, saldos). Mas, até onde foi visto, essas consultas **não trazem o histórico de trades** de cada subconta, que é o que o custo médio usa. Por isso o plano é **uma chave por conta**. A rever na nova investigação.

## O problema do custo médio, e a escolha

O preço médio e o P&L (`server/services/positions.js` e `server/services/tradeHistory.js`) saem do **histórico de trades da conta**. Uma moeda que chega por **transferência** não tem nenhuma compra registrada naquela conta, e o custo médio dela fica indefinido.

Opções avaliadas:

- **(a) Levar o custo junto:** ao transferir, guardar localmente o custo médio que a moeda tinha na conta de origem e usá-lo como "compra de abertura" na conta de destino. Funciona, mas exige um registro local de transferências e cuidado com transferências parciais e de volta.
- **(b) Começar as subcontas com USDT:** comprar só lá dentro, com histórico limpo desde o primeiro trade.
- **(c) Conta principal = Acumulação, com o histórico atual; subconta = Trade, financiada com USDT.** ✅ **Escolhida.** É a (b) aplicada só à conta nova. A Acumulação não muda nada, e a Trade nasce com histórico completo.

Cuidados que continuam valendo com a (c):

- Transferir **USDT** da Acumulação para a Trade não afeta preço médio (USDT é a moeda de cotação). A Acumulação só registra uma saída de saldo.
- Se um dia uma **moeda** (não USDT) for transferida entre as contas, por exemplo um lucro da Trade levado para a Acumulação, o problema volta para aquela moeda. A Acumulação ficaria com saldo maior que o histórico explica. Nesse caso, reavaliar a opção (a), ou converter em USDT antes de transferir.

## Ordem em relação ao plano de negociação

- O plano geral é retomar as subcontas **depois** da [negociação](negociacao-spot.md).
- A exceção é o mínimo que a fase **N6** (ordens reais) exige, porque as ordens reais vão rodar na subconta de Trade:
  1. criar a subconta de Trade no site e financiá-la com USDT (sem código);
  2. **perfis de chave + seletor de conta + caches por perfil** (código, ainda só leitura).
- O resto (visão consolidada, interfaces diferentes por conta, transferências pelo app) vem depois.

## Quando ativar a negociação na Acumulação

Registrado em 13/12/2026, a pedido da pessoa. Hoje o app só negocia na Trade. Vendo a Acumulação na conta real, um aviso ocupa o lugar da boleta e das ordens abertas. Ativar contraria a regra atual de nunca negociar na principal, então confirme a decisão com a pessoa antes de começar.

**Chave e server:**

- [ ] Criar uma chave de negociação **própria da principal** (leitura + trading Spot, sem saque nem transferência, IP restrito), em variáveis novas do `.env` e do `.env.example`. `BINANCE_API_KEY` continua só leitura.
- [ ] `server/trading/settings.js` e `client.js`: hoje há **uma** chave de negociação. Passar a ter uma por conta.
- [ ] `checkTradingAccount` (`guards.js`) e `getMainAccountUid` (`services/trading.js`) **recusam a principal de propósito**. Trocar por uma conferência por conta: o `uid` da chave tem de ser o da conta pedida. Nunca só remover.
- [ ] Rotas `/trading/*`: receber a conta de forma explícita e obrigatória, sem valor padrão (conta ausente ou desconhecida = erro).
- [ ] Separar por conta o que hoje é único: modo ligado, uma escrita por vez, trava de ordem com resultado desconhecido, cache, limite por ordem (`TRADING_MAX_ORDER_USDT`) e *user data stream*.

**Página:**

- [ ] A boleta, as ordens abertas e os eventos seguem `viewAccount()`. A confirmação mostra o **nome da conta**, para não enviar na errada.
- [ ] Remover o aviso: `tradingUnavailableFor` (`ticketText.js`) e seus usos em `OrderTicket.js`, `#ot-unavailable` (HTML) e `.is-unavailable` (CSS).

**Testes e docs:**

- [ ] Testes de que uma ordem pedida numa conta nunca sai pela chave da outra, e de que a trava de uma não afeta nem esconde a da outra.
- [ ] Atualizar [negociacao.md](../funcionalidades/negociacao.md), [contas.md](../funcionalidades/contas.md), [livro-de-ordens.md](../funcionalidades/livro-de-ordens.md), [api.md](../referencia/api.md), [configuracao-e-seguranca.md](../referencia/configuracao-e-seguranca.md) e a regra 3 do `AGENTS.md`.

## Nova investigação

Feita em 11/12/2026 (FAQ de subcontas atualizada em 20/11/2026):
- Confirmados: pessoa física comum pode ter 5 subcontas; transferência principal ⇄ subconta instantânea e sem taxa; **a subconta não saca** (só a principal); limites de ordens iguais aos da principal; *Symbol Whitelist* opcional por chave de subconta (até 30 pares).
- Não confirmados na documentação (a confirmar ao vivo na N6): chave Ed25519 numa subconta; trading sem IP restrito com ela; `apiRestrictions` com chave de subconta; `uid` próprio da subconta; histórico (`myTrades`/`allOrders`) só da subconta pela chave dela.

Lista original:

- [ ] Reconfirmar elegibilidade e limite de subcontas para pessoa física (FAQ oficial).
- [ ] Reconfirmar se a subconta tem carteira Spot própria com `myTrades`/`allOrders` próprios via a chave dela. A FAQ só diz isso de forma indireta.
- [ ] Ver se os endpoints `/sapi/*/sub-account/*` da conta principal permitem ler trades/ordens das subcontas (evitaria uma chave por conta).
- [ ] Regras de restrição de IP para chaves de subconta.
- [ ] Permissão e regras de `universalTransfer`, se um dia as transferências forem para o app.
- [ ] Escolher e-mail real × virtual para a subconta de Trade (com real há login próprio no site/app da Binance, o que ajuda a conferir as ordens).

## Fontes (consultadas em 10/12/2026)

- [Binance — Sub-Account Functions and FAQ](https://www.binance.com/en/support/faq/binance-sub-account-functions-and-frequently-asked-questions-360020632811)
- [Binance Dev — Create a Virtual Sub-account](https://developers.binance.com/docs/sub_account/account-management/Create-a-Virtual-Sub-account)
- [Binance Dev — Sub-account (índice da API)](https://developers.binance.com/docs/sub_account)

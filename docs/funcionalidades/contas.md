---
titulo: Conta exibida (Acumulação | Trade)
resumo: O dashboard inteiro (cards, saldos, P&L, ordens, executadas, gráfico, tempo real) mostra a conta principal (Acumulação) ou a subconta de Trade, escolhida no seletor do topo. Cada requisição roda no escopo da conta escolhida; dados de conta nunca se misturam e, fora de um escopo, são erro.
arquivos: [server/lib/accountScope.js, server/lib/accountCredentials.js, public/core/viewAccount.js]
rotas: [GET /accounts]
eventos: []
storage: [accountView]
---

# Conta exibida (Acumulação | Trade)

Primeira parte do [plano de subcontas](../backlog/subcontas.md). A negociação continua sempre na conta de negociação ([negociacao.md](negociacao.md)), qualquer que seja a conta exibida. Na conta real, a boleta só aparece vendo a **Trade**; vendo a Acumulação, há um aviso no lugar dela.

## O que faz

- **Seletor no topo e na barra do rodapé** (`.account-switch`, `Topbar.js`): **Acumulação** (conta principal) | **Trade** (subconta de Trade).
  - Trocar **recarrega a página**, porque os caches da página são de uma conta só.
  - A escolha fica em `localStorage` `accountView`.
  - Se a conta de destino tiver um layout do gráfico fixado, ele é aplicado na troca ([layouts](grafico-de-preco/templates.md#layout-fixado-na-conta)).
  - Vendo a Trade, o botão ativo fica âmbar e o `body` ganha a classe `view-trade`.
- **O app inteiro mostra a conta escolhida:** cards, faixa de ativos, Saldos e P&L, Gráficos de Distribuição, Ordens Abertas, Ordens Executadas, os históricos e marcadores do gráfico de preço e o tempo real (carteira e P&L ao vivo, aviso de conta mudada). Os dados de mercado (preços, velas, futuros, liquidações) são os mesmos para as duas.
- **Disponibilidade** (`GET /accounts`):
  - a **Trade** só existe com `TRADING_ENV=real` e a chave da subconta configurada (na testnet a carteira é fictícia);
  - a conta indisponível fica desabilitada, com o motivo no `title`;
  - se a conta escolhida estiver indisponível, o botão dela fica vermelho e os painéis mostram o erro do server (409 `ACCOUNT_UNAVAILABLE` com o motivo). Nada é trocado sozinho.
- **Configurações** (chave da Binance) continuam sendo da **conta principal**, qualquer que seja a conta exibida.
- **Boot:** vendo a principal sem a chave dela, as Configurações abrem e a carga para (como antes). Vendo a **Trade**, a carga não depende da chave da principal: o modal não abre sozinho, e os painéis mostram o que o server responder (409 com o motivo, se a Trade estiver indisponível).

## Como funciona

### Página

- `core/viewAccount.js`: `viewAccount()` lê a escolha (ausente = `main`; valor desconhecido guardado é descartado com aviso), `setViewAccount()` grava e recarrega, e `withAccountParam(url, conta)` acrescenta `?account=`. Conta desconhecida ou parâmetro repetido = erro.
- `api/binance.js` (`apiFetch`): **toda** chamada GET à API local leva `?account=<conta exibida>`. `core/live.js` faz o mesmo no `EventSource` de `/live`.
- As escritas (Configurações, Limpar cache, negociação) usam `fetch` direto e não dependem da conta exibida.

### Server

- `server/lib/accountScope.js`:
  - o *middleware* `accountScope` (`server/routes.js`) lê `?account=` com `parseAccount` (ausente = `main`; outro valor = **400**) e roda a requisição inteira com `withAccount`, usando `AsyncLocalStorage`, que vale também no código assíncrono disparado por ela;
  - `currentAccount()` **fora de um escopo é erro** (bug): nunca cai na principal por acaso;
  - `accountKey(chave)` prefixa caches com a conta (`main:account`, `trade:openOrders`…).
- `server/lib/accountCredentials.js` (puro): `readCredentialsFor` escolhe a chave de **leitura**.
  - `main`: a chave só leitura da principal (HMAC). Sem ela, ou com a *secret* fora do formato (editada à mão no `.env`), 401 `API_KEY_MISSING`, que abre as Configurações.
  - `trade`: a chave de negociação da subconta, que também lê (Ed25519). Indisponível, 409 `ACCOUNT_UNAVAILABLE` com o motivo (`tradeUnavailableReason`).
  - `accountsStatus` monta a resposta de `/accounts`.
- `binance/client.js`: `signedGet` usa a chave da conta do escopo e o assinante dela (HMAC hex ou Ed25519 base64, codificado na URL). Continua **só GET**.
- Separado por conta:
  - em `binance/account.js`: caches `account`, `openOrders`, `allOrders:*`, o cache incremental de trades (`"conta:SÍMBOLO"`) e a assinatura das ordens abertas;
  - em `services/`: `assetTrades:*` e `tradeHistory`, e as fotos de saldos (`wallet.js`) e de posições (`positions.js`).
- Tempo real (`services/live.js`):
  - cada página conectada tem a sua conta;
  - carteira e posições ao vivo, *polling* (com o seu `lastPollAt`) e o aviso `account` são por conta;
  - os pares acompanhados são a união das contas com página conectada.
- Ações que valem para a **principal** rodam explicitamente com `withAccount("main")`: troca da chave nas Configurações (descarta só os dados guardados da principal) e o `uid` da principal na conferência da conta real da negociação.
- "Limpar cache" expira os trades de **todas** as contas.

## Como verificar

- `npm test`:
  - `test/server/accountScope.test.js`: parâmetro, escopo que vale no código assíncrono e não vaza entre requisições simultâneas, erro fora de escopo, chave de cada conta, Trade indisponível com motivo, `/accounts`;
  - `test/public/viewAccount.test.js`: escolha guardada e `withAccountParam`.
- `GET /accounts` lista as duas contas. `GET /balances` mostra a principal. `GET /balances?account=trade` mostra só a subconta. `GET /balances?account=xyz` → 400.
- Na página:
  1. Com a Acumulação, os valores são os de sempre.
  2. Clique em **Trade**: a página recarrega, o botão fica âmbar e os cards mostram o saldo da subconta.
  3. Nas abas, as chamadas levam `account=trade`.
  4. Volte para **Acumulação**: os valores voltam.
  5. Com `TRADING_ENV=testnet`, o botão Trade fica desabilitado, com o motivo.

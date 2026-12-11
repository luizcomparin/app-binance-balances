---
titulo: Negociação Spot (modo Negociável, boleta e ordens)
resumo: Criar e cancelar ordens Spot pelo app, desligado por padrão (o app sobe em "Somente leitura"). Chave de negociação separada, por enquanto só na testnet, atrás de uma lista fechada de chamadas e de proteções nas rotas locais.
arquivos: [server/trading/signing.js, server/trading/guards.js, server/trading/settings.js, server/trading/client.js, server/trading/state.js, server/services/trading.js, public/core/trading.js, public/components/order-ticket/OrderTicket.html, public/components/order-ticket/OrderTicket.css, public/components/order-ticket/OrderTicket.js, public/components/order-ticket/orderFilters.js]
rotas: [GET /trading/status, POST /trading/mode, GET /trading/ticket/:asset, POST /trading/order/test, POST /trading/order]
eventos: [TRADING_MODE_CHANGED, CHART_ASSET_CHANGED]
storage: []
---

# Negociação Spot

> **Em andamento** (branch `negociacao-spot`). Plano, fases e progresso: [backlog/negociacao-spot.md](../backlog/negociacao-spot.md). Concluídas: N0 (fatos da API), N1 (infraestrutura no server), N2 (interruptor, boleta e ordem de teste) e N3 (envio de ordens, na testnet). Ordens **reais** ainda não são possíveis: só a **testnet** (`TRADING_ENV=testnet`) é aceita até a fase N6.

## O que faz

- O app **sempre sobe em "Somente leitura"**. A chave de leitura da conta principal (`BINANCE_API_KEY`) continua só leitura e nunca é usada para negociar.
- A negociação usa uma **chave separada** (`TRADING_*` no `.env`), hoje só da **testnet** da Binance (dinheiro fictício).
- Ligar o modo "Negociável" testa a chave na Binance e exige que ela possa negociar (`canTrade`). O estado fica só em memória: reiniciar o server volta para "Somente leitura".
- Com o modo ligado:
  - dados da boleta: filtros do par, último preço, melhores ofertas do livro e saldos da conta de negociação;
  - **ordem de teste** (`POST /api/v3/order/test`), que valida sem mandar ao livro e devolve as taxas;
  - **envio de ordens** (`POST /api/v3/order`) depois de uma confirmação na boleta.

## Página

### Interruptor "Somente leitura" ⇄ "Negociável" (`#trading-toggle`, `Topbar.js`)

- Fica no topo, antes do "Ao vivo". Ao abrir a página, mostra sempre **Somente leitura**, porque o server sobe assim.
- Fica **desabilitado** sem chave de negociação ou com erro de configuração. O `title` explica o motivo.
- Ligar pede confirmação (`confirm`) e chama `POST /trading/mode`, que testa a chave. Em caso de erro, aparece um `alert` com a mensagem. Desligar é imediato.
- Ligado, fica âmbar com o texto "Negociável (testnet)".
- `core/trading.js` guarda o status e o token da sessão (só em memória) e emite `TRADING_MODE_CHANGED`. Num 403, relê o status: o server pode ter reiniciado, o que gera token novo e volta o modo a Somente leitura.

### Boleta (`#order-ticket`, `components/order-ticket/`)

- **Barra fixa na margem inferior** (`position: sticky; bottom: 0`). É o último slot de `.app` em `AppShell.html`, então gruda no fundo da janela durante a rolagem e não cobre o fim da página. Só aparece com o modo ligado. Pode ser recolhida (▾/▴).
- **Acompanha a moeda do gráfico de preço:** `openPriceChart` emite `CHART_ASSET_CHANGED`, e `getChartAsset()` dá a moeda inicial. Busca `GET /trading/ticket/<MOEDA>` (par `MOEDA/USDT` no ambiente de negociação). Mostra o selo do ambiente (**TESTNET**), o último preço e o saldo disponível da conta de negociação.
- **Campos:**
  - Comprar/Vender;
  - tipo: Limite, Mercado, Stop-limite e Limite (só maker);
  - disparo (só no stop-limite) e preço (escondido a mercado);
  - Quantidade e Total (USDT), ligados entre si: o último editado manda no outro;
  - atalhos 25/50/75/100% do saldo (compra: do USDT; venda: da moeda).
  - Aceita vírgula decimal.
- **Validação local** (`orderFilters.js`, puro):
  - `parseFilters` lê os filtros do `exchangeInfo`;
  - `floorToStep` arredonda para baixo ao passo do par (preço ao `tickSize`, quantidade ao `stepSize`);
  - `validateOrder` aponta **erros** (mínimos e máximos de preço, quantidade e valor, saldo, só-maker que executaria na hora, disparo faltando) e **avisos** (compra acima ou venda abaixo do preço atual, preço a mais de 10% do atual, fora da faixa da média recente do `PERCENT_PRICE_BY_SIDE`, stop que dispara na hora).
- **Resumo** ao vivo: "Comprar 0,00123 BTC a 49.000,12 USDT (limite) ≈ 60,27 USDT (6,0% do saldo em USDT)".
- **"Executa na hora":** a validação compara com as **melhores ofertas do livro** (`bestBid`/`bestAsk`; sem elas, com o último preço).
  - Compra no preço da melhor oferta de venda ou acima, ou venda no da melhor de compra ou abaixo → aviso "executa na hora, como taker". Numa ordem só-maker, isso é erro.
  - Comprar exatamente no último preço normalmente **não** cruza o livro.
  - O cabeçalho mostra "livro <bid> / <ask>".
- **Ordem grande:** aviso quando a ordem usa mais de 50% do saldo disponível (`LARGE_SHARE`).
- **Validar:** ordem de teste (`POST /trading/order/test`). Mostra a aceitação e a taxa padrão (maker/taker), ou o erro traduzido. **Nada vai para o livro.**
- **Comprar/Vender <MOEDA>** (verde/vermelho; Enter no formulário também) abre a **confirmação** dentro da boleta.
  - A confirmação mostra o ambiente, o resumo exato e os avisos, com "Confirmar compra/venda" e "Voltar".
  - **Qualquer mudança nos campos fecha a confirmação**, que vale só para a ordem que mostrava (`ticket.pending`).
- **Confirmar:**
  1. Gera um `clientOrderId` novo (`app-` + 16 caracteres aleatórios) e chama `POST /trading/order`, com os botões travados até a resposta.
  2. Em sucesso, mostra o status ("Compra aberta no livro: 0,002 BTC. ID …" ou "Venda executada: … a preço médio … USDT"), limpa quantidade e total (evita reenviar sem querer) e recarrega os saldos.
  3. Em resultado desconhecido, mostra o identificador e pede para conferir antes de tentar de novo.
- As ordens da testnet **não** aparecem nas tabelas do app, que mostram a conta principal (chave de leitura). A lista e o cancelamento delas ficam na N4.
- As mensagens usam `textContent`, porque o texto pode vir da Binance.

## Configuração (`.env`)

| Variável | Uso |
|---|---|
| `TRADING_ENV` | `testnet` (padrão). `real` é recusado até a fase N6 (`parseTradingEnv`) |
| `TRADING_API_KEY` | API Key da chave de negociação |
| `TRADING_PRIVATE_KEY_PATH` | Caminho do `.pem` da chave **privada** Ed25519 (recomendada) ou RSA. Guarde fora do projeto. `*.pem` está no `.gitignore` |
| `TRADING_API_SECRET` | Alternativa: secret de uma chave HMAC (descontinuada pela Binance) |

A configuração é lida uma vez (`getTradingContext`, `server/trading/settings.js`). Para trocar, edite o `.env` e reinicie o server (em `npm run dev` o nodemon reinicia sozinho).

**Criar a chave da testnet:** entre em `https://testnet.binance.vision` com o GitHub. Gere um par Ed25519 (por exemplo, `openssl genpkey -algorithm ed25519 -out trading-testnet.pem` e `openssl pkey -in trading-testnet.pem -pubout`), cadastre a chave **pública** lá e ligue a permissão de trading. Depois coloque a API Key e o caminho do `.pem` privado no `.env`.

## Server

### Camadas

- `trading/signing.js` (puro): `createSigner` deduz o tipo pelo segredo (PEM = Ed25519/RSA com assinatura base64; texto = HMAC hex). `buildSignedQuery` monta a query e codifica a assinatura.
- `trading/guards.js` (puro): as regras de segurança.
  - `parseTradingEnv`;
  - `isAllowedCall`: a **lista fechada** de chamadas à Binance;
  - `isAllowedHost` / `isAllowedOrigin` / `tokensMatch`;
  - `classifyFailure`: recusada × resultado desconhecido;
  - `binanceErrorMessage`: erros em PT-BR;
  - `normalizeOrderInput`: formato da ordem, `newClientOrderId` com prefixo `app-` e `newOrderRespType=FULL`.
- `trading/settings.js`: contexto lido do `.env` (ambiente, URL base, chave, assinante, erro de configuração).
- `trading/client.js`: `tradingRequest(method, path, params, { signed })`, a **única porta de escrita** do app na Binance. Separado de `binance/client.js`, que continua só com GET.
  - Peso por minuto lido dos cabeçalhos. Perto do limite, ou depois de um 429/418, **recusa** em vez de esperar: ordem não fica em fila.
  - Guarda os cabeçalhos `X-MBX-ORDER-COUNT-*` (`lastOrderCounts`).
  - Timeout de 15 s e relógio sincronizado com o ambiente (`/api/v3/time`).
  - **Só repete** uma chamada depois de `-1021` (relógio), quando a Binance com certeza recusou.
  - Em 5xx, `-1007` ou falta de resposta numa escrita, o erro sai com `kind: "unknown"`: não dá para saber se a ordem foi aceita, e ela tem de ser consultada antes de tentar de novo.
- `trading/state.js`: `isTradingEnabled` (em memória, começa `false`) e `SESSION_TOKEN` (aleatório a cada vez que o server sobe).
- `services/trading.js`:
  - `tradingStatus`, `setTradingMode` e `requireTradingEnabled`;
  - `buildTicketContext`: `exchangeInfo` do par em cache por 10 min, último preço, `bookTicker` (melhores ofertas) e saldos;
  - `testOrder`;
  - `placeOrder`: exige o `clientOrderId` vindo da página. **Nunca reenvia.** Se o resultado for desconhecido (`kind: "unknown"`), consulta a ordem por `origClientOrderId` (até 3 vezes, com 1 s entre elas). Se encontrar, responde `reconciled: true`. Se não, devolve erro "provavelmente não foi criada; confira antes de tentar de novo".

### Proteções das rotas (`server/routes.js`)

| Middleware | O que barra |
|---|---|
| `localDashboardOnly` | `Host` que não seja `localhost`/`127.0.0.1`/`[::1]` na porta do app (*DNS rebinding*) e `Origin` de outro site |
| `tradingToken` | Falta do token da sessão no cabeçalho `X-App-Token`. A página lê o token em `GET /trading/status`, e outro site não consegue ler essa resposta (CORS) |
| `jsonBody` | Corpo que não seja JSON, o que força a pré-checagem de CORS no navegador |
| `requireTradingEnabled` (no serviço) | Qualquer operação de negociação com o modo desligado (403) |

Os erros saem como `{ error, kind, code, clientOrderId }`, com `kind` = `local` | `rejected` | `unknown`. O `-2010` (ordem rejeitada) é traduzido pelo motivo que a Binance informa: saldo insuficiente, só-maker que executaria, ordem duplicada (mesmo `clientOrderId` de uma ordem aberta), mercado fechado ou disparo imediato.

**Limite honesto:** um programa malicioso rodando no próprio computador consegue pedir o token, assim como consegue ler o `.env`. Contra isso, a defesa é a chave: sem permissão de saque e, de preferência, com IP restrito.

## Como verificar

- `npm test`: `test/server/tradingSigning.test.js` (vetor HMAC da documentação da Binance, Ed25519 e RSA) e `test/server/tradingGuards.test.js`.
- Sem chave de negociação: `GET /trading/status` mostra `configured: false, enabled: false`. `POST /trading/mode` sem token, com `Host` falso ou com `Origin` de outro site → 403. Com token → 409 "Chave de negociação não configurada". O resto do app funciona como antes.
- `test/public/orderFilters.test.js`: passos, filtros, saldo e avisos da boleta.
- Página **sem** chave de negociação: o interruptor mostra "Somente leitura" desabilitado, com o motivo no `title`. A boleta não aparece, e o resto do app funciona como antes.
- Página **com** a chave da testnet no `.env`:
  1. Ligue o interruptor (confirmação) e veja a boleta embaixo, com TESTNET, o par do gráfico, o preço e os saldos da testnet.
  2. Preencha uma compra limite e confira o arredondamento, o total e o resumo.
  3. Clique em **Validar** e espere "A Binance aceitou a ordem de teste".
  3b. Clique em **Comprar BTC**, confira a confirmação, mude a quantidade (a confirmação fecha), envie de novo e confirme: "Compra aberta no livro" para um limite abaixo do livro, e saldo em USDT reduzido. Uma venda a mercado pequena deve mostrar "Venda executada … a preço médio".
  4. Teste valor abaixo do mínimo, saldo insuficiente e só-maker cruzando o preço.
  5. Troque a moeda no gráfico (a boleta acompanha), role a página (a boleta continua no fundo) e desligue (ela some).
- Reinicie o server com a boleta aberta: a próxima ação dá 403, e a página volta a Somente leitura.

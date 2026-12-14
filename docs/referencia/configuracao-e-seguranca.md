---
titulo: Configuração e segurança
resumo: Variáveis do .env, como as chaves são lidas, trocadas e gravadas, e as proteções do server local.
arquivos: [server/config.js, server.js, .env.example, .gitignore]
rotas: [POST /settings/api-key, POST /settings/coinalyze-key]
eventos: []
storage: []
---

# Configuração e segurança

## `.env`

O arquivo é lido por `process.loadEnvFile(ENV_PATH)` na **raiz do projeto** (ao lado do `server.js`, resolvido a partir de `server/config.js`), então o server funciona iniciado de qualquer pasta. A gravação das chaves usa o mesmo caminho. Se o arquivo não existir, o server mostra onde ele deveria estar e como criá-lo (copiar o `.env.example`) e sai com código 1.

| Variável | Obrigatória | Uso |
|---|---|---|
| `PORT` | **sim** (1–65535, senão `process.exit(1)`) | Porta do Express. Também entra na lista do CORS e do `sameOriginJson` |
| `BINANCE_API_KEY` / `BINANCE_API_SECRET` | não (sem elas, a página abre as Configurações) | Endpoints assinados. Formato `/^[A-Za-z0-9]{16,128}$/` |
| `COINALYZE_API_KEY` | não | Painel de liquidações reais. Formato `/^[A-Za-z0-9-]{16,128}$/` |
| `TRADING_ENV`, `TRADING_API_KEY`, `TRADING_PRIVATE_KEY_PATH` / `TRADING_API_SECRET`, `TRADING_MAX_ORDER_USDT` | não | Chave **separada** de negociação, hoje só na testnet. Lida uma vez ao subir. Ver [negociacao.md](../funcionalidades/negociacao.md#configuração-env) |
| `ALERTS_FILE` | não | Outro arquivo para os [alertas](../funcionalidades/grafico-de-preco/alertas.md) (padrão: `data/alerts.json`). Para testes |

**Agentes: não leiam nem exibam o `.env`.** Ele tem as chaves reais da conta.

## Ciclo de vida das chaves

1. Ao subir, `config.js` lê as chaves do `process.env` e as guarda em memória (`credentials`, `coinalyzeKey`).
2. Ao trocar pelo dashboard (ver [configuracoes](../funcionalidades/configuracoes.md)):
   - a chave nova é **testada** na API;
   - `setCredentials`/`setCoinalyzeKey` troca a chave em memória, valendo na hora;
   - `clearCache()` (e, para a Binance, `clearTradesCache()`) descarta os dados da conta anterior;
   - a resposta HTTP é enviada;
   - `res.on("finish")` grava a chave no `.env` com `saveEnvVars`, que preserva as outras linhas e o EOL. Em `npm run dev`, o nodemon reinicia o server ao ver o `.env` mudar, e por isso a gravação fica para depois da resposta.
3. Os padrões de formato também impedem quebras de linha que corromperiam o `.env`.

## Proteções

- **Somente leitura por padrão:** a chave da conta principal (`BINANCE_API_*`) só faz GET, e ao salvá-la `apiRestrictions` gera avisos se ela puder sacar ou negociar. A única escrita do app é a **negociação** (`server/trading/client.js`), que usa uma chave separada, fica desligada a cada vez que o server sobe e por enquanto só fala com a testnet. Ela tem lista fechada de chamadas e rotas protegidas por `Host`, `Origin`, corpo JSON e token da sessão. Ver [negociacao.md](../funcionalidades/negociacao.md#proteções-das-rotas-serverroutesjs).
- **`*.pem` no `.gitignore`:** chaves privadas da negociação nunca vão para o git (o ideal é guardá-las fora do projeto).
- **`/data/` no `.gitignore`:** `data/alerts.json` guarda os alertas e as últimas moedas e ordens vistas das contas. Não tem chaves.
- **O secret nunca volta para o navegador.** As rotas de status devolvem só `configured` e `keyHint` (os 4 últimos caracteres). O modal limpa o campo do secret ao fechar e ao salvar.
- **CORS** (`server.js`): só aceita origem `http://localhost:<PORT>` e `http://127.0.0.1:<PORT>`. Requisições sem `Origin` passam (curl e mesma origem).
- **`sameOriginJson`** (POST de configurações): se houver `Origin`, ela precisa ser do dashboard, e o `Content-Type` precisa ser `application/json` (o navegador exige a pré-checagem de CORS, então outro site não consegue enviar). Limite do corpo: 2 kb.
- **Validação de entrada** nas rotas (`:asset`, `interval`, `period`), o que impede injetar parâmetros nas URLs da Binance.
- **Só no próprio computador:** o Express escuta apenas em `127.0.0.1` e `::1`, e o livereload (só em dev) em `localhost`. Outras máquinas da rede não alcançam a API. **Não troque por `0.0.0.0`.**
- **Ponto a observar:** `GET /raw` expõe o JSON cru da conta a qualquer programa local que não mande `Origin`.

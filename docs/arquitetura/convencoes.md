---
titulo: Convenções de código e checklists
resumo: Padrões observados no código (server e front) que código novo deve seguir, e checklists para rota, componente, camada do gráfico, storage e evento.
arquivos: [public/core/format.js, public/core/sort.js, public/core/dom.js, public/core/base.css]
rotas: []
eventos: []
storage: []
---

# Convenções

O código existente nem sempre segue estes padrões ([debitos-tecnicos](../debitos-tecnicos.md) lista as exceções). Código **novo** deve seguir o padrão "preferido" de cada item.

## Gerais

- **Idioma:** comentários, textos de interface e mensagens de erro em **PT-BR**. Identificadores (variáveis, funções, arquivos) em inglês. Termos de mercado ficam em inglês quando é assim que o usuário os conhece: P&L, long/short, funding, open interest.
- **Comentários explicam o porquê**, em frases curtas, no topo do arquivo (para que serve, de onde vêm os dados) e antes de blocos não óbvios. Cada arquivo começa com um comentário de 1 a 3 linhas dizendo o que ele faz; mantenha isso.
- **Formatação:** o server usa tabs e o front usa 2 espaços. Aspas duplas, ponto e vírgula, `const`/arrow functions. Não há Prettier nem ESLint configurados: siga o estilo do arquivo.
- **ES modules** dos dois lados, com imports relativos e extensão `.js` explícita.
- **Sem dependências novas** sem combinar antes.

## Server

- **Rota:** valida a entrada em `routes.js` (moeda: middleware `validAsset` na rota, que deixa a moeda normalizada em `req.asset`; enums: `Set` exportado pelo serviço, como `CHART_INTERVALS` e `FUTURES_PERIODS`) e chama **um** serviço dentro de `handle(() => ...)`.
- **Serviço:** exporta `buildX(...)`, que normalmente é só `cached(key, TTL, () => computeX(...))`. A conta fica em `computeX`, que não é exportada.
- **Falta de dado esperada** (moeda sem perpétuo, sem chave da Coinalyze): responda `{ available: false, reason: "<código-kebab>" }` com 200, sem lançar erro. Documente os `reason` no doc da funcionalidade.
- **Falha parcial** em loops por par: acumule `errors.push({ symbol, error })` e continue. Só relance 429/418 (`if (err.status === 429 || err.status === 418) throw err`).
- **Erro de validação:** `const err = new Error(msg); err.status = 400; throw err;`.
- **Chamadas à Binance spot** passam sempre por `publicGet`/`signedGet`, nunca por `fetch` direto. Concorrência só com `mapLimit(items, 4, fn)`.
- **Respostas** incluem `generatedAt: Date.now()` quando são calculadas.
- **Números** vão como `Number`, nunca strings da Binance. Valores em USDT têm sufixo `USDT` no nome (`totalUSDT`, `avgBuyPriceUSDT`).

## Front

- **Chamada à API:** função nova em `public/api/binance.js`, usando `getJson()`.
- **Estado de carga** de um dado assíncrono: `undefined` = carregando, `null` = erro ou não carregado, valor = pronto (padrão do `view` no gráfico de preço e das tabelas de histórico).
- **Cache de dados na página:** `createClientCache(ttl)` de `public/core/clientCache.js` (ver [cache](../referencia/cache.md#página)). Não crie `Map` com `{ at, data }` à mão.
- **Lista redesenhada pelo tempo real** (tabela, pílulas, lista lateral): `patchKeyedList(container, itens, { key, html, cells, canRebuild })` de `public/core/dom.js`. Com as mesmas chaves na mesma ordem, troca só o conteúdo e a classe dos elementos `data-cell` que mudaram; senão, refaz o HTML. Não refaça o `innerHTML` inteiro a cada preço (perde seleção, *hover*, foco e campos abertos).
- **Valor em reais:** `formatBrl(usdt)` de `public/core/wallet.js` (cotação USDT/BRL atual, `"--"` sem cotação).
- **Corrida entre respostas:** guarde `requestId`/`asset` antes do `await` e descarte o resultado se mudou (`if (view.asset !== asset) return;`).
- **Eventos:** prefira `addEventListener` no `init*()` a `onclick` inline. Para listas, use delegação (um listener no container + `e.target.closest(...)`).
- **`localStorage`:** sempre com `try/catch` na leitura e na escrita, e com valor padrão quando faltar. Registre a chave em [armazenamento-local](../referencia/armazenamento-local.md).
- **Formatação de números:** `formatPrice` (preço), `formatQty` (quantidade), `formatSigned` (P&L com sinal), `signClass` (cor) e `v.toFixed(2).formatCurrency()` (valor em USDT/BRL com 2 casas).
- **HTML com texto vindo de fora** (mensagem de erro do server, nomes vindos da API): escape antes de colocar em `innerHTML` com `escapeHtml` de `public/core/dom.js`.
- **Spinner inline:** `<span class="mini-spinner"></span> Carregando...`. Estado de checkbox carregando ou indisponível: classes `is-loading` / `disabled` no `<label>` (ver `update*Availability` em `PriceChartPanel.js`).

## Testes

- `npm test` roda `node --test`, que acha sozinho os arquivos `*.test.js` em `test/`. Não há dependência nova: só `node:test` e `node:assert`.
- `test/server/` e `test/public/` espelham as pastas do código. Um arquivo de teste por módulo, com o nome do módulo.
- **Só módulos puros**: sem DOM, sem rede e sem `.env`. Hoje são cobertos `positionMath`, `liquidationModel`, `fearGreed` (`parseFearGreed`), `miningCost` (modelo do custo de mineração), `lib/cache`, `lib/rateLimit` (contra um servidor HTTP local), `timeframe`, `volatility`, `dca`, `movingAverage`, `bollinger`, `buySimulator`, `core/format`, `escapeHtml`, `chart/axis`, `chart/liquidationBubbles`, `chart/liquidationOverlay` (opções), `chart/fearGreed`, `chart/miningCost`, `signals/signals`, `signals/signalHistory` e a negociação (`trading/signing`, `trading/guards`, `trading/requester`, `trading/service`, `trading/middleware`, `trading/userEvents`, `trading/userStream` (WebSocket falso e timers simulados) e `trading/eventHub` com dependências falsas; `order-ticket/orderFilters` e `order-ticket/ticketText`). Tudo o que mexe com dinheiro na negociação **precisa** de teste que confira o que sairia para a Binance (ver [negociacao](../funcionalidades/negociacao.md#como-verificar)).
- Módulos que importam o cliente da Binance (`server/binance/*`, a maioria dos serviços) **não** podem ser importados nos testes: o import lê o `.env` e sincroniza o relógio pela rede. Para testar uma regra de negócio que mora num deles, extraia a conta para um módulo puro, com as dependências recebidas como parâmetro. Foi o que se fez com `computePosition` em `server/services/positionMath.js`.
- Módulos do front que usam `window` ou `document` no topo (ex.: `chart/overlays.js`, que lê `window.LightweightCharts`) também não carregam no Node. Funções que só usam o DOM quando chamadas (ex.: `core/dom.js`) carregam.
- Datas nos testes: monte no calendário local (`new Date(a, m, d)`) quando o código usa o fuso local, e em UTC quando ele usa UTC.
## Checklists

### Nova rota

1. Serviço em `server/services/<x>.js` (com `cached` se chamar API externa).
2. Rota em `server/routes.js`: `validAsset` (se tiver `:asset`) + validação dos outros parâmetros + `handle`.
3. Se for relevante, acrescente na lista impressa por `app.listen` em `server.js`.
4. Função em `public/api/binance.js` usando `getJson`.
5. Docs: [api.md](../referencia/api.md), [cache.md](../referencia/cache.md) se tiver TTL, e o doc da funcionalidade (cabeçalho `rotas:`).

### Novo componente

1. `public/components/<pasta>/<Nome>.html|.css|.js`.
2. Slot `<div data-component="components/<pasta>/<Nome>.html"></div>` em `AppShell.html`.
3. `@import` em `public/index.css`.
4. `import { initNome } ...` e a chamada em `public/index.js`, **antes** de `initTabs()`.
5. Se for uma aba nova: botão em `Tabs.html` com `data-tab` e `data-slug`, e `<section class="card tab-panel" data-tab="...">`. Ver [abas-e-navegacao](../funcionalidades/abas-e-navegacao.md).
6. Doc novo em `docs/funcionalidades/` e uma linha no `AGENTS.md` e no `docs/README.md`.

### Nova camada no gráfico de preço

Ver [grafico-de-preco/README](../funcionalidades/grafico-de-preco/README.md#como-adicionar-uma-camada).

### Nova ferramenta de desenho

Toda ferramenta nova da barra de desenhos **já nasce configurável**, com as configurações que fizerem sentido para ela (engrenagem, duplo clique e estilos salvos com ★), no mesmo padrão das ferramentas atuais (todas são configuráveis):

1. Entrada em `TOOLS` (`chart/drawings.js`) e o desenho em `geom()`/`draw()`.
2. Módulo próprio em `chart/` (ex.: `rectangle.js`, `trendLine.js`) com `X_DEFAULT` (o estilo Padrão), `normalizeXStyle` (o que faltar ou for inválido volta ao Padrão) e a pintura, usando `styleOf(d)`.
3. Registro em `DRAWING_STYLES` (`chart/drawingStyles.js`) com `defaults`, `normalize` e `fields`.
4. Configurações cabíveis, como referência:
   - **linhas:** cor, espessura e traço;
   - **áreas:** fundo (ligar/desligar, cor e opacidade);
   - **extensões** até a borda do gráfico, quando o desenho não for até ela por natureza;
   - **etiquetas e texto:** o que mostrar, em que lado e com que alinhamento (texto livre: campo `kind: "text"`).
5. Testes da normalização e da geometria pura em `test/public/`, a chave nova no `lib` de `test/public/drawingStyleLibrary.test.js`, e o doc [desenhos-e-regua](../funcionalidades/grafico-de-preco/desenhos-e-regua.md) (ferramenta, configurações e "Como verificar").

### Nova chave de `localStorage`

1. Constante `X_STORAGE_KEY` no módulo dono.
2. Leitura e escrita com `try/catch` e valor padrão.
3. Linha em [armazenamento-local](../referencia/armazenamento-local.md).

### Novo evento

1. Constante exportada em `public/core/events.js`, com um comentário dizendo o que vem no `detail`.
2. Linha em [eventos-e-estado](../referencia/eventos-e-estado.md) (quem emite e quem escuta).

### Toda mudança

- Atualize o cabeçalho YAML e o corpo do doc da funcionalidade no mesmo commit.
- Rode `npm test`. Se mexeu numa função pura, ajuste ou acrescente o teste dela.
- Verifique manualmente (seção "Como verificar" do doc) e diga o que foi testado.

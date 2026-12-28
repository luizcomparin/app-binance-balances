---
titulo: Velas montadas pelo app (2 e 3 semanas; 2, 3, 6 e 12 meses)
status: concluída
etapa-atual: —
criada: 2026-12-28
atualizada: 2026-12-28
docs-relacionados: [docs/funcionalidades/grafico-de-preco/velas-e-timeframe.md, docs/funcionalidades/grafico-de-preco/ativos-yahoo.md, docs/funcionalidades/tempo-real.md, docs/referencia/api.md, docs/decisoes.md]
arquivos-previstos: [public/components/price-chart/candleGrid.js, public/components/price-chart/timeframe.js, server/services/priceChart.js, server/services/live.js]
---

# Velas montadas pelo app

## Situação

Concluída em 28/12/2026 (E1 a E3 num commit só). Como funciona no dia a dia: [velas-e-timeframe](../funcionalidades/grafico-de-preco/velas-e-timeframe.md#velas-montadas-pelo-app). Falta só ver, ao vivo, a virada de um grupo e as ordens executadas marcadas nessas velas.

## Objetivo

Escolher no menu Intervalo velas que a Binance não oferece: **2 semanas, 3 semanas, 2 meses, 3 meses, 6 meses e 12 meses**, em criptos e em ativos do Yahoo, com vela ao vivo, contagem regressiva, histórico e replay.

**Fora do escopo:** velas montadas menores que 1 semana (10 min, 45 min, 3 h, 2 dias…); esses tamanhos como intervalo fixo de média móvel ou nos alertas de indicador (as listas deles continuam iguais).

## Decisões

| Decisão | Escolha | Por quê |
|---|---|---|
| Lista | 2w, 3w, 2M, 3M, 6M, 12M | Pedida pela pessoa em 28/12/2026. Muda a decisão anterior de só usar os tamanhos da Binance |
| Base | Semanas montadas da vela `1w`; meses, da `1M` | Poucas velas (o histórico inteiro cabe em uma página) e as fronteiras coincidem |
| Início dos grupos de meses | Calendário UTC, contado de janeiro (jan-fev, trimestre, semestre, ano) | É o natural |
| Início dos grupos de semanas | Grade fixa contada da segunda-feira 05/01/1970 | Não há começo natural. Uma referência fixa dá as mesmas velas em qualquer ativo e página. Pode não coincidir com outras plataformas |
| Onde juntar | No server, dentro de `buildPriceChart` | A página recebe velas prontas e pagina como sempre |
| Vela ao vivo | O server assina a vela base e remonta a última vela com `buildPriceChart` | Sem estado novo: usa o cache de 60 s das velas base com a vela do stream por cima |

## Achados da investigação

- Lido no código (28/12/2026): `/price-chart` e `/live` validam por `CHART_INTERVALS`; o Yahoo tem 1w e 1M prontos, com a semana e o mês correntes completos (`joinTail`).
- A duração fixa (`INTERVAL_MS`) serve para estimar; as fronteiras são calculadas em `candleCloseMs`, `candleEndMs` (médias fixas), `futureTimes` e `formatSpan`, que tinham caso especial só para `1M`.
- `ordersOnChart` media a última vela pela duração da primeira: em velas de meses, ordens dos últimos dias podiam ficar de fora.

## Plano técnico

- `candleGrid.js` (puro, sem imports; usado também pelo server): `COMPOSED_INTERVALS`, `baseInterval`, `monthsOf`, `gridStart`, `gridEnd`, `composeCandles`.
- `buildPriceChart`: vela montada → lê todas as páginas da base, junta, corta com `before`/`limit`.
- `live.js`: stream da base; evento `candle` com a vela montada.
- Página: listas, rótulos, menu e as contas de fronteira usando a grade.

## Etapas

### E1: grade e contas

- [x] `candleGrid.js` e testes
- [x] contagem regressiva, datas futuras, régua, médias fixas, replay

### E2: server, tempo real e menu

- [x] `buildPriceChart` e rotas (Binance e Yahoo)
- [x] vela ao vivo
- [x] menu, rótulos e Yahoo na página

### E3: verificação e docs

- [x] velas conferidas contra a API real
- [x] tela conferida no navegador
- [x] docs e decisão atualizados

## Critérios de aceite

- As seis velas aparecem no menu e podem ser favoritadas.
- Abertura, máxima, mínima, fechamento e volume batem com os das velas base.
- A última vela anda com o Ao vivo e a contagem regressiva vai até o fim do grupo.
- As outras velas continuam iguais.

## Armadilhas

- `3m` (minutos) e `3M` (meses) são velas diferentes: nunca trocar a caixa.
- O primeiro grupo do histórico pode estar incompleto (a moeda foi listada no meio dele). A vela fica com a data de início do grupo.
- Com poucas velas (BTC: ~10 anuais), as médias longas não têm valor.

## Histórico de progresso

- **28/12/2026:** investigação e plano.
- **28/12/2026, E1 a E3:** grade, server, tempo real, menu e docs.

  Verificado:
  - `npm test` (890 testes) e `node docs/verificar-cobertura.mjs`;
  - contra as APIs reais, num server à parte sem chaves: as 6 velas de BTC, USDT, MSTR e ^GSPC comparadas com as velas base, sem nenhuma diferença; vela ao vivo de 2w e 12M;
  - no Chrome: menu, rótulos, favorito, contagem regressiva, F5, MSTR em 6M, EMA mensal fixa no trimestral e replay em 3M, sem erro no console.

  Não verificado: a virada de um grupo ao vivo (coberta por testes) e as ordens executadas nessas velas (o server de teste não tinha conta).

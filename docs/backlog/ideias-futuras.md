# Ideias futuras

Funcionalidades já avaliadas e ainda não implementadas.

O plano do **tempo real** (fases e progresso) fica em [tempo-real.md](tempo-real.md).

O plano de **negociar pelo app** (criar e cancelar ordens Spot reais, com foco em segurança) fica em [negociacao-spot.md](negociacao-spot.md), e o das **subcontas** (Acumulação + Trade) em [subcontas.md](subcontas.md).

O do **replay do gráfico** (ideias: vela se formando e operações simuladas) fica em [replay.md](replay.md).

As ideias dos **sinais de compra e venda** (varredura de ativos, backtest, sinais candidatos) ficam na documentação própria: [sinais/planejamento.md](../sinais/planejamento.md).

## Novos tipos de alerta

Ideias para ampliar os [alertas](../funcionalidades/grafico-de-preco/alertas.md) (preço, indicador e ordem executada já existem). Avaliadas em 15/12/2026 e deixadas para depois.

### Variação %

1. **Movimento rápido:** "BTC caiu (ou subiu) 5% em 1h". Janela móvel de 15 min a 24h, calculada sobre as velas de 1 min que os alertas de preço já recebem (`<par>@kline_1m`), sem chamada nova.
2. **Variação do dia:** "ETH passou de −8% em 24h". O mesmo número de 24h dos cards (janela móvel do ticker).
3. **Distância do preço médio:** "BTC está 10% abaixo do meu preço médio". É um alerta de preço com alvo que se move: preço médio × (1 ± X%), relido a cada poucos minutos na conta do alerta (`buildPositions` no escopo dela). Muda sozinho quando você compra ou vende. Serve para "hora de reforçar" ou "hora de realizar".
4. **P&L:** o P&L não realizado de uma moeda (ou o total da carteira) passa de +X% ou de X USDT, na conta do alerta.

- Os itens 3 e 4 podem virar linha arrastável no gráfico, como os alertas de preço; o 1 e o 2, não.
- Ainda a decidir: quais dos quatro entram. A sugestão foi começar pelo 1 e pelo 3, que cobrem o uso mais comum.

### Sinais

O cálculo dos [sinais](../sinais/README.md) já é feito por funções puras (`signals.js`), que o server pode importar, como fez com os indicadores (`server/alerts/indicatorRule.js`).

1. **Mudança de região:** "BTC entrou em Fundo provável" (ou Sobrevendido, Sobrecomprado, Região neutra). É a leitura mais forte, porque é a confluência das famílias.
2. **Mudança de tendência:** a tendência diária ou semanal virou alta, baixa ou lateral.
3. **Um sinal específico acendeu:** por exemplo "RSI semanal sobrevendido" ou "divergência de alta".
4. **Sentimento e futuros:** Fear & Greed em medo extremo ou ganância extrema (é do mercado todo, então o alerta não teria moeda) e funding extremo.

- **Recálculo:** os sinais são diários e semanais. O alerta recalcularia a cada poucos minutos, com a vela em formação, como os de indicador. O servidor precisaria das velas diárias (3 páginas) e semanais, do Fear & Greed, do funding e das liquidações (`services/fearGreed.js`, `futuresData.js`, `liquidations.js`), com os caches que já existem.
- **Sem a chave da Coinalyze**, as liquidações ficam de fora e o alerta usa só as outras famílias, como o painel faz.
- Ainda a decidir: se a mudança de região avisa também na saída ("BTC saiu de Fundo provável"). A sugestão foi avisar só na entrada, com opção de também avisar a saída.

### Ordem sugerida

Sinais primeiro (região e tendência), porque aproveitam a calibração já feita. Depois a variação % (movimento rápido e distância do preço médio).

## Liquidez real no livro de ofertas (paredes de ordens)

Mostrar, no gráfico de preço, onde há grandes ordens limite paradas agora: blocos de compra abaixo do preço e de venda acima. Diferente do mapa de liquidação (que é uma estimativa), aqui o dado é real.

- **Fonte:** API pública da Binance, sem chave. `GET /api/v3/depth?symbol=BTCUSDT&limit=5000` (spot) ou `GET /fapi/v1/depth?symbol=BTCUSDT&limit=1000` (futuros), até 5000 níveis de preço de cada lado.
- **No gráfico:** barras horizontais saindo do eixo de preço, mais largas onde há mais dinheiro parado (agrupando os níveis em faixas de ~0,1–0,25% do preço), ou destacar só as maiores paredes ("parede de compra de 2,3M USDT em 58.000").
- **Prós:** dado real e implementação simples (uma requisição por atualização).
- **Contras:**
  - É uma foto do momento. Paredes podem ser canceladas a qualquer hora, e algumas são falsas (*spoofing*).
  - Para um mapa de calor ao longo do tempo (estilo Bookmap), o servidor precisaria gravar fotos periódicas do livro, e o histórico só existiria a partir daí.

## Tamanho das bolinhas por faixas fixas em USDT

Alternativa à regra atual das bolinhas das ordens realizadas (`markerSizeScale`, proporcional à mediana das ordens da moeda; ver [sobreposicoes-e-legenda](../funcionalidades/grafico-de-preco/sobreposicoes-e-legenda.md)): um tamanho para cada faixa fixa de valor, por exemplo até 25, até 100, até 500 e acima de 500 USDT.

- **Prós:** o mesmo tamanho significa o mesmo valor em qualquer moeda, então dá para comparar moedas diferentes.
- **Contras:**
  - Quem opera sempre na mesma faixa vê todas as bolinhas iguais.
  - Valores próximos de um limite mudam de tamanho (24,90 e 25,10).
  - As faixas teriam de ser escolhidas ou configuráveis.

## Mais dados da Coinalyze no gráfico de preço

Hoje o app usa da Coinalyze só `/exchanges`, `/future-markets` e `/liquidation-history` (camada de liquidações reais). Os painéis de OI, long/short e funding vêm da Binance fapi, que guarda só 30 dias nas séries `/futures/data/*` e não junta outras corretoras. A Coinalyze tem mais dados gratuitos que poderíamos usar.

- **Regras da API** (da especificação OpenAPI em `https://api.coinalyze.net/v1/doc/`):
  - Todos os endpoints são `GET`. A chave vai no header `api_key`, como já faz `server/coinalyze/client.js`.
  - O limite é de 40 chamadas por minuto, e **cada símbolo conta como uma chamada**. Cabem até 20 símbolos por requisição, separados por vírgula.
  - Os períodos aceitos são `1min`, `5min`, `15min`, `30min`, `1hour`, `2hour`, `4hour`, `6hour`, `12hour` e `daily`.
  - Os períodos intradiários guardam só de 1500 a 2000 pontos, e o mais antigo é apagado todo dia. O `daily` não é apagado.
  - `from` e `to` são em segundos UNIX e os dois limites entram no resultado. As respostas vêm em ordem crescente.
- **Endpoints ainda não usados:**
  - `/assets`: catálogo de ativos (`asset_category`: `Cryptocurrency` ou `TradFi`).
  - `/spot-markets`: mercados spot, com `has_buy_sell_data`.
  - `/open-interest` e `/open-interest-history`: OI atual e em OHLC (`o`, `h`, `l`, `c`), com `convert_to_usd`.
  - `/funding-rate` e `/funding-rate-history`: funding atual e histórico em OHLC.
  - `/predicted-funding-rate` e `/predicted-funding-rate-history`: funding previsto para o próximo período.
  - `/long-short-ratio-history`: `r` (razão), `l` (% de longs), `s` (% de shorts), nos mercados com `has_long_short_ratio_data`.
  - `/ohlcv-history`: velas de spot e futuros com `v`, `bv` (volume comprador), `tx` e `btx` (trades compradores). Venda = `v - bv` e `tx - btx`, onde `has_buy_sell_data` for `true`.
- **Ideias:**
  1. **OI agregado** (Binance + Bybit + OKX, como nas liquidações reais), com histórico diário longo em vez dos 30 dias da fapi.
  2. **Funding previsto** no painel de funding (atual e histórico).
  3. **Funding comparado ou agregado entre corretoras.**
  4. **Volume comprador × vendedor (delta / CVD)** em futuros e agregado entre corretoras, a partir de `bv` no `/ohlcv-history`. O CVD do spot da Binance **já existe** como indicador ([indicadores](../funcionalidades/grafico-de-preco/indicadores.md)) e usa as próprias velas.
  5. **Long/short de outras corretoras**, além da Binance.
  6. **Basis** entre spot e perpétuo, ou entre corretoras, cruzando os `/ohlcv-history`.
  7. **Curva de basis dos futuros com vencimento** (`is_perpetual: false`, `expire_at`).
- **Contras:**
  - Precisa da chave da Coinalyze, que é opcional. Sem ela, o painel cai na Binance ou fica indisponível.
  - Somar 3 corretoras gasta 3 chamadas por série. Um painel com OI, funding, funding previsto e CVD agregados gastaria cerca de 12 das 38 chamadas por minuto que o limitador libera. Toda série nova precisa de `cached` com TTL de minutos.
  - O intradiário é curto (cerca de 2000 pontos): em 1h dá uns 83 dias, em 1min pouco mais de 1 dia.

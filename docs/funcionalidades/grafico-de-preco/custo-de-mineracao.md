---
titulo: Camada custo de mineração do Bitcoin
resumo: Faixa roxa sobre o gráfico do BTC com o custo estimado de energia para minerar 1 BTC em cada dia (hashrate da mempool.space × eficiência média dos mineradores × preço da energia ÷ BTC emitidos), em dois cenários de energia, barata e cara.
arquivos: [server/services/miningCost.js, server/mempool/client.js, public/components/price-chart/chart/miningCost.js]
rotas: [GET /mining-cost]
eventos: []
storage: [priceChartMiningCost]
---

# Custo de mineração (BTC)

## O que faz

O checkbox "Custo de mineração (BTC)" (`#price-chart-mining`), em "No gráfico" nas Camadas, logo depois da Faixa estatística, desenha sobre o preço uma **faixa roxa** com o custo estimado **de energia** para minerar 1 BTC em cada dia.

- **Borda de baixo:** energia barata, US$ 0,04/kWh (`KWH_LOW`).
- **Borda de cima:** energia cara, US$ 0,06/kWh (`KWH_HIGH`).
- Na leitura mais comum desse indicador, o preço perto ou abaixo da faixa marca a região em que boa parte dos mineradores opera no prejuízo. Historicamente, isso coincidiu com fundos de ciclo (2018, 2020, 2022), mas não é garantia.
- **Só existe para o BTC.** Em outra moeda, o checkbox fica esmaecido com o texto "Custo de mineração: só no BTC" e nada é desenhado. A escolha continua salva e a faixa volta ao abrir o BTC.
- **Legenda:** "Custo de mineração: <baixa> – <alta>", com os valores do dia mais recente. O hover explica o modelo e as premissas (`miningCostHelp`).
- No eixo de preço aparecem as etiquetas das duas bordas (último valor).
- A faixa **não entra na escala automática** do eixo, para não achatar as velas quando está longe do preço (em 7 ou 30 dias, por exemplo). Se ficar fora da área visível, a legenda continua mostrando os valores.
- Não tem engrenagem de configurações: os cenários são fixos.

## Server

`GET /mining-cost` → `services/miningCost.js`:

1. `mempoolGet("/api/v1/mining/hashrate/all")` (`server/mempool/client.js`) traz todo o histórico da rede, desde 2009, com cerca de 400 KB:
   - `hashrates: [{ timestamp (s), avgHashrate (H/s) }]`, um por dia;
   - `difficulty: [{ time (s), height, difficulty, adjustment }]`, um por ajuste de dificuldade.
2. `miningCostRows(raw)` (pura, testada) monta `rows: [{ t, low, high }]` (fórmula abaixo).
3. Resposta: `{ available: true, source: "mempool.space", rows, assumptions: { kwhLow, kwhHigh, smoothDays, efficiencyNow }, generatedAt }`.
4. Sem linhas: `{ available: false, reason: "no-data" }`. Erro da API ou de rede: `{ available: false, reason: "error", message }`. **Sempre com status 200.**

Cache de 6 h (`miningCost`). A mempool.space não exige chave e não publica um limite fixo; o cliente fica em 10 requisições por minuto (`lib/rateLimit.js`). Ver [integracoes-externas](../../referencia/integracoes-externas.md#mempoolspace-httpsmempoolspace).

## Página (front)

- `chart/miningCost.js` (puro, testado em `test/public/miningCost.test.js`):
  - `MINING_COLOR` e `MINING_FILL`: cores da borda e do preenchimento;
  - `miningCostHelp(assumptions)`: texto do hover da legenda;
  - `alignMiningCost(points, rows)`: encaixa o valor diário nas velas e devolve `{ low, high }`.
- `PriceChartPanel.js`:
  - flag `view.showMining` (`priceChartMiningCost`) e dados em `view.mining`;
  - `miningCostForChart()` devolve os dados só com a camada ligada **e** o BTC aberto. Dispara `loadMiningCost()` quando não há dados ou eles têm mais de 1 h (`MINING_CACHE_MS`);
  - `loadMiningCost()` carrega uma vez para todos os tamanhos de vela. Numa recarga, a faixa que está na tela continua até os dados novos chegarem; se a recarga falhar, fica a anterior;
  - `updateMiningAvailability()` atualiza o checkbox: "Carregando custo de mineração...", "Custo de mineração: só no BTC" ou "Custo de mineração: indisponível" (a mensagem do erro vai no `title`). É chamada também em `openPriceChart`, na troca de moeda;
  - `render()` envia `miningCost: miningCostForChart()`;
  - o Atualizar do topo (`refreshLayers`) recarrega a camada ligada no BTC e zera os dados da desligada.
- `chart/createChart.js`:
  - `drawMiningCost()` cria duas `LineSeries` (bordas, com `autoscaleInfoProvider: () => null`) e um `BandFill` (de `chart/bollinger.js`) para o preenchimento. Só refaz os dados quando mudam as velas ou a resposta;
  - `removeMiningCost()` tira tudo quando a camada é desligada, na troca para outra moeda e em `clear()`.
- `chart/legend.js`: item `sw-mining` com a última linha de `rows`.

## Regras de negócio e fórmulas

Para cada dia `t`:

```
hashrate (TH/s)      = média do avgHashrate dos últimos SMOOTH_DAYS (14) dias ÷ 10^12
energia/dia (kWh)    = hashrate × eficiência(t) (J/TH) × 24 ÷ 1000
BTC emitidos no dia  = 144 blocos × recompensa(altura(t))
low / high (US$/BTC) = energia/dia × KWH_LOW|KWH_HIGH ÷ BTC emitidos no dia
```

- **Eficiência** (`EFFICIENCY`, `efficiencyAt`): eficiência média estimada da frota (máquinas novas e antigas ligadas na rede) no início de cada ano, de 1.500 J/TH em 2014 a 21 J/TH em 2026. Entre dois anos é interpolada em escala log; depois do último ano, repete o último valor. **É a premissa mais incerta do modelo:** ajuste a tabela quando houver estimativa melhor e crie uma linha nova a cada ano.
- **Recompensa** (`subsidyAt`): 50 BTC por bloco, dividida por 2 a cada 210.000 blocos. As taxas de transação ficam de fora.
- **Altura do bloco** (`heightAt`): interpolada entre os ajustes de dificuldade da própria resposta e, depois do último, estimada a 144 blocos por dia. Assim os halvings (inclusive os futuros) caem no dia certo, com erro de poucos dias, sem datas fixas no código.
- A série começa no primeiro ano da tabela (2014). Dias sem hashrate (zero ou inválido) são descartados.
- Valores arredondados em 2 casas.

`alignMiningCost` dá a cada vela **o último valor até o fim dela**: em D, o do dia; em S e M, o do último dia da vela (na vela em andamento, o mais recente); em 1h e 4h, o do dia, repetido (a faixa vira degraus). Velas anteriores ao primeiro valor ficam vazias. Se o último valor tiver mais de 3 dias (`STALE_MS`), as velas depois disso ficam vazias em vez de repetir um valor velho.

## Cache e estado persistido

- `priceChartMiningCost`: `"1"` ou `"0"`, desligado por padrão.
- Server: `miningCost`, 6 h. Página: `view.mining`, 1 h (`MINING_CACHE_MS`).

## Casos de borda e armadilhas

- **É só energia.** Equipamento, refrigeração, instalações e margem ficam de fora, então o custo "total" de produção é maior que a faixa. O texto do hover diz isso: mantenha.
- O gráfico usa o par BTCUSDT da Binance, que começa em ago/2017: o trecho de 2014–2017 da série existe na resposta, mas não aparece.
- A faixa é em US$ e o gráfico em USDT. A diferença é desprezível.
- O hashrate diário oscila por sorte na mineração dos blocos. A média de 14 dias suaviza, mas os halvings ainda aparecem como um degrau (o custo por BTC dobra de um dia para o outro).
- A mempool.space é um serviço de terceiros e gratuito, sem garantia de disponibilidade. Fora do ar, o checkbox avisa "indisponível" e o resto do gráfico segue normal.

## Checklist ao alterar

- Mudou o modelo (cenários, tabela de eficiência, média, recompensa): ajuste `test/server/miningCost.test.js`, o texto do checkbox em `PriceChartPanel.html`/`MINING_TITLE` e este doc.
- Mudou o encaixe nas velas: ajuste `test/public/miningCost.test.js`.
- Mudou o formato de `/mining-cost`: ajuste [api.md](../../referencia/api.md#get-mining-cost).

## Ativo do Yahoo Finance

Nada muda: a faixa só existe no BTC, então num ativo do Yahoo o checkbox já fica "Custo de mineração: só no BTC". Ver a [spec](../../specs/acoes-yahoo-finance.md).

## Como verificar

1. Em BTC, vela S, período Tudo, escala Log, ligue "Custo de mineração (BTC)": a faixa roxa aparece de 2017 até hoje, abaixo do preço na maior parte do tempo e encostando nele nos fundos (fim de 2018, mar/2020, nov/2022). A legenda mostra "Custo de mineração: <baixa> – <alta>".
2. Passe o mouse no item da legenda: aparece a explicação, com a eficiência de hoje e os dois preços de energia.
3. Troque para 30 dias / 4h: a faixa vira degraus diários e as velas não ficam achatadas.
4. Troque para ETH: a faixa some e o checkbox fica esmaecido com "só no BTC". Volte ao BTC: a faixa volta sem nova chamada a `/mining-cost` (aba Rede do navegador), enquanto o cache de 1 h valer.
5. Recarregue a página: a camada continua ligada.
6. `GET /mining-cost` direto: `available: true`, `rows` com cerca de 4.700 dias e o último com data de ontem ou hoje.

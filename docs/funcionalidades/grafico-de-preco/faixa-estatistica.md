---
titulo: Faixa estatística (volatilidade histórica)
resumo: Camada que calcula a volatilidade diária do último ano e mostra a faixa típica (±1σ) e ampla (±1,96σ) em N dias, e a chance de tocar o preço médio; não é previsão.
arquivos: [public/components/price-chart/volatility.js, public/components/price-chart/PriceChartPanel.js]
rotas: [GET /price-chart/:asset]
eventos: []
storage: [priceChartStats, priceChartStatsDays]
---

# Faixa estatística

## O que faz

- O checkbox `#price-chart-stats` tem um horizonte de 1 a 365 dias (`#price-chart-stats-days`, padrão 30); num ativo do Yahoo, em **pregões** (`#price-chart-stats-unit`).
- No gráfico, aparecem duas linhas pontilhadas ±1σ ("Faixa Nd (alta/baixa)"; num ativo do Yahoo, "Faixa N preg.").
- A caixa `#price-chart-stats-box` mostra:
  - a volatilidade anual e diária;
  - a faixa típica (cerca de 68% das vezes) e a ampla (cerca de 95%), em preço e em %;
  - a chance aproximada de **tocar** o seu preço médio (e o médio projetado, se ligado) no horizonte;
  - um aviso de que **não é previsão**.

## Cálculo (`volatility.js`, funções puras)

- `dailyVolatility(points, daysPerYear = 365)`: retornos log dos fechamentos diários do último ano (`daysPerYear` velas: `CRYPTO_DAYS_PER_YEAR` = 365, ou `TRADING_DAYS_PER_YEAR` = 252 pregões num ativo do Yahoo; mínimo de 30), desvio padrão amostral → `{ sigmaDaily, days, price, daysPerYear }` ou `null`.
- `annualizedPct(σ, daysPerYear = 365) = σ·√daysPerYear·100` (cripto opera 365 dias; ações e afins, ~252 pregões).
- `priceBand(P, σ, n, z) = { low: P·e^(−zσ√n), high: P·e^(zσ√n) }`, um modelo lognormal sem tendência.
- `touchProbability(P, alvo, σ, n) = 2·(1 − Φ(|ln(alvo/P)| / (σ√n)))`, pelo princípio da reflexão. Φ usa a aproximação de Abramowitz-Stegun.

## Dados

`loadVolatility(asset)` usa `getKlines(asset, "1d")`, isto é, **sempre** velas diárias, independente da vela que está na tela. Recalcula ao trocar de moeda (se ligada) ou ao ligar.

## Ativo do Yahoo Finance

Uma vela diária por **pregão**: o "último ano" são 252 velas, a anualização usa √252 e o horizonte conta pregões ("Em 30 pregões", "5,4% por pregão"). Sem isso, a volatilidade anual sairia ~20% maior (√365/√252) e a faixa de N "dias" cobriria quase 1,5× mais tempo. A chance de tocar o preço médio não aparece (não há posição). Ver a [spec](../../specs/acoes-yahoo-finance.md).

## Como verificar

1. Ligue a camada em BTC, D, 1 ano.
2. Mude os dias para 7: a faixa estreita.
3. Com preço médio, aparece a "chance de tocar".

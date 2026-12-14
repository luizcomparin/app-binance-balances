# Plano: replay do gráfico

> **Situação (dezembro de 2026):** R1 a R3 concluídas. O que está pronto está em [funcionalidades/grafico-de-preco/replay.md](../funcionalidades/grafico-de-preco/replay.md).

## Decisões (tomadas com a pessoa)

| Decisão | Escolha |
|---|---|
| Objetivo | Treinar a leitura manual do gráfico, voltando a uma data aleatória |
| Vela | Entra pronta. A formação aos poucos fica como ideia futura |
| Desenhos | Continuam visíveis e dá para desenhar no replay. Quem quiser esconder usa outro layout |
| Trocar de moeda | Continua na mesma data |
| Recarregar a página | Volta ao vivo |
| Ao vivo e Negociação | Desligados durante o replay e religados ao sair |

## Etapas

| Etapa | Entrega | Situação |
|---|---|---|
| R1. Núcleo | `replay.js` com testes | ✅ |
| R2. Replay básico | Menu, barra, velocidades, atalhos, pausa do Ao vivo e da Negociação | ✅ |
| R3. Datas distantes e troca de vela | Páginas à frente, 1h/4h/D/S/M na mesma data | ✅ |
| R4. Camadas da época | Preço médio, empate e sinais como eram na data | Para depois |

### R4. Camadas da época

- **Preço médio e empate:** `computePosition` (`server/services/positionMath.js`) já calcula a partir de uma lista de trades. Falta uma rota que devolva a evolução por trade, para a página escolher o valor na data.
- **Sinais:** `extremeStatesAt` (`signals/signalHistory.js`) já calcula os sinais de fundo e topo num dia do passado. Falta a tendência e mostrar o resultado no campo "Sinais".

## Ideias futuras

### Vela se formando aos poucos

Formar a vela diária a partir das de 1h (e a semanal a partir das diárias), em vez de ela entrar pronta.

- **Prós:** mais parecido com o mercado real, porque a decisão acontece com a vela aberta.
- **Contras:** baixa mais velas (24 de 1h por dia). A menor vela do app é a de 1h, então ela mesma continuaria entrando pronta. E os indicadores precisariam tratar a vela parcial.

### Operações simuladas no replay

Comprar e vender de mentira durante o replay, com P&L e um resumo no fim.

- **Prós:** mede o acerto da leitura, em vez de depender da memória.
- **Contras:** precisa ficar totalmente separado da boleta real, sem reaproveitar os botões dela, para nunca haver dúvida sobre qual ordem é de verdade.

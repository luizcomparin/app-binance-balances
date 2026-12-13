---
titulo: Livro de ordens da boleta
resumo: Coluna que abre entre o formulário da boleta e as ordens abertas, com as ofertas de compra e venda do par ao vivo. Clicar num preço preenche o campo Preço. O server mantém o livro em memória (foto REST + stream de diferenças) e manda à página só as linhas já agrupadas.
arquivos: [server/lib/orderBook.js, server/services/orderBook.js, public/components/order-ticket/OrderBook.js, public/components/order-ticket/OrderBook.css, public/components/order-ticket/orderBookView.js]
rotas: [GET /order-book/:asset]
eventos: []
storage: [orderBook]
---

# Livro de ordens da boleta

Parte da [boleta](negociacao.md): só existe com o modo Negociável ligado.

## O que faz

- **Botão** (`#ot-book-toggle`) no topo da coluna entre o formulário e as ordens abertas: "Abrir Livro de Ordens". Aberto, vira ✕ ("Fechar Livro de Ordens"), no mesmo lugar, e as ordens abertas vão para o lado.
- **Linhas:** preço, quantidade e total em USDT de cada faixa. A barra de fundo é o total da linha em relação ao maior do lado. No meio, o último preço negociado, com a seta do movimento.
- **Três visões:** compras e vendas, só compras, só vendas (um lado só rola, até 40 linhas).
- **Agrupamento** (`#ob-step`): o passo do par e ×10, ×100… até 1% do preço (`bookSteps`). Compra arredonda para baixo, e venda, para cima.
- **Clicar num preço** (linha ou último preço) preenche o campo **Preço** e mais nada: validar, confirmar e enviar continuam iguais.
  - Passa pelo mesmo caminho da digitação (`fillBookPrice`, em `OrderTicket.js`): recalcula o total e fecha uma confirmação aberta.
  - Vale o preço que estava na linha **ao apertar** o botão do mouse, porque o livro se mexe antes de soltar.
  - Em ordem a mercado não há preço: a boleta avisa e não muda o tipo sozinha.
  - Vendo a conta Acumulação na conta real não há boleta ([aviso no lugar dela](negociacao.md)): o livro funciona, mas o clique não faz nada.
  - Se a mira do gráfico estava esperando um clique, ela é cancelada.
- O livro é sempre do **mercado real**, mesmo com a negociação na testnet, como o gráfico de preço.
- Não depende do interruptor "Ao vivo".
- **Lembra entre recargas** (`localStorage` `orderBook`): aberto ou fechado, a visão e o agrupamento de cada par. Um agrupamento guardado que não vale mais para o par volta ao passo do par. Como a boleta só existe com o modo Negociável ligado, o livro reaparece junto com ela.

## Página

- `OrderBook.js`: abre um `EventSource` próprio só com a coluna aberta, a boleta expandida, o par carregado e a aba do navegador visível (`reconcile`). Trocar de moeda ou de agrupamento limpa as linhas na hora e reabre a conexão.
- As linhas são fixas no DOM; só o conteúdo muda.
- Enquanto o livro não está ao vivo (carregando, reconectando, erro), aparece o motivo (`#ob-status`) e as linhas ficam apagadas.
- A altura acompanha a do formulário (`contain: size`): abrir o livro não aumenta a boleta.
- Até 1200 px de largura, as ordens abertas descem para baixo do livro. Até 900 px, tudo fica numa coluna.

## Server

- `lib/orderBook.js` (puro): `createOrderBook(depth)`.
  - Guarda os preços em inteiros (× 1e8), para agrupar sem erro de ponto flutuante.
  - `applyEvent` confere a sequência (`U`/`u`). Evento faltando = o livro não vale mais.
  - Um lado que veio cheio na foto tem ofertas além da última, que não conhecemos: a faixa cortada ali não é mostrada.
- `services/orderBook.js`: `createOrderBookHub` (dependências injetadas, testado sem rede).
  - **Foto** `GET /api/v3/depth?limit=5000` (peso 250) e `ticker/price`, depois do primeiro evento do stream ou de 1,5 s num par parado. Os eventos que chegam antes ficam guardados e são aplicados por cima.
  - **Stream** `<par>@depth@100ms` + `<par>@miniTicker`, numa conexão própria (`createStreamClient`), aberta só enquanto houver livro aberto.
  - **Outra foto** quando falta um evento, quando a foto falha ou quando restam menos de 10% dos níveis, com espera crescente (1 s, 2 s… 30 s).
  - Manda à página no máximo 2 vezes por segundo, só se algo mudou, 40 linhas por lado.
  - Um livro por par, dividido entre as páginas. Sem página, é descartado depois de 10 s.

## Como verificar

- `npm test`: `test/server/orderBook.test.js` (livro, sequência, agrupamento, hub) e `test/public/orderBookView.test.js`.
- Na página, com o modo Negociável ligado:
  1. Abra o livro e compare com o do site da Binance, no mesmo agrupamento.
  2. Clique num preço: o campo Preço muda e nada é enviado. Em Mercado, aparece o aviso.
  3. Troque o agrupamento, a visão e a moeda do gráfico.
  4. Recarregue a página: o livro volta aberto, com a mesma visão e o mesmo agrupamento.
  5. Recolha e abra a boleta; feche o livro. Em `F12 → Rede`, a conexão `/order-book/…` fecha junto.

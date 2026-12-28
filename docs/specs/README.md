# Specs — planos de tarefas grandes

Uma **spec** é o registro geral de uma tarefa grande, feita em várias etapas e, em geral, em várias sessões. Fica num arquivo só: o plano, as decisões, o que foi achado na investigação, as etapas com checklist, os critérios de aceite, as armadilhas e o histórico do progresso. Quem retoma o trabalho (pessoa ou agente) lê a spec e sabe onde parou, o que falta e o que não pode esquecer.

## Quando criar

Crie uma spec **antes de escrever código** quando a tarefa:

- tiver mais de uma etapa com commit próprio; ou
- atravessar várias partes do app (server, front, docs) com decisões a tomar; ou
- depender de uma investigação (API externa, limites, formato de dados) cujo resultado precisa ficar registrado.

Tarefa pequena (um commit, sem decisões em aberto) não precisa de spec: basta o doc da funcionalidade.

Os planos antigos em [`backlog/`](../backlog/) (tempo real, negociação Spot, subcontas, replay) continuam onde estão. Os planos novos seguem este padrão.

## Onde e como

- Arquivo: `docs/specs/<nome-curto-em-kebab-case>.md` (ex.: `acoes-yahoo-finance.md`).
- Uma linha para a spec na lista [Specs](#specs) abaixo, no índice [docs/README.md](../README.md) e na tabela do [AGENTS.md](../../AGENTS.md).
- **Quem executa é sempre um agente, uma etapa por vez, e o próximo agente começa do zero.** Por isso, a cada progresso:
  - **atualize a spec no mesmo commit da etapa:** marque o checklist, registre a entrada no histórico (com o que foi e o que não foi verificado), anote achados e armadilhas novas e deixe claro o **próximo passo** em "Situação" e em `etapa-atual`. Ela é o "diário de bordo" da tarefa;
  - **atualize a memória do agente:** uma nota de projeto por spec, com a etapa atual, o próximo passo e o caminho da spec. A memória aponta; os detalhes ficam na spec.
- Etapa interrompida no meio: registre no histórico o que ficou feito e o que falta, mesmo sem commit de código.
- Quando a tarefa termina, a spec fica como registro (status `concluída`). O que vale para o dia a dia, ou seja, como a funcionalidade funciona, vai para o doc da funcionalidade em `funcionalidades/`, que aponta para a spec.
- Decisões tomadas com a pessoa ficam na tabela de decisões, com o porquê. Decisões que ainda dependem dela ficam em "Perguntas em aberto" até serem respondidas.

## Cabeçalho

O cabeçalho YAML de uma spec **não usa o campo `arquivos:`**. Esse campo é lido por `docs/verificar-cobertura.mjs`, e arquivos que ainda não existem seriam apontados como caminhos quebrados. Use `arquivos-previstos:`.

```yaml
---
titulo: Nome da tarefa
status: planejada          # planejada | em andamento | pausada | concluída | abandonada
etapa-atual: E0            # a próxima etapa a fazer (ou "—" quando concluída)
criada: 2026-12-24
atualizada: 2026-12-24
docs-relacionados: [caminhos de docs que a tarefa vai criar ou mudar]
arquivos-previstos: [caminhos de código que a tarefa vai criar ou mudar]
---
```

## Modelo

As seções aparecem nesta ordem; quando uma não se aplica, ela é omitida.

1. **Situação:** um parágrafo no topo: status, etapa atual, o que falta. É a primeira coisa que quem retoma lê.
2. **Objetivo:** o que a pessoa ganha, em linguagem de quem usa. Inclui o que está **fora do escopo**.
3. **Decisões:** tabela decisão | escolha | por quê. Marque as que ainda precisam de confirmação.
4. **Perguntas em aberto:** o que depende da pessoa, com a sugestão padrão.
5. **Achados da investigação:** fatos verificados (com data), números, testes feitos. Separe o que foi testado do que foi lido em terceiros.
6. **Plano técnico:** desenho da solução: módulos, rotas, formato dos dados, fluxo.
7. **Etapas:** uma subseção por etapa (E0, E1…), cada uma com objetivo, checklist (`- [ ]`), arquivos e "como verificar". Cada etapa termina num commit que deixa o app funcionando.
8. **Critérios de aceite:** a lista que diz quando a tarefa inteira está pronta.
9. **Armadilhas:** o que pode dar errado e como evitar.
10. **Riscos:** o que está fora do nosso controle (API não oficial, limites que mudam) e o plano B.
11. **Histórico de progresso:** uma entrada por sessão ou etapa, mais recente por último: data, o que foi feito, commit, o que ficou pendente, o que foi e o que não foi verificado.

## Specs

| Spec | Status | Resumo |
|---|---|---|
| [velas-montadas.md](velas-montadas.md) | concluída | Velas de 2 e 3 semanas e de 2, 3, 6 e 12 meses, montadas das semanais e mensais |
| [media-movel-intervalo-fixo.md](media-movel-intervalo-fixo.md) | concluída | Média móvel presa a um intervalo (ex.: EMA 50 do semanal em qualquer tempo gráfico), suave ou em escada |
| [acoes-yahoo-finance.md](acoes-yahoo-finance.md) | concluída | Ações, ETFs, índices, commodities e câmbio no gráfico de preço, com velas do Yahoo Finance (ex.: MSTR) e alertas de preço |

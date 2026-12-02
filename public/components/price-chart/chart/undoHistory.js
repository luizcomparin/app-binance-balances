// Histórico de desfazer/refazer por cópias inteiras do estado (usado pelos desenhos do gráfico, por moeda).
// Quem usa guarda a cópia de ANTES de cada mudança (push); desfazer devolve essa cópia e guarda a atual
// para o refazer. Qualquer mudança nova apaga o refazer. As cópias não são alteradas aqui: quem chama
// entrega cópias independentes (ex.: structuredClone) e pode usar as devolvidas diretamente.

export const UNDO_LIMIT = 100;

export function createUndoHistory(limit = UNDO_LIMIT) {
  const past = [];
  const future = [];
  const keep = (stack, snapshot) => {
    stack.push(snapshot);
    if (stack.length > limit) stack.shift(); // descarta o passo mais antigo
  };

  return {
    /** mudança nova: snapshot = estado de antes dela */
    push(snapshot) {
      keep(past, snapshot);
      future.length = 0;
    },
    /** current = estado de agora; devolve o estado anterior, ou null se não há o que desfazer */
    undo(current) {
      if (!past.length) return null;
      keep(future, current);
      return past.pop();
    },
    /** current = estado de agora; devolve o estado refeito, ou null se não há o que refazer */
    redo(current) {
      if (!future.length) return null;
      keep(past, current);
      return future.pop();
    },
    canUndo: () => past.length > 0,
    canRedo: () => future.length > 0,
  };
}

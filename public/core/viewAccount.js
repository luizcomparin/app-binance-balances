// Conta exibida pelo dashboard: "main" (Acumulação, a conta principal) ou "trade" (a subconta de Trade).
// Toda chamada de dados à API local leva ?account=<conta> (withAccountParam); trocar de conta recarrega a página
// (os caches da página são de uma conta só). Escolha lembrada em localStorage "accountView".
// A boleta de negociação não depende disto: ela sempre negocia na conta de negociação.
export const VIEW_ACCOUNTS = Object.freeze(["main", "trade"]);
export const VIEW_ACCOUNT_LABELS = Object.freeze({ main: "Acumulação", trade: "Trade" });
const STORAGE_KEY = "accountView";

let view = null;

/**
 * Lê a escolha guardada. getStorage() devolve o localStorage (acessá-lo pode lançar erro se o navegador bloquear o
 * armazenamento: por isso vai dentro do try). Ausente/sem armazenamento = "main". Valor desconhecido é descartado
 * (com aviso) e vale "main".
 */
export function readViewAccount(getStorage) {
  let storage;
  let value = null;
  try {
    storage = getStorage();
    value = storage.getItem(STORAGE_KEY);
  } catch {
    return "main";
  }
  if (value === null) return "main";
  if (VIEW_ACCOUNTS.includes(value)) return value;
  console.warn(`[conta] valor guardado inválido em localStorage "${STORAGE_KEY}" (${value}): descartado`);
  try {
    storage.removeItem(STORAGE_KEY);
  } catch {
    // sem localStorage
  }
  return "main";
}

export const viewAccount = () => (view ??= readViewAccount(() => localStorage));

/** Troca a conta exibida e recarrega a página. */
export function setViewAccount(account) {
  if (!VIEW_ACCOUNTS.includes(account)) throw new Error(`Conta inválida: ${account}`);
  try {
    localStorage.setItem(STORAGE_KEY, account);
  } catch {
    throw new Error("Não foi possível guardar a conta escolhida (localStorage indisponível).");
  }
  location.reload();
}

/** Acrescenta ?account=<conta> (ou &account=) à URL da API local. Conta desconhecida = erro. */
export function withAccountParam(url, account) {
  if (!VIEW_ACCOUNTS.includes(account)) throw new Error(`Conta inválida: ${account}`);
  if (/[?&]account=/.test(url)) throw new Error(`A URL já tem o parâmetro account: ${url}`);
  return `${url}${url.includes("?") ? "&" : "?"}account=${account}`;
}

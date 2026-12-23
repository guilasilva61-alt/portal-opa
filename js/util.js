// Funções de apoio usadas em todo o portal (porta de concilia/util.py).
// Valores em dinheiro são SEMPRE inteiros em centavos, para a conta bater no centavo.

export const CREDITO = "CRÉDITO", DEBITO = "DÉBITO", PIX = "PIX", FORA_DO_BANCO = "FORA DO BANCO";
export const DESCONHECIDO = "DESCONHECIDO", SAIDA = "SAÍDA", IGNORADO = "IGNORADO";
export const GRUPOS_BANCO = [CREDITO, DEBITO, PIX];

const semAcento = (t) => String(t).normalize("NFKD").replace(/[\u0300-\u036f]/g, "");

/** Maiúsculas, sem acento e com espaços simples (para comparar textos). */
export function normaliza(texto) {
  if (texto === null || texto === undefined) return "";
  return semAcento(texto).replace(/\s+/g, " ").trim().toUpperCase();
}

const CANONICOS = Object.fromEntries([CREDITO, DEBITO, PIX, FORA_DO_BANCO, SAIDA, IGNORADO].map((g) => [normaliza(g), g]));
export const grupoCanonico = (t) => CANONICOS[normaliza(t)] || null;

/** Texto decimal ("12.345" ou "-0.005") → centavos, arredondando como o Decimal do Python (meio para o par). */
export function decimalParaCentavos(s) {
  let t = String(s).trim();
  if (/e/i.test(t)) t = Number(t).toFixed(12);
  const neg = t.startsWith("-");
  if (neg || t.startsWith("+")) t = t.slice(1);
  let [ini, fra = ""] = t.split(".");
  ini = ini || "0";
  const base = BigInt(ini + (fra + "00").slice(0, 2));
  const resto = fra.slice(2);
  let c = base;
  if (resto && /[1-9]/.test(resto)) {
    const primeiro = Number(resto[0]);
    const depois = /[1-9]/.test(resto.slice(1));
    if (primeiro > 5 || (primeiro === 5 && depois) || (primeiro === 5 && !depois && base % 2n === 1n)) c += 1n;
  }
  const n = Number(c);
  return neg ? -n : n;
}

/** Centavos → "1.234,56". */
export function brl(c) {
  const neg = c < 0;
  const a = Math.abs(Math.round(c));
  const inteiro = String(Math.floor(a / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return (neg ? "-" : "") + inteiro + "," + String(a % 100).padStart(2, "0");
}
export const reais = (c) => "R$ " + brl(c);

// ------------------------------------------------------------- datas (sempre texto "AAAA-MM-DD")

export function isoData(a, m, d) {
  const x = new Date(Date.UTC(a, m - 1, d));
  if (x.getUTCFullYear() !== a || x.getUTCMonth() !== m - 1 || x.getUTCDate() !== d) return null;
  return `${a}-${String(m).padStart(2, "0")}-${String(d).padStart(2, "0")}`;
}

/** "15/09/2026" ou "15/09/2026 14:17:05" → "2026-09-15" (null se não reconhecer). */
export function dataBr(texto) {
  if (texto === null || texto === undefined) return null;
  const m = /^\s*(\d{1,2})\/(\d{1,2})\/(\d{4})/.exec(String(texto));
  return m ? isoData(+m[3], +m[2], +m[1]) : null;
}

export const fmtData = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

export function somaDias(iso, n) {
  const x = new Date(iso + "T00:00:00Z");
  x.setUTCDate(x.getUTCDate() + n);
  return x.toISOString().slice(0, 10);
}
export const diaDaSemana = (iso) => new Date(iso + "T00:00:00Z").getUTCDay(); // 0 = domingo

export function hojeIso() {
  const d = new Date();
  return isoData(d.getFullYear(), d.getMonth() + 1, d.getDate());
}

/** Escapa texto para pôr dentro de HTML. */
export function esc(t) {
  return String(t ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
}

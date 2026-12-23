// Encartes Rápidos — leitura do preço, da lista colada do WhatsApp e validação do encarte
// (porta de web/encartes_texto.py e de normalizar_item / chave de web/encartes.py e encartes_db.py).
// Preço: aceita "9,98", "9.98", "998" (sem separador e com 3+ dígitos = os 2 últimos são os centavos),
// "R$ 4;98", "1.299,90", "5" (= 5,00). Lista do WhatsApp: nome do produto numa linha e o preço na seguinte
// (ou na mesma linha, no fim). O nome vira Linha 1 / Linha 2 (marca, a maior) / Descrição (peso/volume).

export const UNIDADES = ["UNIDADE", "KG", "CADA", "PACOTE", "CAIXA"];
export const MAX_TEXTO = 60, MAX_ITENS = 300, MAX_COPIAS = 200;

const PRECO_TXT = String.raw`(?:R\s*\$\s*)?\d[\d\s]*(?:[.,;:]\s*\d+)*`;
const RE_SO_PRECO = new RegExp(String.raw`^\s*${PRECO_TXT}\s*$`, "i");
const RE_PRECO_NO_FIM = new RegExp(String.raw`^(?<nome>.*?\D)\s*[-–:=]?\s*(?<preco>R\s*\$\s*\d[\d\s]*(?:[.,;:]\s*\d+)*)\s*$`, "i");
// cabeçalho de mensagem copiada do WhatsApp: "[13/10/2026 09:12] Fulano: texto" ou "13/10/2026 09:12 - Fulano: texto"
const RE_CABECALHO_WPP = /^\s*\[?\d{1,2}\/\d{1,2}(?:\/\d{2,4})?,?\s+\d{1,2}:\d{2}(?::\d{2})?\]?\s*(?:-\s*)?[^:\n]{1,40}:\s*/;
const RE_MEDIDA = /^(?:\d+(?:[.,]\d+)?(?:x\d+(?:[.,]\d+)?)?\s*(?:k?g|gr|grs|gramas?|kgs?|ml|l|lt|lts|litros?|un|und|unid|mt|mts|m|cm|mm|rolos?|pct|fd|cx|c\/\d+)|[a-z]\d+[a-z]\d+|\d+x\d*)$/i;
const UNIDADES_MEDIDA = { g: "G", gr: "G", grs: "G", grama: "G", gramas: "G", kg: "KG", kgs: "KG", ml: "ML", l: "L", lt: "L", lts: "L", litro: "L", litros: "L" };
const CONECTIVOS = new Set(["DE", "DA", "DO", "DAS", "DOS", "E", "C/", "COM", "P/", "PARA", "SEM"]);
const LETRA = /[A-Za-zÀ-ÿ]/;

/** str.splitlines() do Python. */
const linhasPy = (t) => {
  const p = String(t ?? "").split(/\r\n|[\n\r\v\f\x1c\x1d\x1e\x85\u2028\u2029]/);
  if (p.length && p[p.length - 1] === "") p.pop();
  return p;
};
/** str.strip(chars) do Python. */
const tirar = (s, chars) => {
  let i = 0, j = s.length;
  while (i < j && chars.includes(s[i])) i++;
  while (j > i && chars.includes(s[j - 1])) j--;
  return s.slice(i, j);
};

/** Texto do preço → centavos (null se não entender). */
export function lerPreco(texto) {
  let t = String(texto || "").replace(/r\s*\$/gi, "").trim().replaceAll(";", ",").replaceAll(":", ",");
  t = t.replace(/\s+/g, " ");
  if (!t || !/^\d[\d .,]*$/.test(t)) return null;
  t = t.replace(/\s*([.,])\s*/g, "$1");                 // "4 , 98" → "4,98"
  if (t.includes(" ")) {                                // "4 98" → centavos depois do espaço
    const partes = t.split(" ");
    if (partes.length === 2 && partes[1].length === 2 && !t.includes(",") && !t.includes(".")) t = partes[0] + "," + partes[1];
    else return null;
  }
  const seps = [...t].map((c, i) => (c === "." || c === "," ? i : -1)).filter((i) => i >= 0);
  if (!seps.length) return t.length <= 2 ? Number(t) * 100 : Number(t);
  const ult = seps[seps.length - 1];
  let inteiro = t.slice(0, ult);
  const dec = t.slice(ult + 1);
  inteiro = inteiro.replaceAll(".", "").replaceAll(",", "");
  if (dec.length === 3 && seps.length === 1 && t[ult] === ".") return Number(inteiro + dec) * 100;   // "1.299" = mil duzentos…
  if (!dec || dec.length > 2 || (!/^\d+$/.test(inteiro) && inteiro !== "")) return null;
  return Number(inteiro || "0") * 100 + Number(dec.padEnd(2, "0"));
}

/** 129990 → '1.299,90' (sem R$). */
export function formatarPreco(c) {
  const reais = Math.floor(c / 100), cent = c - reais * 100;
  return String(reais).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + String(cent).padStart(2, "0");
}
export const fmtPrecoOuVazio = (c) => (c === null || c === undefined || c === "" ? "" : formatarPreco(c));

const semAcento = (s) => s.normalize("NFD").replace(/\p{Mn}/gu, "");

/** '395gr' → '395G', '2lts' → '2L' (o resto só em maiúsculas). */
function medida(tok) {
  const m = /^(\d+(?:[.,]\d+)?)\s*([a-zA-Z]+)$/.exec(tok);
  if (m && m[2].toLowerCase() in UNIDADES_MEDIDA) return m[1].replaceAll(".", ",") + UNIDADES_MEDIDA[m[2].toLowerCase()];
  return tok.toUpperCase();
}

/** 'leite condensado piracanjuba 395gr' → {l1: 'LEITE CONDENSADO', l2: 'PIRACANJUBA', d1: '395G', d2: '', unidade: 'UNIDADE'}. */
export function separarNome(nome) {
  let toks = nome.replaceAll("*", " ").replaceAll("_", " ").replace(/\s+/g, " ").trim().split(" ");
  toks = toks.filter((t) => t && t !== "-" && t !== "–");
  let unidade = "UNIDADE";
  if (toks.length && ["kg", "/kg", "o kg"].includes(toks[toks.length - 1].toLowerCase())) { unidade = "KG"; toks = toks.slice(0, -1); }
  const juntos = [];
  for (const t of toks) {                                  // junta "500 ml" → "500ml"
    if (juntos.length && /^\d+(?:[.,]\d+)?$/.test(juntos[juntos.length - 1]) && t.toLowerCase() in UNIDADES_MEDIDA) juntos[juntos.length - 1] += t;
    else juntos.push(t);
  }
  toks = juntos;
  let iMed = toks.findIndex((t, i) => i > 0 && RE_MEDIDA.test(t));
  if (iMed < 0) iMed = toks.length;
  const nomes = toks.slice(0, iMed).map((t) => t.toUpperCase()), desc = toks.slice(iMed).map(medida);
  let l1, l2;
  if (nomes.length >= 2 && !CONECTIVOS.has(nomes[nomes.length - 1])) [l1, l2] = [nomes.slice(0, -1).join(" "), nomes[nomes.length - 1]];
  else [l1, l2] = ["", nomes.join(" ")];
  return { l1, l2, d1: desc.join(" "), d2: "", unidade };
}

// ------------------------------------------------------------- difflib (SequenceMatcher / get_close_matches do Python)

function blocosIguais(a, b) {
  const b2j = new Map();
  b.forEach((c, j) => { if (!b2j.has(c)) b2j.set(c, []); b2j.get(c).push(j); });
  const maior = (alo, ahi, blo, bhi) => {
    let [bi, bj, bk] = [alo, blo, 0];
    let j2len = new Map();
    for (let i = alo; i < ahi; i++) {
      const novo = new Map();
      for (const j of b2j.get(a[i]) || []) {
        if (j < blo) continue;
        if (j >= bhi) break;
        const k = (j2len.get(j - 1) || 0) + 1;
        novo.set(j, k);
        if (k > bk) [bi, bj, bk] = [i - k + 1, j - k + 1, k];
      }
      j2len = novo;
    }
    while (bi > alo && bj > blo && a[bi - 1] === b[bj - 1]) { bi--; bj--; bk++; }
    while (bi + bk < ahi && bj + bk < bhi && a[bi + bk] === b[bj + bk]) bk++;
    return [bi, bj, bk];
  };
  const fila = [[0, a.length, 0, b.length]], blocos = [];
  while (fila.length) {
    const [alo, ahi, blo, bhi] = fila.pop();
    const [i, j, k] = maior(alo, ahi, blo, bhi);
    if (k) {
      blocos.push([i, j, k]);
      if (alo < i && blo < j) fila.push([alo, i, blo, j]);
      if (i + k < ahi && j + k < bhi) fila.push([i + k, ahi, j + k, bhi]);
    }
  }
  return blocos;
}
/** SequenceMatcher(None, a, b).ratio() */
export function razao(a, b) {
  const A = Array.from(a), B = Array.from(b), T = A.length + B.length;
  return T ? (2 * blocosIguais(A, B).reduce((s, x) => s + x[2], 0)) / T : 1;
}
function razaoRapida(a, b) {
  const A = Array.from(a), B = Array.from(b), T = A.length + B.length;
  const cont = new Map();
  for (const c of B) cont.set(c, (cont.get(c) || 0) + 1);
  let m = 0;
  for (const c of A) { const n = cont.get(c) || 0; if (n > 0) m++; cont.set(c, n - 1); }
  return T ? (2 * m) / T : 1;
}
/** difflib.get_close_matches(palavra, opcoes, n, corte) */
export function parecidos(palavra, opcoes, n = 3, corte = 0.6) {
  const lp = Array.from(palavra).length, res = [];
  for (const x of opcoes) {
    const lx = Array.from(x).length, T = lx + lp;
    const rqr = T ? (2 * Math.min(lx, lp)) / T : 1;
    if (rqr >= corte && razaoRapida(x, palavra) >= corte) { const r = razao(x, palavra); if (r >= corte) res.push([r, x]); }
  }
  res.sort((p, q) => q[0] - p[0] || (q[1] > p[1] ? 1 : q[1] < p[1] ? -1 : 0));
  return res.slice(0, n).map((p) => p[1]);
}

/** Erro de digitação na marca (ex.: PIRACANJUA × PIRACANJUBA): troca pela forma mais usada (no histórico e na
 * própria lista); empate → a mais comprida (no celular é comum faltar letra). */
function corrigirMarcas(itens, conhecidas, avisos) {
  const contagem = new Map(Object.entries(conhecidas));
  for (const it of itens) if (it.l2) contagem.set(it.l2, (contagem.get(it.l2) || 0) + 1);
  const peso = (c) => contagem.get(c) + (c in conhecidas ? 1000 : 0);
  for (const it of itens) {
    const m = it.l2;
    if (!m || Array.from(m).length < 5) continue;
    const pars = parecidos(m, [...contagem.keys()], 5, 0.86).filter((c) => c !== m && semAcento(c) !== semAcento(m));
    if (!pars.length) continue;
    let melhor = pars[0];
    for (const c of pars.slice(1)) {
      if (peso(c) > peso(melhor) || (peso(c) === peso(melhor) && Array.from(c).length > Array.from(melhor).length)) melhor = c;
    }
    const pm = peso(m), pc = peso(melhor);
    if (pc > pm || (pc === pm && Array.from(melhor).length > Array.from(m).length)) {
      avisos.push(`“${m}” trocado por “${melhor}” (parece erro de digitação — confira).`);
      it.l2 = melhor;
    }
  }
}

/** Lista colada do WhatsApp → [encartes, avisos]. Cada encarte: l1, l2, d1, d2, preco, unidade, validade, copias, origem. */
export function interpretarLista(texto, marcasConhecidas = {}) {
  const itens = [], avisos = [];
  let pendente = null;                    // [nº da linha, nome] esperando o preço
  const novo = (nome, preco, origem) => itens.push({ ...separarNome(nome), preco, validade: "", copias: 1, origem });
  linhasPy(texto || "").forEach((bruta, i) => {
    const n = i + 1;
    const linha = tirar(bruta.replace(RE_CABECALHO_WPP, "").trim(), "*_~").trim();
    if (!linha) return;
    if (RE_SO_PRECO.test(linha)) {
      const preco = lerPreco(linha);
      if (preco === null) avisos.push(`Linha ${n}: “${bruta.trim()}” — não entendi o preço.`);
      else if (pendente === null) avisos.push(`Linha ${n}: preço “${bruta.trim()}” sem produto na linha de cima — ignorado.`);
      else { novo(pendente[1], preco, `${pendente[1]} / ${linha}`); pendente = null; }
      return;
    }
    if (pendente !== null) { avisos.push(`Linha ${pendente[0]}: “${pendente[1]}” ficou sem preço — ignorado.`); pendente = null; }
    const m = RE_PRECO_NO_FIM.exec(linha);
    const preco = m ? lerPreco(m.groups.preco) : null;
    if (m && preco !== null && LETRA.test(m.groups.nome)) novo(tirar(m.groups.nome, " -–:="), preco, linha);
    else if (LETRA.test(linha)) pendente = [n, linha];
    else avisos.push(`Linha ${n}: “${bruta.trim()}” — não entendi.`);
  });
  if (pendente !== null) avisos.push(`Linha ${pendente[0]}: “${pendente[1]}” ficou sem preço — ignorado.`);
  corrigirMarcas(itens, marcasConhecidas || {}, avisos);
  return [itens, avisos];
}

// ------------------------------------------------------------- encarte guardado (normalizar_item / chave)

const texto = (v) => String(v || "").replace(/\s+/g, " ").trim().toUpperCase().slice(0, MAX_TEXTO);
/** int() do Python para as cópias (texto com número inteiro ou número). */
function inteiroPy(v) {
  if (typeof v === "number" && Number.isFinite(v)) return Math.trunc(v);
  if (typeof v === "boolean") return v ? 1 : 0;
  if (typeof v === "string" && /^\s*[+-]?\d+(?:_\d+)*\s*$/.test(v)) return parseInt(v.replaceAll("_", ""), 10);
  return null;
}
function dataValida(t) {
  const m = /^(\d{4})-?(\d{2})-?(\d{2})$/.exec(t);
  if (!m || (t.length !== 10 && t.length !== 8) || (t.length === 10 && (t[4] !== "-" || t[7] !== "-"))) return "";
  const iso = `${m[1]}-${m[2]}-${m[3]}`;
  const d = new Date(iso + "T00:00:00Z");
  return !Number.isNaN(d.getTime()) && d.toISOString().slice(0, 10) === iso ? iso : "";
}

/** Encarte vindo da tela → formato guardado (maiúsculas, preço em centavos, cópias 1..200). */
export function normalizarItem(d) {
  let preco = d.preco;
  if (typeof preco === "string") preco = lerPreco(preco);
  else if (typeof preco === "number" && Number.isFinite(preco) && preco >= 0) preco = Math.trunc(preco);
  else preco = null;
  const c = inteiroPy(d.copias || 1);
  const copias = c === null ? 1 : Math.min(MAX_COPIAS, Math.max(1, c));
  const v = String(d.validade || "").trim();
  return { l1: texto(d.l1), l2: texto(d.l2), d1: texto(d.d1), d2: texto(d.d2), preco, unidade: texto(d.unidade).slice(0, 30),
    validade: v ? dataValida(v) : "", copias };
}

export const CAMPOS = ["l1", "l2", "d1", "d2", "preco", "unidade", "validade"];
/** Igual ao json.dumps do Python: identifica o encarte (textos + preço + unidade, sem validade e cópias). */
export const chave = (it) => "[" + CAMPOS.filter((k) => k !== "validade").map((k) => JSON.stringify(it[k] ?? null)).join(", ") + "]";

export function textoValidade(iso) {
  return iso && iso.length === 10 && iso[4] === "-" && iso[7] === "-" ? `VÁLIDO ATÉ ${iso.slice(8, 10)}/${iso.slice(5, 7)}` : "";
}

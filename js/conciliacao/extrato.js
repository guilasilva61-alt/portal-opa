// Leitor do extrato de conta corrente do Sicoob (PDF com texto) — porta fiel de concilia/leitor_extrato.py.
// O texto do PDF sai pelo pdf.js, montado em linhas como o pdfplumber faz (mesma altura = mesma linha).
import { normaliza, brl, fmtData, isoData, somaDias, SAIDA, IGNORADO } from "../util.js";

const RE_PERIODO = /PER[IÍ]ODO:\s*(\d{2}\/\d{2}\/\d{4})\s*-\s*(\d{2}\/\d{2}\/\d{4})/;
const RE_LANC = /^(\d{2})\/(\d{2})\s+(.+?)\s+(\d{1,3}(?:\.\d{3})*,\d{2})([CD*])$/;
const RE_EMBUTIDO = /(\d{2}\/\d{2}\s+\S.*?\s\d{1,3}(?:\.\d{3})*,\d{2}[CD*])(?=\S|$)/;
const RE_CPF_CNPJ = /^(\*{3}\.\d{3}\.\d{3}-\*{2}|[\d.]+ \d{4}-\d{2})$/;
const CABECALHOS = ["SICOOB", "SISTEMA DE COOPERATIVAS", "PLATAFORMA DE SERVICOS", "COOP.:", "CONTA:",
  "PERIODO:", "HISTORICO DE MOVIMENTACAO", "DATA HISTORICO VALOR"];
const GENERICOS = ["RECEBIMENTO PIX", "TRANSFERENCIA PIX", "PAGAMENTO PIX"];

/** "1.234,56" → 123456 centavos. */
export const valorBr = (t) => Number(t.replace(/\./g, "").replace(",", ""));
const dataBrIso = (t) => { const [d, m, a] = t.split("/").map(Number); return isoData(a, m, d); };

export const valorAssinado = (l) => (l.natureza === "C" ? l.valor : -l.valor);
export function documento(l) {
  for (const d of l.detalhes) if (d.toUpperCase().startsWith("DOC.:")) return d.slice(5).trim();
  return "";
}
/** Nome do pagador/favorecido (ou o complemento, ex. 'SIPAG_Ant._Visa'). */
export function contraparte(l) {
  for (const d of l.detalhes) {
    const nd = normaliza(d);
    if (nd.startsWith("REM.:") || nd.startsWith("FAV.:")) return d.slice(5).trim();
  }
  for (const d of l.detalhes) {
    const nd = normaliza(d);
    if (GENERICOS.includes(nd) || nd.startsWith("DOC.:") || RE_CPF_CNPJ.test(d.trim())) continue;
    return d;
  }
  return "";
}
export const detalhe = (l) => l.detalhes.join(" | ");

export function classificar(l, cfg) {
  if (l.natureza === "D") { l.grupo = SAIDA; return; }
  const h = normaliza(l.historico);
  for (const [texto, grupo] of cfg.extratoRegras) if (h.includes(texto)) { l.grupo = grupo; return; }
  l.grupo = IGNORADO;
  for (const [texto, obs] of cfg.extratoRevisar) if (h.includes(texto)) { l.revisar = obs; return; }
}

/** Separa lançamentos que vieram grudados no fim de outra linha. → [linhas, quantos separados] */
export function separarGrudadas(linhas) {
  const saida = [];
  let n = 0;
  for (const linha of linhas) {
    if (RE_LANC.test(linha)) { saida.push(linha); continue; }
    const partes = [];
    let resto = linha;
    while (resto) {
      const m = RE_EMBUTIDO.exec(resto);
      if (!m) { partes.push(resto); break; }
      if (m.index > 0) partes.push(resto.slice(0, m.index).trim());
      partes.push(m[1]);
      resto = resto.slice(m.index + m[0].length).trim();
    }
    n += partes.length - 1;
    saida.push(...partes.filter(Boolean));
  }
  return [saida, n];
}

/** Interpreta o texto do extrato. → {lancamentos, dias:Set, saldos, avisos} */
export function interpretarTexto(texto, nome, cfg) {
  const avisos = [];
  const av = (nivel, mensagem) => avisos.push({ nivel, origem: nome, mensagem });
  const m = RE_PERIODO.exec(texto);
  if (!m) {
    av("ERRO", "Cabeçalho 'PERÍODO: dd/mm/aaaa - dd/mm/aaaa' não encontrado — arquivo ignorado (é um extrato de conta corrente do Sicoob?)");
    return { lancamentos: [], dias: new Set(), saldos: [], avisos };
  }
  const ini = dataBrIso(m[1]), fim = dataBrIso(m[2]);
  const dias = new Set();
  for (let d = ini; d <= fim; d = somaDias(d, 1)) dias.add(d);
  const anos = [...new Set([+ini.slice(0, 4), +fim.slice(0, 4)])].sort();
  const vespera = somaDias(ini, -1);
  const dataLanc = (dd, mm) => {
    for (const ano of anos) {
      const dt = isoData(ano, +mm, +dd);
      if (dt && vespera <= dt && dt <= fim) return dt;   // o saldo anterior vem com a data da véspera
    }
    return null;
  };

  let linhas = texto.split(/\r\n|\r|\n/).map((l) => l.trim()).filter(Boolean);
  let nGrudadas;
  [linhas, nGrudadas] = separarGrudadas(linhas);
  if (nGrudadas) av("INFO", `${nGrudadas} linha(s) grudada(s) na quebra de página foram separadas automaticamente`);

  const lancs = [];
  const saldoDia = new Map();
  let saldoAnterior = null, atual = null, iniciou = false;
  for (const linha of linhas) {
    const nl = normaliza(linha);
    if (nl === "RESUMO") break;
    if (nl.startsWith("DATA HISTORICO VALOR")) { iniciou = true; atual = null; continue; }
    if (!iniciou || CABECALHOS.some((c) => nl.startsWith(c)) || nl.includes("EXTRATO CONTA CORRENTE")) continue;
    const ml = RE_LANC.exec(linha);
    if (ml) {
      const [, dd, mm, hist, val, nat] = ml;
      const dt = dataLanc(dd, mm);
      const histN = normaliza(hist);
      atual = null;
      if (dt === null) { av("ERRO", `Data ${dd}/${mm} fora do período do extrato — linha ignorada: ${linha}`); continue; }
      if (histN.includes("SALDO")) {
        const v = valorBr(val) * (nat === "D" ? -1 : 1);
        if (histN.includes("BLOQ") || nat === "*") { /* saldo bloqueado: ignora */ }
        else if (histN.includes("SALDO ANTERIOR")) saldoAnterior = [dt, v];
        else if (histN.includes("SALDO DO DIA")) saldoDia.set(dt, v);
        else av("ATENÇÃO", `Linha de saldo não reconhecida (ignorada): ${linha}`);
        continue;
      }
      if (nat === "*") { av("ATENÇÃO", `Lançamento sem C/D (ignorado): ${linha}`); continue; }
      atual = { arquivo: nome, seq: lancs.length + 1, data: dt, historico: hist.trim(), natureza: nat, valor: valorBr(val),
        detalhes: [], grupo: "", revisar: "", situacao: "", venda_ref: "" };
      classificar(atual, cfg);
      lancs.push(atual);
    } else if (/\d{2}\/\d{2}\s.*\d,\d{2}[CD]/.test(linha)) {
      av("ATENÇÃO", `Possível lançamento em formato não reconhecido (ignorado): ${linha}`);
    } else if (atual !== null) {
      atual.detalhes.push(linha);
    } else if (/\d,\d{2}[CD]$/.test(linha)) {
      av("ATENÇÃO", `Linha com valor não reconhecida (ignorada): ${linha}`);
    }
  }

  // Validação: saldo anterior + lançamentos = saldo do dia (dia a dia)
  const saldos = [];
  const porDia = new Map();
  for (const l of lancs) porDia.set(l.data, (porDia.get(l.data) || 0) + valorAssinado(l));
  if (saldoAnterior === null) av("ATENÇÃO", "SALDO ANTERIOR não encontrado — não foi possível validar os saldos");
  else {
    let saldo = saldoAnterior[1];
    for (const dia of [...new Set([...porDia.keys(), ...saldoDia.keys()])].sort()) {
      const movimento = porDia.get(dia) || 0;
      const calculado = saldo + movimento;
      const informado = saldoDia.has(dia) ? saldoDia.get(dia) : null;
      const ok = informado !== null && calculado === informado;
      saldos.push({ arquivo: nome, data: dia, saldo_anterior: saldo, movimento, calculado, informado, ok });
      if (informado === null) av("ATENÇÃO", `${fmtData(dia)}: SALDO DO DIA não encontrado (calculado ${brl(calculado)})`);
      else if (ok) av("INFO", `${fmtData(dia)}: saldo ${brl(saldo)} + movimento ${brl(movimento)} = ${brl(informado)} — confere`);
      else av("ERRO", `${fmtData(dia)}: saldo anterior ${brl(saldo)} + lançamentos ${brl(movimento)} = ${brl(calculado)}, mas o extrato diz ${brl(informado)} (diferença ${brl(calculado - informado)}) — algum lançamento pode não ter sido lido`);
      saldo = informado !== null ? informado : calculado;
    }
  }
  return { lancamentos: lancs, dias, saldos, avisos };
}

// ------------------------------------------------------------- PDF → texto (pdf.js)

export const URL_PDFJS = "https://cdn.jsdelivr.net/npm/pdfjs-dist@4.10.38/build/pdf.min.mjs";
let pdfjs = null;
export async function carregarPdfjs() {
  if (!pdfjs) {
    const lib = await import(URL_PDFJS);
    // o navegador não deixa abrir “worker” direto de outro site: baixa o código e abre a partir de uma cópia local (blob)
    const codigo = await (await fetch(URL_PDFJS.replace("pdf.min.mjs", "pdf.worker.min.mjs"))).text();
    const url = URL.createObjectURL(new Blob([codigo], { type: "text/javascript" }));
    lib.GlobalWorkerOptions.workerPort = new Worker(url, { type: "module" });
    pdfjs = lib;
  }
  return pdfjs;
}

/** Itens de texto de uma página → linhas (como o pdfplumber: mesma altura ±3pt = mesma linha; espaço onde há vão). */
export function linhasDaPagina(itens) {
  const pecas = itens.filter((i) => i.str !== undefined && i.str.trim() !== "")
    .map((i) => ({ x: i.transform[4], y: i.transform[5], w: i.width, t: i.str }));
  pecas.sort((a, b) => b.y - a.y || a.x - b.x);
  const linhas = [];
  for (const p of pecas) {
    const l = linhas.find((x) => Math.abs(x.y - p.y) <= 3);
    if (l) l.pecas.push(p); else linhas.push({ y: p.y, pecas: [p] });
  }
  linhas.sort((a, b) => b.y - a.y);
  return linhas.map((l) => {
    l.pecas.sort((a, b) => a.x - b.x);
    let s = "", fimAnt = null;
    for (const p of l.pecas) {
      if (fimAnt !== null && p.x - fimAnt > 1.5) s += " ";
      s += p.t;
      fimAnt = p.x + p.w;
    }
    return s.replace(/\s+/g, " ").trim();
  }).filter(Boolean);
}

export async function extrairTexto(buf) {
  const lib = await carregarPdfjs();
  const pdf = await lib.getDocument({ data: new Uint8Array(buf), isEvalSupported: false }).promise;
  const paginas = [];
  for (let n = 1; n <= pdf.numPages; n++) {
    const pg = await pdf.getPage(n);
    paginas.push(linhasDaPagina((await pg.getTextContent()).items).join("\n"));
  }
  await pdf.destroy();
  return paginas.join("\n");
}

/** Vários PDFs [{nome, texto}] → resultado único. Um dia já lido em outro extrato não entra de novo. */
export function lerExtratos(arquivos, cfg) {
  const res = { lancamentos: [], dias_cobertos: new Set(), avisos: [], arquivos: [], saldos: [] };
  if (!arquivos.length) res.avisos.push({ nivel: "ATENÇÃO", origem: "Extrato", mensagem: "Nenhum extrato .pdf enviado" });
  for (const a of arquivos) {
    if (a.erro) { res.avisos.push({ nivel: "ERRO", origem: a.nome, mensagem: `Não foi possível ler o PDF: ${a.erro}` }); continue; }
    if (a.texto.trim().length < 50) { res.avisos.push({ nivel: "ERRO", origem: a.nome, mensagem: "PDF sem texto (imagem escaneada?) — não é possível ler" }); continue; }
    let { lancamentos, dias, saldos, avisos } = interpretarTexto(a.texto, a.nome, cfg);
    res.avisos.push(...avisos);
    if (!dias.size) continue;
    res.arquivos.push(a.nome);
    const repetidos = [...dias].filter((d) => res.dias_cobertos.has(d)).sort();
    if (repetidos.length) {
      const pulados = lancamentos.filter((l) => repetidos.includes(l.data));
      res.avisos.push({ nivel: "ATENÇÃO", origem: a.nome, mensagem: `Dia(s) ${repetidos.map(fmtData).join(", ")} já lido(s) em outro extrato — ${pulados.length} lançamento(s) deste arquivo ignorados (sem duplicar)` });
      lancamentos = lancamentos.filter((l) => !repetidos.includes(l.data));
    }
    res.lancamentos.push(...lancamentos);
    dias.forEach((d) => res.dias_cobertos.add(d));
    res.saldos.push(...saldos);
  }
  return res;
}

/** É extrato do Sicoob? (texto da 1ª página) */
export const pareceExtrato = (textoPrimeiraPagina) => {
  const t = normaliza(textoPrimeiraPagina);
  return t.includes("EXTRATO CONTA CORRENTE") && t.includes("PERIODO:");
};

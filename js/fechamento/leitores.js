// Leitores dos relatórios do Siscomsoft usados no Fechamento do mês por seção (porta de fechamento/leitores.py).
// - ENTRADAS: “Compra por Fornecedor / Produto” (.xls antigo, uma aba por página; a nota pode continuar na aba seguinte).
// - SAÍDAS:   “Listagem dos produtos vendidos” (.xlsx; blocos “Data Venda dd/mm/aaaa” com rodapé “Total Itens / Total Geral”).
// - INVENTÁRIO: “Registro de Inventário” de um grupo (.xlsx).
// - CLASSIFICAÇÃO INICIAL: planilha própria com “Código” e “Seção final”.
// As colunas são achadas pelo RÓTULO do cabeçalho: nas linhas de dados o valor costuma vir uma ou duas colunas à
// ESQUERDA do rótulo (células mescladas), então cada valor é ligado ao primeiro rótulo na mesma coluna ou à direita.
// Valores em CENTAVOS (inteiro); quantidades como texto decimal igual ao str(Decimal) do Python. Datas "AAAA-MM-DD".
import { normaliza } from "../util.js";
import { lerPlanilha } from "../planilha.js";

export class ErroLeitura extends Error {}

// ------------------------------------------------------------- Decimal (o suficiente para o que os leitores fazem)

/** Número decimal exato: {neg, m: BigInt ≥ 0, exp} = (−1)^neg × m × 10^exp (igual ao decimal.Decimal). */
export function dec(texto) {
  const t = String(texto).trim();
  const r = /^([+-]?)(\d*)(?:\.(\d*))?(?:[eE]([+-]?\d+))?$/.exec(t);
  if (!r || (!r[2] && !r[3])) return null;
  const frac = r[3] || "";
  return { neg: r[1] === "-", m: BigInt((r[2] || "") + frac || "0"), exp: (r[4] ? parseInt(r[4], 10) : 0) - frac.length };
}
export const decZero = (d) => d.m === 0n;
/** str(Decimal) do Python. */
export function decTexto(d) {
  const digitos = d.m.toString(), esq = d.exp + digitos.length;
  const ponto = d.exp <= 0 && esq > -6 ? esq : 1;
  let inteiro, fracao;
  if (ponto <= 0) { inteiro = "0"; fracao = "." + "0".repeat(-ponto) + digitos; }
  else if (ponto >= digitos.length) { inteiro = digitos + "0".repeat(ponto - digitos.length); fracao = ""; }
  else { inteiro = digitos.slice(0, ponto); fracao = "." + digitos.slice(ponto); }
  const e = esq === ponto ? "" : "E" + (esq - ponto >= 0 ? "+" : "-") + Math.abs(esq - ponto);
  return (d.neg ? "-" : "") + inteiro + fracao + e;
}
const comSinal = (d) => (d.neg ? -d.m : d.m);
/** a + b (b pode ser o inteiro 0 do “or 0” do Python). */
export function decSoma(a, b) {
  const exp = Math.min(a.exp, b.exp);
  const v = comSinal(a) * 10n ** BigInt(a.exp - exp) + comSinal(b) * 10n ** BigInt(b.exp - exp);
  const neg = v < 0n || (v === 0n && a.neg && b.neg);
  return { neg, m: v < 0n ? -v : v, exp };
}
const ZERO = { neg: false, m: 0n, exp: 0 };
export const decNegativo = (d) => d.neg && d.m !== 0n;
export const decNumero = (d) => Number(decTexto(d));

/** str(float) do Python (o suficiente: números comuns de planilha). */
function floatPy(v) {
  if (Number.isInteger(v) && Math.abs(v) < 1e16) return v.toFixed(1);
  let s = String(v);
  if (/e/.test(s)) { const [m, e] = s.split("e"); s = `${m}e${e[0] === "-" ? "-" : "+"}${e.replace(/^[+-]/, "").padStart(2, "0")}`; }
  return s;
}

/** 1.270,00 / 'R$ 780,00' / '0,45' / '08' / 12.5 → decimal; vazio → null. */
export function numero(v) {
  if (v === null || v === undefined || v === "") return null;
  if (typeof v === "number") return dec(Number.isInteger(v) && !Object.is(v, -0) ? String(v) : floatPy(v));
  if (typeof v === "boolean") return dec(v ? "1" : "0");
  if (typeof v === "object" && v.tipo === "f") return dec(floatPy(v.v));
  let t = textoPy(v).trim().replaceAll("R$", "").replaceAll(" ", "");
  if (!t) return null;
  if (t.includes(",")) t = t.replaceAll(".", "").replace(/,/g, ".");
  return dec(t.replace(/_/g, ""));
}
/** decimal × 100, arredondado (meio para cima) → centavos. */
export function centavos(v) {
  const n = numero(v);
  if (n === null) return null;
  const e = n.exp + 2;
  let q;
  if (e >= 0) q = n.m * 10n ** BigInt(e);
  else {
    const p = 10n ** BigInt(-e), resto = n.m % p;
    q = n.m / p + (resto * 2n >= p ? 1n : 0n);
  }
  return Number(n.neg ? -q : q);
}
/** centavos → '1.234,56' */
export function reais(c) {
  const neg = c < 0, a = Math.abs(c), r = Math.floor(a / 100);
  return (neg ? "-" : "") + String(r).replace(/\B(?=(\d{3})+(?!\d))/g, ".") + "," + String(a % 100).padStart(2, "0");
}

// ------------------------------------------------------------- textos e datas

/** str() do Python para o valor da célula. */
function textoPy(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "boolean") return v ? "True" : "False";
  if (typeof v === "number") return Number.isInteger(v) ? String(v) : floatPy(v);
  if (typeof v === "object" && v.tipo === "dt") return `${v.data} ${v.hora}`;
  if (typeof v === "object" && v.tipo === "f") return floatPy(v.v);
  if (typeof v === "object" && v.tipo === "hora") return v.hora;
  return String(v);
}
const ESPACOS = /[\s\x1c-\x1f\x85\xa0\u1680\u2000-\u200a\u2028\u2029\u202f\u205f\u3000]+/g;
/** _txt: float inteiro vira int; espaços simples. */
export function txt(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "number" && Number.isInteger(v)) return String(v);
  if (typeof v === "object" && v.tipo === "f" && Number.isInteger(v.v)) return String(v.v);
  return textoPy(v).replace(ESPACOS, " ").trim();
}
const dois = (n) => String(n).padStart(2, "0");
function dataValida(a, m, d) {
  const x = new Date(Date.UTC(a, m - 1, d));
  return a >= 1 && x.getUTCFullYear() === a && x.getUTCMonth() === m - 1 && x.getUTCDate() === d;
}
/** dd/mm/aaaa (em qualquer lugar do texto) ou data da célula → "AAAA-MM-DD" (null se não tem). */
export function dataBr(v) {
  if (v && typeof v === "object" && v.tipo === "dt") return v.data;
  const m = /(\d{2})\/(\d{2})\/(\d{4})/.exec(textoPy(v));
  if (!m) return null;
  const [d, mm, a] = [+m[1], +m[2], +m[3]];
  if (!dataValida(a, mm, d)) throw new ErroLeitura(`Data inválida no relatório: ${m[0]}.`);
  return `${m[3]}-${m[2]}-${m[1]}`;
}
const br = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;

const RE_PRODUTO = /^\s*(\d+)\s*-\s*([\s\S]+?)\s*$/;
/** '1126 - ABACATE FORTUNA  KG' → ['1126', 'ABACATE FORTUNA KG'] */
export function separarProduto(t) {
  const m = RE_PRODUTO.exec(t || "");
  return m ? [m[1], m[2].split(ESPACOS).filter(Boolean).join(" ")] : ["", ""];
}
function ligarAoRotulo(celulas, rotulos) {
  const saida = {};
  for (const [col, v] of celulas) {
    const alvo = (rotulos.find(([c]) => c >= col) || [])[1];
    if (alvo && !(alvo in saida)) saida[alvo] = v;
  }
  return saida;
}
function depoisDoRotulo(cel, rotulo) {
  const n = normaliza(rotulo);
  for (let k = 0; k < cel.length; k++) if (normaliza(txt(cel[k][1])) === n) return k + 1 < cel.length ? txt(cel[k + 1][1]) : "";
  return "";
}
const ehDigitos = (t) => /^\d+$/.test(t);

/** [aba, nº da linha, [[coluna, valor], …]] só das células preenchidas, aba por aba. */
export function linhasDoArquivo(XLSX, dados, nome) {
  let abas;
  const xls = /\.xls$/i.test(nome);
  try { abas = lerPlanilha(XLSX, dados, { xls }); } catch (e) {
    throw new ErroLeitura(`Não consegui abrir “${nome}” como planilha ${xls ? ".xls" : ".xlsx"} (${e.message || e}).`);
  }
  const saida = [];
  for (const a of abas) {
    a.linhas.forEach((linha, i) => {
      const cel = [];
      // .xls (xlrd): todo número é float — 5 vira “5.0” na quantidade, como no portal antigo
      linha.forEach((v, c) => { if (xls && typeof v === "number") v = { tipo: "f", v }; if (txt(v)) cel.push([c, v]); });
      if (cel.length) saida.push([a.nome, i + 1, cel]);
    });
  }
  return saida;
}

// ------------------------------------------------------------- ENTRADAS

const TOLERANCIA_ARREDONDAMENTO = 5;
const ROTULOS_ITEM_ENTRADA = { "CODIGO": "codigo", "DESCRICAO": "descricao", "REFERENCIA": "referencia", "QTD.": "qtd",
  "IPI": "ipi", "VALOR UNIT.": "unitario", "VLR. ICMS": "icms", "VALOR TOTAL": "total" };
const somaItens = (n) => n.itens.reduce((s, i) => s + i.total, 0);

export function lerEntradas(linhas, nome) {
  const titulo = linhas.slice(0, 3).flatMap(([, , cel]) => cel.map(([, v]) => normaliza(txt(v)))).join(" ");
  if (!titulo.includes("COMPRA POR FORNECEDOR")) throw new ErroLeitura(`“${nome}” não é o relatório “Compra por Fornecedor / Produto” do Siscomsoft.`);
  const notas = [], avisos = [];
  let atual = null, rotulos = [], periodo = [null, null], totalGeralProd = null, totalGeralNota = null;
  for (const [aba, n, cel] of linhas) {
    const textos = cel.map(([, v]) => normaliza(txt(v))), primeiro = textos[0];
    if (textos.includes("PERIODO:")) {
      const datas = cel.map(([, v]) => dataBr(v)).filter(Boolean);
      if (datas.length >= 2) periodo = [datas[0], datas[1]];
      continue;
    }
    if (primeiro === "CODIGO:") {
      const forn = cel.slice(1).map(([, v]) => txt(v));
      atual = { fornecedor_codigo: forn.length ? forn[0] : "", fornecedor: forn.slice(1).join(" "), numero: "", operacao: "", emissao: null, total_produto: 0, total_nota: 0, itens: [] };
      notas.push(atual);
      continue;
    }
    if (primeiro === "NUMERO N.F.:") { if (atual) atual.numero = depoisDoRotulo(cel, "Número N.F.:"); continue; }
    if (atual && !atual.operacao && cel.length === 1 && textos[0] !== "ICMS SUB." && !ehDigitos(textos[0]) && !textos[0].includes("SISCOMSOFT")) {
      atual.operacao = textos[0];
      continue;
    }
    if (primeiro === "DATA EMISSAO:") {
      if (atual) {
        atual.emissao = dataBr(depoisDoRotulo(cel, "Data emissão:"));
        atual.total_produto = centavos(depoisDoRotulo(cel, "Total Produto:")) || 0;
        atual.total_nota = centavos(depoisDoRotulo(cel, "Total Nota:")) || 0;
      }
      continue;
    }
    if (primeiro === "CODIGO" && textos.includes("DESCRICAO")) {
      rotulos = cel.filter(([, v]) => normaliza(txt(v)) in ROTULOS_ITEM_ENTRADA).map(([c, v]) => [c, ROTULOS_ITEM_ENTRADA[normaliza(txt(v))]]);
      continue;
    }
    if (textos.some((t) => t.startsWith("TOTAL GERAL PRODUTOS"))) { totalGeralProd = centavos(depoisDoRotulo(cel, "Total Geral Produtos:")); continue; }
    if (textos.some((t) => t.startsWith("TOTAL GERAL NOTA"))) { totalGeralNota = centavos(depoisDoRotulo(cel, "Total Geral Nota:")); continue; }
    if (ehDigitos(primeiro) && rotulos.length && cel.length >= 3) {
      const d = ligarAoRotulo(cel, rotulos);
      if (!atual) { avisos.push(`${aba}, linha ${n}: item sem nota antes — ignorado.`); continue; }
      const total = centavos(d.total);
      if (total === null) { avisos.push(`${aba}, linha ${n}: item ${txt(d.codigo)} sem “Valor total” — ignorado.`); continue; }
      const q = numero(d.qtd);
      atual.itens.push({ codigo: txt(d.codigo), descricao: txt(d.descricao), referencia: txt(d.referencia),
        qtd: decTexto(q && !decZero(q) ? q : ZERO), unitario: centavos(d.unitario) || 0, icms: centavos(d.icms) || 0, total });
    }
  }
  if (!notas.length) throw new ErroLeitura(`Não encontrei nenhuma nota (“Código:” do fornecedor) em “${nome}”.`);
  const arred = [];
  for (const nota of notas) {
    const dif = somaItens(nota) - nota.total_produto;
    if (Math.abs(dif) > TOLERANCIA_ARREDONDAMENTO) avisos.push(`NF ${nota.numero} (${nota.fornecedor}): itens somam ${reais(somaItens(nota))}, “Total Produto” diz ${reais(nota.total_produto)}.`);
    else if (dif) arred.push(dif);
  }
  if (arred.length) avisos.push(`Arredondamento do Siscomsoft: ${arred.length} nota(s) com os itens somando ${reais(arred.reduce((a, b) => a + b, 0))} diferente do “Total Produto” (centavos, sem problema).`);
  const totalProdutos = notas.reduce((s, x) => s + x.total_produto, 0);
  if (totalGeralProd === null) avisos.push("Não encontrei o “Total Geral Produtos” no fim do relatório (arquivo cortado?).");
  else if (totalProdutos !== totalGeralProd) avisos.push(`Soma das notas ${reais(totalProdutos)} ≠ “Total Geral Produtos” ${reais(totalGeralProd)} — o arquivo pode estar incompleto.`);
  return { notas, periodo, total_geral_produtos: totalGeralProd, total_geral_nota: totalGeralNota, avisos };
}
export const itensDasEntradas = (e) => e.notas.flatMap((n) => n.itens);
export const totalProdutos = (e) => e.notas.reduce((s, n) => s + n.total_produto, 0);
export const fornecedoresDasEntradas = (e) => new Set(e.notas.map((n) => n.fornecedor_codigo));

// ------------------------------------------------------------- SAÍDAS

const ROTULOS_SAIDA = { "PRODUTO": "produto", "MARCA": "marca", "QTD.": "qtd", "CUSTO AQUISICAO": "custo_un",
  "PRC. VENDA": "preco", "LUCRO": "lucro", "TOTAL CST. AQ.": "custo", "TOTAL": "total", "%M": "margem" };
const TOLERANCIA_RODAPE = 200;
const tirarAspas = (s) => s.replace(/^'+|'+$/g, "");

export function lerSaidas(linhas, nome) {
  const titulo = linhas.slice(0, 3).flatMap(([, , cel]) => cel.map(([, v]) => normaliza(txt(v)))).join(" ");
  if (!titulo.includes("LISTAGEM DOS PRODUTOS VENDIDOS")) throw new ErroLeitura(`“${nome}” não é a “Listagem dos produtos vendidos” do Siscomsoft.`);
  let rotulos = [], dia = null, periodo = [null, null], totalRodape = null;
  const avisos = [], porChave = new Map(), dias = new Map();
  for (const [, n, cel] of linhas) {
    const primeiro = txt(cel[0][1]), p = normaliza(primeiro);
    if (cel.some(([, v]) => normaliza(txt(v)) === "PERIODO:")) {
      const datas = cel.map(([, v]) => txt(v)).join(" ").match(/\d{2}\/\d{2}\/\d{4}/g) || [];
      if (datas.length >= 2) periodo = [dataBr(datas[0]), dataBr(datas[1])];
      continue;
    }
    if (p === "PRODUTO") {
      rotulos = cel.filter(([, v]) => normaliza(tirarAspas(txt(v))) in ROTULOS_SAIDA).map(([c, v]) => [c, ROTULOS_SAIDA[normaliza(tirarAspas(txt(v)))]]);
      continue;
    }
    if (p.startsWith("DATA VENDA")) {
      dia = dataBr(primeiro);
      if (!dias.has(dia)) dias.set(dia, { total: 0, custo: 0, itens: 0, rodape_total: null, rodape_itens: null });
      continue;
    }
    if (p.startsWith("TOTAL ITENS")) {
      const mi = /(\d+)/.exec(primeiro);
      const tg = (cel.map(([, v]) => txt(v)).find((t) => normaliza(t).startsWith("TOTAL GERAL"))) || "";
      const valor = tg.includes(":") ? centavos(tg.slice(tg.indexOf(":") + 1)) : null;
      if (dia !== null && dias.get(dia).rodape_total === null) Object.assign(dias.get(dia), { rodape_total: valor, rodape_itens: mi ? parseInt(mi[1], 10) : null });
      else totalRodape = valor;
      continue;
    }
    const [codigo, descricao] = separarProduto(primeiro);
    if (codigo && dia !== null && rotulos.length) {
      const d = ligarAoRotulo(cel.slice(1), rotulos);
      const total = centavos(d.total), custo = centavos(d.custo);
      if (total === null) { avisos.push(`Linha ${n}: ${codigo} sem “Total” — ignorada.`); continue; }
      const k = `${dia}|${codigo}`, q = numero(d.qtd);
      if (porChave.has(k)) {
        const v = porChave.get(k);
        v._qtd = q && !decZero(q) ? decSoma(v._qtd, q) : decSoma(v._qtd, ZERO_INT);
        v.total += total; v.custo += custo || 0; v.linhas += 1;
      } else porChave.set(k, { data: dia, codigo, descricao, _qtd: q && !decZero(q) ? q : ZERO, total, custo: custo || 0, linhas: 1 });
      const x = dias.get(dia);
      x.total += total; x.custo += custo || 0; x.itens += 1;
    }
  }
  if (!porChave.size) throw new ErroLeitura(`Não encontrei vendas (“Data Venda” + linhas “código - produto”) em “${nome}”.`);
  for (const [d, x] of [...dias.entries()].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (x.rodape_total === null) avisos.push(`${br(d)}: sem rodapé “Total Geral” (dia cortado?).`);
    else if (Math.abs(x.total - x.rodape_total) > TOLERANCIA_RODAPE) avisos.push(`${br(d)}: soma das linhas ${reais(x.total)} ≠ rodapé ${reais(x.rodape_total)}.`);
    if (x.rodape_itens !== null && x.rodape_itens !== x.itens) avisos.push(`${br(d)}: ${x.itens} linhas lidas, rodapé diz ${x.rodape_itens}.`);
  }
  const vendas = [...porChave.values()].sort((a, b) => (a.data !== b.data ? (a.data < b.data ? -1 : 1) : a.codigo < b.codigo ? -1 : a.codigo > b.codigo ? 1 : 0))
    .map(({ _qtd, ...v }) => ({ ...v, qtd: decTexto(_qtd) }));
  const total = vendas.reduce((s, v) => s + v.total, 0);
  if (totalRodape !== null && Math.abs(total - totalRodape) > TOLERANCIA_RODAPE * Math.max(1, dias.size)) avisos.push(`Total das linhas ${reais(total)} ≠ total geral do rodapé ${reais(totalRodape)}.`);
  return { vendas, periodo, dias: Object.fromEntries(dias), total_rodape: totalRodape, avisos };
}
// “v.qtd += numero(...) or 0”: o 0 inteiro do Python tem expoente 0
const ZERO_INT = { neg: false, m: 0n, exp: 0 };
export const totalSaidas = (s) => s.vendas.reduce((a, v) => a + v.total, 0);
export const custoSaidas = (s) => s.vendas.reduce((a, v) => a + v.custo, 0);
export const nLinhasSaidas = (s) => s.vendas.reduce((a, v) => a + v.linhas, 0);

// ------------------------------------------------------------- INVENTÁRIO

const ROTULOS_INV = { "PRODUTO": "produto", "TIPO": "tipo", "NCM": "ncm", "UND.": "und", "TRIB.": "trib", "ESTOQUE": "estoque", "PRECO CUSTO": "custo", "TOTAL": "total" };

export function lerInventario(linhas, nome) {
  const titulo = linhas.slice(0, 2).flatMap(([, , cel]) => cel.map(([, v]) => normaliza(txt(v)))).join(" ");
  if (!titulo.includes("REGISTRO DE INVENTARIO")) throw new ErroLeitura(`“${nome}” não é um “Registro de Inventário” do Siscomsoft.`);
  let rotulos = [], dataInv = null, totalRodape = null, qtdRodape = null;
  const itens = [], avisos = [];
  for (const [, , cel] of linhas) {
    const textos = cel.map(([, v]) => normaliza(txt(v)));
    if (textos.includes("DATA DESTE INVENTARIO:")) { dataInv = dataBr(depoisDoRotulo(cel, "Data deste inventário:")); continue; }
    if (textos.includes("PRODUTO") && textos.includes("ESTOQUE")) {
      rotulos = cel.filter(([, v]) => normaliza(txt(v)) in ROTULOS_INV).map(([c, v]) => [c, ROTULOS_INV[normaliza(txt(v))]]);
      continue;
    }
    if (textos.includes("TOTAL GERAL:")) { totalRodape = centavos(depoisDoRotulo(cel, "Total Geral:")); continue; }
    const m = /^QTD\. PRODUTO (\d+)/.exec(textos[0]);
    if (m) { qtdRodape = parseInt(m[1], 10); continue; }
    const [codigo, descricao] = separarProduto(txt(cel[0][1]));
    if (codigo && rotulos.length) {
      const d = ligarAoRotulo(cel.slice(1), rotulos), est = numero(d.estoque);
      itens.push({ codigo, descricao, ncm: txt(d.ncm), unidade: txt(d.und), estoque: decTexto(est && !decZero(est) ? est : ZERO),
        negativo: !!(est && decNegativo(est)), custo: centavos(d.custo) || 0, total: centavos(d.total) || 0 });
    }
  }
  if (!itens.length) throw new ErroLeitura(`Não encontrei produtos (“código - descrição”) em “${nome}”.`);
  const soma = itens.reduce((s, i) => s + i.total, 0);
  if (qtdRodape !== null && qtdRodape !== itens.length) avisos.push(`Li ${itens.length} produtos, o rodapé diz ${qtdRodape}.`);
  if (totalRodape !== null && Math.abs(soma - totalRodape) > Math.max(100, itens.length)) avisos.push(`Soma das linhas ${reais(soma)} ≠ “Total Geral” ${reais(totalRodape)}.`);
  const negativos = itens.filter((i) => i.negativo);
  return { itens, data: dataInv, total_rodape: totalRodape, qtd_rodape: qtdRodape, avisos, soma,
    total: totalRodape !== null ? totalRodape : soma, negativos };
}

// ------------------------------------------------------------- CLASSIFICAÇÃO INICIAL

export function lerClassificacaoInicial(XLSX, dados, nome) {
  let abas;
  try { abas = lerPlanilha(XLSX, dados); } catch (e) { throw new ErroLeitura(`Não consegui abrir “${nome}” como planilha .xlsx (${e.message || e}).`); }
  abas = [...abas].sort((a, b) => (normaliza(a.nome) !== "VENDAS POR PRODUTO") - (normaliza(b.nome) !== "VENDAS POR PRODUTO"));
  for (const a of abas) {
    let colCod = null, colSec = null;
    const pares = new Map();
    for (const row of a.linhas) {
      const textos = row.map((v) => normaliza(txt(v)));
      if (colCod === null) {
        const cod = textos.map((t, i) => (["CODIGO", "COD.", "COD", "CODIGO PRODUTO"].includes(t) ? i : -1)).filter((i) => i >= 0);
        let sec = textos.map((t, i) => (t === "SECAO FINAL" ? i : -1)).filter((i) => i >= 0);
        if (!sec.length) sec = textos.map((t, i) => (t === "SECAO" ? i : -1)).filter((i) => i >= 0);
        if (cod.length && sec.length) [colCod, colSec] = [cod[0], sec[0]];
        continue;
      }
      const codigo = txt(colCod < row.length ? row[colCod] : null), secao = txt(colSec < row.length ? row[colSec] : null).toUpperCase();
      if (codigo && secao && ehDigitos(codigo)) pares.set(codigo, secao);
    }
    if (pares.size) return Object.fromEntries(pares);
  }
  throw new ErroLeitura(`Não achei as colunas “Código” e “Seção final” em “${nome}”.`);
}

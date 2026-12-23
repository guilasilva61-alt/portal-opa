// Classificação dos produtos por seção e resumo do mês (porta de fechamento/classificacao.py e fechamento/resumo.py).
// Prioridade (a primeira que achar vence): 1. correção manual por código; 2. inventário por grupo; 3. classificação
// inicial (planilha); 4. fornecedor que só vende uma seção; 5. palavras-chave no nome (a primeira regra que casar);
// 6. “SEM SEÇÃO” — vai para a tela de revisar.
// Resumo: notas de USO E CONSUMO vão inteiras para a seção USO E CONSUMO (fora da margem); BONIFICAÇÃO não entra nas
// compras (aparece separada). Mapas (Map) guardam a ordem como os dicionários do Python.
import { REGRAS_PADRAO } from "./regras_padrao.js";
export { SECOES_PADRAO, REGRAS_PADRAO } from "./regras_padrao.js";

export const SEM_SECAO = "SEM SEÇÃO", USO_CONSUMO = "USO E CONSUMO";
export const ORIGENS = { correcao: "corrigido à mão", inventario: "inventário do grupo", inicial: "classificação inicial",
  fornecedor: "fornecedor de uma seção só", palavra: "palavra no nome", "": "sem seção" };

/** Maiúsculas, sem acento e com espaços simples (“Almôndega” → “ALMONDEGA”); só ASCII, como o Python. */
export function normalizar(t) {
  const a = String(t || "").normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
  return a.toUpperCase().replace(/[\s\x1c-\x1f]+/g, " ").trim();
}
const escapar = (s) => s.replace(/[.*+?^${}()|[\]\\\/-]/g, "\\$&");
function termoRegex(termo) {
  const t = normalizar(termo);
  return new RegExp("(?<![A-Z0-9])" + escapar(t) + (t.replaceAll(" ", "").length <= 4 ? "(?![A-Z0-9])" : ""));
}

export class Regra {
  constructor(secao, termos, id = null) {
    this.secao = secao; this.termos = termos; this.id = id;
    this.padroes = termos.split("+").filter((x) => x.trim()).map(termoRegex);
  }
  casa(nome) { return this.padroes.length > 0 && this.padroes.every((p) => p.test(nome)); }
}
export const regrasPadrao = () => REGRAS_PADRAO.map(([s, t]) => new Regra(s, t));

/** [seção, regra] da primeira regra que casa com o nome (["", null] se nenhuma). */
export function secaoPorPalavra(descricao, regras) {
  const nome = normalizar(descricao);
  for (const r of regras) if (r.casa(nome)) return [r.secao, r];
  return ["", null];
}

/** produtos = Map(código → descrição); fornecedores = Map(código → Set de fornecedores). → Map(código → classificado) */
export function classificar(produtos, { correcoes = {}, inventario = {}, inicial = {}, fornecedores = new Map(), regras = null, minProdutosFornecedor = 3 } = {}) {
  regras = regras === null ? regrasPadrao() : regras;
  const tem = (o, k) => Object.prototype.hasOwnProperty.call(o, k);
  const out = new Map(), pendentes = [];
  for (const [cod, desc] of produtos) {
    const achou = [["correcao", correcoes], ["inventario", inventario], ["inicial", inicial]].find(([, f]) => tem(f, cod));
    if (achou) out.set(cod, { codigo: cod, descricao: desc, secao: achou[1][cod], origem: achou[0], detalhe: "" });
    else pendentes.push(cod);
  }
  const porPalavra = new Map();
  for (const cod of pendentes) porPalavra.set(cod, secaoPorPalavra(produtos.get(cod), regras));
  const secoesForn = new Map();
  for (const [cod, forns] of fornecedores) {
    const s = out.has(cod) ? out.get(cod).secao : (porPalavra.get(cod) || [""])[0];
    for (const f of forns) {
      if (!secoesForn.has(f)) secoesForn.set(f, new Map());
      const c = secoesForn.get(f), k = s || SEM_SECAO;
      c.set(k, (c.get(k) || 0) + 1);
    }
  }
  const fornUnico = new Map();
  for (const [f, c] of secoesForn) {
    const com = [...c.entries()].filter(([s]) => s !== SEM_SECAO);
    if (com.length === 1 && com[0][1] >= minProdutosFornecedor) fornUnico.set(f, com[0][0]);
  }
  for (const cod of pendentes) {
    const desc = produtos.get(cod), forns = [...(fornecedores.get(cod) || [])];
    const unicos = new Set(forns.filter((f) => fornUnico.has(f)).map((f) => fornUnico.get(f)));
    if (unicos.size === 1) {
      const sec = [...unicos][0];
      out.set(cod, { codigo: cod, descricao: desc, secao: sec, origem: "fornecedor", detalhe: forns.find((f) => fornUnico.get(f) === sec) });
      continue;
    }
    const [s, r] = porPalavra.get(cod);
    out.set(cod, s ? { codigo: cod, descricao: desc, secao: s, origem: "palavra", detalhe: r.termos } : { codigo: cod, descricao: desc, secao: SEM_SECAO, origem: "", detalhe: "" });
  }
  return out;
}

// ------------------------------------------------------------- resumo do mês

export const operacaoUsoConsumo = (op) => String(op || "").toUpperCase().includes("USO E CONSUMO");
export const operacaoBonificacao = (op) => String(op || "").toUpperCase().includes("BONIFICA");

const novaLinha = (secao, foraMargem = false) => ({ secao, vendas: 0, custo: 0, compras: 0, bonificacao: 0, produtos: 0, fora_margem: foraMargem, pct_vendas: null });
export const lucro = (l) => l.vendas - l.custo;
export const margem = (l) => (l.vendas ? (lucro(l) / l.vendas) * 100 : null);
export const comprasSobreVendas = (l) => (l.vendas ? (l.compras / l.vendas) * 100 : null);

const diasNoMes = (a, m) => new Date(Date.UTC(a, m, 0)).getUTCDate();
/** Aviso quando o relatório não cobre o mês inteiro. */
export function periodoParcial(mes, ini, fim) {
  if (!ini || !fim) return null;
  const a = +mes.slice(0, 4), m = +mes.slice(5, 7);
  const primeiro = `${mes}-01`, ultimo = `${mes}-${String(diasNoMes(a, m)).padStart(2, "0")}`;
  if (ini > primeiro || fim < ultimo) return `${ini.slice(8, 10)}/${ini.slice(5, 7)} a ${fim.slice(8, 10)}/${fim.slice(5, 7)}/${fim.slice(0, 4)}`;
  return null;
}

/** vendas = [{codigo, descricao, total, custo}]; itens = itens de entrada com os dados da nota ({id, codigo, descricao,
 * total, operacao, fornecedor}). */
export function calcular(mes, vendas, itens, { secoes, foraMargem, correcoes, inventario, inicial, regras }) {
  const produtos = new Map(), vpp = new Map();
  for (const v of vendas) {
    produtos.set(v.codigo, v.descricao);
    if (!vpp.has(v.codigo)) vpp.set(v.codigo, { descricao: v.descricao, vendas: 0, custo: 0 });
    const p = vpp.get(v.codigo);
    p.vendas += v.total; p.custo += v.custo;
  }
  const fornecedores = new Map(), cpp = new Map();
  for (const it of itens) {
    if (!produtos.has(it.codigo)) produtos.set(it.codigo, it.descricao);
    if (!operacaoUsoConsumo(it.operacao)) {
      if (!fornecedores.has(it.codigo)) fornecedores.set(it.codigo, new Set());
      fornecedores.get(it.codigo).add(it.fornecedor);
    }
  }
  const cl = classificar(produtos, { correcoes, inventario, inicial, fornecedores, regras });
  const ordem = [...secoes, ...[USO_CONSUMO, SEM_SECAO].filter((s) => !secoes.includes(s))];
  const linhas = new Map(ordem.map((s) => [s, novaLinha(s, foraMargem.has(s))]));
  const lin = (s) => { if (!linhas.has(s)) linhas.set(s, novaLinha(s, foraMargem.has(s))); return linhas.get(s); };
  for (const [cod, p] of vpp) { const l = lin(cl.get(cod).secao); l.vendas += p.vendas; l.custo += p.custo; }
  const secaoItem = new Map();
  for (const it of itens) {
    const s = operacaoUsoConsumo(it.operacao) ? USO_CONSUMO : cl.get(it.codigo).secao;
    secaoItem.set(it.id, s);
    if (operacaoBonificacao(it.operacao)) lin(s).bonificacao += it.total;
    else { lin(s).compras += it.total; cpp.set(it.codigo, (cpp.get(it.codigo) || 0) + it.total); }
  }
  const contagem = new Map();
  for (const [cod, k] of cl) { if (!contagem.has(k.secao)) contagem.set(k.secao, new Set()); contagem.get(k.secao).add(cod); }
  for (const [s, cods] of contagem) lin(s).produtos = cods.size;
  const total = novaLinha("TOTAL");
  for (const l of linhas.values()) {
    total.compras += l.compras; total.bonificacao += l.bonificacao; total.produtos += l.produtos;
    if (!l.fora_margem) { total.vendas += l.vendas; total.custo += l.custo; }
  }
  for (const l of linhas.values()) l.pct_vendas = total.vendas && !l.fora_margem ? (l.vendas / total.vendas) * 100 : null;
  const mostrar = [...linhas.values()].filter((l) => l.vendas || l.compras || l.bonificacao || l.produtos);
  return { mes, linhas: mostrar, total, classificacao: cl, vendas_por_produto: vpp, compras_por_produto: cpp, secao_do_item: secaoItem,
    linha: (s) => mostrar.find((l) => l.secao === s) || null };
}

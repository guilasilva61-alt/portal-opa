// Painel gerencial — dados (porta de web/gerencial_db.py e web/gerencial_dados.py). Só LÊ os outros módulos.
// Nuvem: ger_perdas/{n}, ger_despesas/{n} (exclusão lógica), ger_config/metas {mapa: {"chave|seção": valor}},
// ger_config/setor_secao {mapa: {setor normalizado: seção ou GERAL}}, ger_fotos/{id} (foto da perda, em partes).
// Dados marcados como TESTE ficam de fora. A classificação por seção é sempre a do mês inteiro (Fechamento do mês).
import { banco, proximoNumero, agora, gravarGrande, lerGrande } from "../../banco.js";
import * as sessao from "../../sessao.js";
import { montarConfig } from "../../config.js";
import * as I from "../../gerencial/calculos.js";
import { normalizar, SEM_SECAO, operacaoBonificacao } from "../../fechamento/classificacao.js";
import * as fd from "../fechamento/dados.js";

export const MOTIVOS_PERDA = ["vencido", "avariado", "furto/sumiço", "consumo interno", "degustação", "transformação p/ manuseado", "outros"];
export const TIPOS_DESPESA = ["FIXA", "VARIÁVEL"];
export const METAS = { vendas_mes: "Vendas do mês (R$)", margem_min: "Margem bruta mínima (%)", perda_max: "Perda máxima (% da venda)", mc_min: "Margem de contribuição mínima (%)" };
export const RATEIOS = { vendas: "Proporcional às vendas das seções", manual: "Manual (% por seção)" };
export const CARTOES = ["CRÉDITO", "DÉBITO"];
export const DRE_CURTOS = ["Vendas", "Custo", "L. bruto", "Perdas", "Folha set.", "Desp. var.", "Cartão", "M. contrib.", "Folha ger.", "Desp. fixas", "Resultado"];
const FOLHA_VAZIA = { por_setor: [], direto: {}, geral: 0, rateado: {}, final: {}, total: 0 };
const PER = "ger_perdas", DES = "ger_despesas", CFG = "ger_config";
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
const somaV = (l, f = (x) => x) => l.reduce((a, x) => a + f(x), 0);

// ------------------------------------------------------------- memória curta (o painel lê muita coisa; evita repetir no mesmo minuto)

const cache = new Map();
async function lembrar(k, fn, ms = 60000) {
  const c = cache.get(k);
  if (c && Date.now() - c.em < ms) return c.p;
  const p = fn();
  cache.set(k, { p, em: Date.now() });
  p.catch(() => cache.delete(k));
  return p;
}
export const esquecer = () => cache.clear();

// ------------------------------------------------------------- perdas

export async function criarPerda(d, origem = "tela") {
  const id = await proximoNumero(PER), t = agora(), por = quem();
  await banco.gravar(PER, String(id), { id, data: d.data, codigo: d.codigo, descricao: d.descricao, secao: d.secao, qtd: String(d.qtd), custo_unit: d.custo_unit,
    valor: d.valor, motivo: d.motivo, responsavel: d.responsavel || "", observacao: d.observacao || "", foto: d.foto || "", origem,
    criado_por: por, criado_em: t, atualizado_em: t, excluido: false });
  await sessao.auditar("perda", id, "criar", { data: d.data, codigo: d.codigo, descricao: d.descricao, secao: d.secao, qtd: String(d.qtd), valor: d.valor, motivo: d.motivo });
  esquecer();
  return id;
}
export async function criarPerdas(lista) { for (const d of lista) await criarPerda(d, "planilha"); return lista.length; }
export async function perda(id) { const p = await banco.obter(PER, String(id)); return p && !p.excluido ? p : null; }
export async function perdas(ini, fim) {
  return lembrar(`perdas|${ini}|${fim}`, async () => (await banco.listar(PER, [["data", ">=", ini], ["data", "<=", fim]])).filter((p) => !p.excluido)
    .sort((a, b) => (a.data !== b.data ? (a.data < b.data ? 1 : -1) : b.id - a.id)));
}
export async function excluirPerda(id) {
  const p = await perda(id);
  if (!p) return false;
  await banco.atualizar(PER, String(id), { excluido: true, atualizado_em: agora() });
  await sessao.auditar("perda", id, "excluir", { data: p.data, codigo: p.codigo, descricao: p.descricao, valor: p.valor, motivo: p.motivo });
  esquecer();
  return true;
}
/** Foto da perda: guardada no banco (em partes) e só aberta por quem usa o painel. */
export async function salvarFoto(arquivo) {
  const buf = new Uint8Array(await arquivo.arrayBuffer());
  let bin = "";
  for (let i = 0; i < buf.length; i += 0x8000) bin += String.fromCharCode(...buf.subarray(i, i + 0x8000));
  const id = `foto_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;
  await gravarGrande("ger_fotos", id, { tipo: arquivo.type || "image/jpeg", nome: arquivo.name, b64: btoa(bin) }, { criado_em: agora() });
  return id;
}
export async function abrirFoto(id) {
  const f = await lerGrande("ger_fotos", id);
  if (!f) throw new Error("Foto não encontrada.");
  const bin = atob(f.b64), b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  window.open(URL.createObjectURL(new Blob([b], { type: f.tipo })), "_blank");
}

// ------------------------------------------------------------- produtos (busca para as perdas)

const MESES_CATALOGO = 3;
/** Produtos dos relatórios do Siscomsoft (vendas e notas dos últimos meses importados), com o custo unitário da última venda
 * (custo ÷ quantidade; sem venda, o unitário da última nota) e a seção pela classificação de agora. */
export async function catalogo(q = "", codigos = null, limite = 20) {
  const base = await lembrar("catalogo", async () => {
    const ms = (await fd.meses()).slice(0, MESES_CATALOGO).map((m) => m.mes);
    const nomes = new Map(), venda = new Map(), nota = new Map();
    for (const m of ms) {
      for (const v of await fd.vendas(m)) {
        if (!nomes.has(v.codigo)) nomes.set(v.codigo, v.descricao);
        const qn = Number(v.qtd);
        if (qn > 0) { const a = venda.get(v.codigo); if (!a || v.data > a.data || (v.data === a.data && (v.id || 0) > (a.id || 0))) venda.set(v.codigo, v); }
      }
      for (const it of await fd.itensEntrada(m)) {
        if (!nomes.has(it.codigo)) nomes.set(it.codigo, it.descricao);
        const a = nota.get(it.codigo); if (!a || (it.id || 0) > (a.id || 0)) nota.set(it.codigo, it);
      }
    }
    return { nomes, venda, nota };
  }, 300000);
  let cods;
  if (codigos) cods = codigos.filter((c) => base.nomes.has(c));
  else {
    const qn = normalizar(q);
    if (!qn) return [];
    cods = [...base.nomes.keys()].filter((c) => c === qn || normalizar(base.nomes.get(c)).includes(qn))
      .sort((a, b) => (a !== qn) - (b !== qn) || (base.nomes.get(a) < base.nomes.get(b) ? -1 : base.nomes.get(a) > base.nomes.get(b) ? 1 : 0))
      .slice(0, limite);
  }
  const custo = (c) => {
    const v = base.venda.get(c);
    if (v) {                              // custo ÷ qtd, meio para cima (exato, sem erro de vírgula)
      const [i, f = ""] = String(Number(v.qtd)).split("."), esc = 10n ** BigInt(f.length), n = BigInt(i) * esc + BigInt(f || "0");
      const num = BigInt(v.custo) * esc, s = num < 0n ? -1n : 1n, a = num < 0n ? -num : num;
      return Number(s * ((2n * a + n) / (2n * n)));
    }
    const n = base.nota.get(c);
    return n ? n.unitario : 0;
  };
  const [cor, inv, ini, regras] = await Promise.all([fd.correcoes(), fd.inventario(), fd.inicial(), fd.regrasObjetos()]);
  const { classificar } = await import("../../fechamento/classificacao.js");
  const cl = classificar(new Map(cods.map((k) => [k, base.nomes.get(k)])), { correcoes: cor, inventario: inv, inicial: ini, regras });
  const { reais } = await import("../../fechamento/leitores.js");
  return cods.map((k) => { const c = custo(k); return { codigo: k, descricao: base.nomes.get(k), secao: cl.get(k).secao, custo_unit: c, custo_txt: reais(c) }; });
}
/** "2,5" / "2.5" / "1.234,5" → número > 0; inválido → null. */
export function lerQtd(txt) {
  let t = String(txt || "").trim().replaceAll(" ", "");
  if (!t) return null;
  if (t.includes(",")) t = t.replaceAll(".", "").replace(",", ".");
  if (!/^\d*\.?\d+$/.test(t) && !/^\d+\.$/.test(t)) return null;
  const q = Number(t);
  if (t.startsWith(".")) t = "0" + t;
  if (t.endsWith(".")) t = t.slice(0, -1);
  return q > 0 ? t.replace(/^0+(?=\d)/, "") : null;
}
/** Valor da perda = qtd × custo unitário, arredondado meio para cima (centavos). */
export function valorDaPerda(qtdTxt, custoUnit) {
  const [i, f = ""] = String(qtdTxt).split("."), escala = 10n ** BigInt(f.length);
  const n = BigInt(i || "0") * escala + BigInt(f || "0"), v = n * BigInt(custoUnit);
  return Number((v * 2n + escala) / (2n * escala));
}

// ------------------------------------------------------------- despesas

export async function criarDespesa(d) {
  const id = await proximoNumero(DES), t = agora();
  await banco.gravar(DES, String(id), { id, competencia: d.competencia, data: d.data || null, descricao: d.descricao, categoria: d.categoria || "", empresa: d.empresa || "",
    valor: d.valor, tipo: d.tipo, rateio: d.rateio, pcts: d.pcts || {}, criado_por: quem(), criado_em: t, atualizado_em: t, excluido: false });
  await sessao.auditar("despesa", id, "criar", { competencia: d.competencia, descricao: d.descricao, valor: d.valor, tipo: d.tipo, rateio: d.rateio, pcts: d.pcts || {} });
  esquecer();
  return id;
}
export async function despesa(id) { const x = await banco.obter(DES, String(id)); return x && !x.excluido ? x : null; }
export async function despesas(competencia) {
  return lembrar(`despesas|${competencia}`, async () => (await banco.listar(DES, [["competencia", "==", competencia]])).filter((x) => !x.excluido)
    .sort((a, b) => (a.tipo !== b.tipo ? (a.tipo < b.tipo ? -1 : 1) : a.descricao !== b.descricao ? (a.descricao < b.descricao ? -1 : 1) : a.id - b.id)));
}
export async function alterarDespesa(id, d) {
  const antes = await despesa(id);
  if (!antes) return false;
  const campos = ["competencia", "data", "descricao", "categoria", "empresa", "valor", "tipo", "rateio", "pcts"];
  const novo = Object.fromEntries(campos.map((k) => [k, d[k] ?? (k === "pcts" ? {} : k === "data" ? null : "")]));
  const mudou = campos.filter((k) => JSON.stringify(antes[k]) !== JSON.stringify(novo[k]));
  if (!mudou.length) return false;
  await banco.atualizar(DES, String(id), { ...novo, atualizado_em: agora() });
  await sessao.auditar("despesa", id, "alterar", { antes: Object.fromEntries(mudou.map((k) => [k, antes[k]])), depois: Object.fromEntries(mudou.map((k) => [k, novo[k]])) });
  esquecer();
  return true;
}
export async function excluirDespesa(id) {
  const x = await despesa(id);
  if (!x) return false;
  await banco.atualizar(DES, String(id), { excluido: true, atualizado_em: agora() });
  await sessao.auditar("despesa", id, "excluir", { competencia: x.competencia, descricao: x.descricao, valor: x.valor, tipo: x.tipo });
  esquecer();
  return true;
}
/** Repete no mês seguinte as despesas FIXAS de um mês (mesmo valor; dá para editar depois). */
export async function copiarFixas(de, para) {
  let n = 0;
  for (const x of await despesas(de)) if (x.tipo === "FIXA") { await criarDespesa({ ...x, competencia: para, data: null }); n++; }
  return n;
}

// ------------------------------------------------------------- metas e setor → seção (valem para todos os meses)

export async function metas() {
  return lembrar("metas", async () => new Map(Object.entries(((await banco.obter(CFG, "metas")) || { mapa: {} }).mapa)));
}
export const meta = (m, chave, secao = "") => (m.has(`${chave}|${secao}`) ? m.get(`${chave}|${secao}`) : undefined);
export async function definirMeta(chave, secao, valor) {
  let antes = null;
  const mudou = await banco.transacao(async (t) => {
    const d = (await t.obter(CFG, "metas")) || { mapa: {} };
    const k = `${chave}|${secao}`;
    antes = k in d.mapa ? d.mapa[k] : null;
    if (antes === valor) return false;
    if (valor === null) delete d.mapa[k]; else d.mapa[k] = valor;
    t.gravar(CFG, "metas", d);
    return true;
  });
  if (mudou) { await sessao.auditar("meta", `${chave}|${secao}`, "definir", { chave, secao, antes, valor }); esquecer(); }
  return mudou;
}
export async function setorSecao() { return lembrar("setor_secao", async () => ((await banco.obter(CFG, "setor_secao")) || { mapa: {} }).mapa); }
export async function definirSetorSecao(setor, secao) {
  let antes = null;
  const mudou = await banco.transacao(async (t) => {
    const d = (await t.obter(CFG, "setor_secao")) || { mapa: {} };
    antes = d.mapa[setor] ?? null;
    if (antes === secao) return false;
    d.mapa[setor] = secao;
    t.gravar(CFG, "setor_secao", d);
    return true;
  });
  if (mudou) { await sessao.auditar("setor_secao", setor, "definir", { setor, antes, secao }); esquecer(); }
}

// ------------------------------------------------------------- utilidades

export const secoes = async () => fd.nomesSecoes();
export function mesmaEmpresa(filtro, nome) {
  const a = normalizar(filtro || ""), b = normalizar(nome || "");
  return !!(a && b) && (a === b || a.includes(b) || b.includes(a));
}
const mesmaOperadora = (filtro, login) => !filtro || String(login || "").trim().toLowerCase() === filtro.trim().toLowerCase();
export function mesVizinho(mes, delta) {
  const a = +mes.slice(0, 4), m = +mes.slice(5, 7) - 1 + delta;
  return `${String(a + Math.floor(m / 12)).padStart(4, "0")}-${String((((m % 12) + 12) % 12) + 1).padStart(2, "0")}`;
}
async function cfgGeral() { return lembrar("cfg", async () => { try { return montarConfig((await banco.obter("config", "geral")) || {}); } catch { return montarConfig(); } }); }

// ------------------------------------------------------------- caixa

/** Fechamentos de caixa do período (sem excluídos nem TESTE), dia a dia. */
export async function fechamentosPorDia(p) {
  const fs = await lembrar(`fpd|${p.ini}|${p.fim}`, async () => (await banco.listar("caixa_fechamentos", [["data", ">=", p.ini], ["data", "<=", p.fim]])).filter((f) => !f.excluido && !f.teste));
  const m = new Map(p.dias().map((d) => [d, []]));
  for (const f of fs) if (m.has(f.data)) m.get(f.data).push(f);
  return m;
}
/** Dias com pelo menos um fechamento e TODOS no status Fechado. */
export const diasComCaixaFechado = (fpd) => new Set([...fpd].filter(([, fs]) => fs.length && fs.every((f) => f.status === "Fechado")).map(([d]) => d));

/** Pagamentos do relatório de vendas do caixa (versão atual de cada dia, sem TESTE). */
export async function pagamentosDoPeriodo(p, diasOk = null) {
  const cx = await import("../caixa/dados.js");
  const todos = await lembrar(`pags|${p.ini}|${p.fim}`, async () => {
    const pags = [], dias = [], vistos = new Set();
    const versoes = new Map((await cx.datasAtuais()).map((v) => [v.data, v]));
    for (const d of p.dias()) {
      const atual = versoes.get(d);
      if (!atual) continue;
      const rel = await banco.obter("caixa_relatorios", atual.hash);
      if (!rel || rel.teste) continue;
      let vs;
      try { vs = await cx.vendasDe(d, atual.hash); } catch (e) { console.warn(e); continue; }   // ilegível: os outros dias continuam
      const doo = vs.pagamentos.filter((x) => x.data_venda === d);
      let algum = false;
      for (const x of doo) {
        const k = JSON.stringify([x.arquivo, x.linha, x.nf, x.documento, x.valor, x.tipo]);
        if (vistos.has(k)) continue;
        vistos.add(k); pags.push(x); algum = true;
      }
      if (algum) dias.push(d);
    }
    return { pags, dias };
  });
  if (!diasOk) return todos;
  return { pags: todos.pags.filter((x) => diasOk.has(x.data_venda)), dias: todos.dias.filter((d) => diasOk.has(d)) };
}

export async function diferencasDeCaixa(fpd, operadora = "", diasOk = null) {
  const cx = await import("../caixa/dados.js");
  const porOp = new Map(), abertos = [];
  for (const [d, fs] of [...fpd].sort((a, b) => (a[0] < b[0] ? -1 : 1))) {
    if (diasOk && !diasOk.has(d)) continue;
    for (const f of fs) {
      if (!mesmaOperadora(operadora, f.operadora)) continue;
      if (f.status !== "Fechado" || !f.resultado) { abertos.push({ data: d, operadora: cx.nomeOperadora(f), status: f.status, fid: f.id }); continue; }
      const dif = JSON.parse(f.resultado).total_diferenca_centavos || 0;
      if (!porOp.has(f.operadora)) porOp.set(f.operadora, { operadora: f.operadora, fechamentos: 0, diferenca: 0, com_diferenca: 0, nomes: new Set(), dias: [], faltas: 0, sobras: 0 });
      const o = porOp.get(f.operadora);
      o.fechamentos++; o.diferenca += dif; o.nomes.add(cx.nomeOperadora(f));
      if (dif) { o.com_diferenca++; o[dif < 0 ? "faltas" : "sobras"]++; o.dias.push({ data: d, diferenca: dif, fid: f.id }); }
    }
  }
  const lista = [...porOp.values()].sort((a, b) => a.diferenca - b.diferenca || (a.operadora < b.operadora ? -1 : 1));
  for (const o of lista) o.nomes = [...o.nomes].sort();
  return { operadoras: lista, abertos: abertos.length, lista_abertos: abertos, total: somaV(lista, (o) => o.diferenca) };
}

export function recebimentos(pags) {
  const porGrupo = new Map(), porTipo = new Map(), porOp = new Map(), vistos = new Set();
  for (const x of pags) {
    porGrupo.set(x.grupo, (porGrupo.get(x.grupo) || 0) + x.valor);
    porTipo.set(x.tipo, (porTipo.get(x.tipo) || 0) + x.valor);
    const u = x.usuario || "?";
    if (!porOp.has(u)) porOp.set(u, { operadora: u, cupons: 0, total: 0 });
    const k = `${x.data_venda}|${x.nf}`;
    if (!vistos.has(k)) { vistos.add(k); porOp.get(u).cupons++; porOp.get(u).total += x.total_venda; }
  }
  const total = somaV([...porGrupo.values()]);
  const ops = [...porOp.values()].sort((a, b) => b.total - a.total);
  for (const o of ops) o.ticket = o.cupons ? I.roundPy(o.total / o.cupons) : null;
  return { total, grupos: [...porGrupo].map(([grupo, valor]) => ({ grupo, valor, pct: I.pct(valor, total) })).sort((a, b) => b.valor - a.valor),
    tipos: [...porTipo].sort((a, b) => b[1] - a[1]), operadoras: ops };
}

// ------------------------------------------------------------- conciliação (taxa real de cartão)

const centavosTxt = (t) => {
  if (t === null || t === undefined || t === "") return null;
  const s = String(t).replaceAll(".", "").replace(",", ".");
  return /^-?\d+(\.\d+)?$/.test(s) ? Math.round(Number(s) * 100) : null;
};
/** Taxa efetiva = (vendido − recebido) ÷ vendido nos dias que a Conciliação conferiu; senão, estimada pela taxa do config. */
export async function taxaDeCartao(p, pags) {
  const concs = await lembrar("conciliacoes", async () => (await banco.listar("conciliacoes")).filter((c) => !c.teste).sort((a, b) => (a._id < b._id ? 1 : -1)).slice(0, 500));
  let vendido = 0, recebido = 0;
  const dias = new Set();
  for (const r of concs) for (const linha of r.painel || []) {
    const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec(linha.data || "");
    if (!m || !p.contem(`${m[3]}-${m[2]}-${m[1]}`)) continue;
    for (const g of CARTOES) {
      const x = (linha.grupos || {})[g] || {};
      const v = centavosTxt(x.vendido), rc = centavosTxt(x.recebido);
      if (v && rc !== null && !dias.has(`${linha.data}|${g}`)) { dias.add(`${linha.data}|${g}`); vendido += v; recebido += rc; }
    }
  }
  if (vendido) return { fonte: "conciliação", vendido, custo: vendido - recebido, taxa: I.pct(vendido - recebido, vendido), dias: new Set([...dias].map((k) => k.split("|")[0])).size };
  const cfg = await cfgGeral(), porG = new Map();
  for (const x of pags) if (CARTOES.includes(x.grupo)) porG.set(x.grupo, (porG.get(x.grupo) || 0) + x.valor);
  const v = somaV([...porG.values()]);
  const custo = somaV([...porG], ([g, val]) => I.roundPy((val * Number(cfg.taxas[g] || 0)) / 100));
  return { fonte: v ? "estimada (taxa da configuração)" : "sem dados", vendido: v, custo, taxa: I.pct(custo, v), dias: new Set(pags.map((x) => x.data_venda)).size };
}

// ------------------------------------------------------------- pessoas e sócios

export async function ocorrencias(p, empresa = "") {
  const fdr = await import("../funcionarios/dados.js");
  const funcs = new Map((await fdr.todos()).map((f) => [f.id, f]));
  const tot = new Map(), pessoas = new Map(), porFunc = new Map();
  const t = (k) => { if (!tot.has(k)) tot.set(k, { qtd: 0, dias: 0, minutos: 0 }); return tot.get(k); };
  for (const o of await fdr.ocorrencias(p.ini, p.fim)) {
    const f = funcs.get(o.funcionario_id) || {};
    if (empresa && !mesmaEmpresa(empresa, f.empresa)) continue;
    const a = o.inicio > p.ini ? o.inicio : p.ini, b = o.fim < p.fim ? o.fim : p.fim, dias = I.diasEntre(a, b) + 1;
    const x = t(o.tipo);
    x.qtd++; x.dias += dias; x.minutos += o.minutos || 0;
    if (!pessoas.has(o.tipo)) pessoas.set(o.tipo, new Set());
    pessoas.get(o.tipo).add(o.funcionario_id);
    if (!porFunc.has(o.funcionario_id)) porFunc.set(o.funcionario_id, { id: o.funcionario_id, nome: f.apelido || f.nome || "?", setor: f.setor || "", faltas: 0, injustificadas: 0, atestado: 0, he_min: 0, atrasos: 0, atraso_min: 0 });
    const y = porFunc.get(o.funcionario_id);
    if (o.tipo === "falta_injustificada" || o.tipo === "falta_justificada") { y.faltas += dias; if (o.tipo === "falta_injustificada") y.injustificadas += dias; }
    else if (o.tipo === "atestado") y.atestado += dias;
    else if (o.tipo === "hora_extra") y.he_min += o.minutos || 0;
    else if (o.tipo === "atraso") { y.atrasos++; y.atraso_min += o.minutos || 0; }
  }
  const g = (k) => tot.get(k) || { qtd: 0, dias: 0, minutos: 0 }, pe = (k) => pessoas.get(k) || new Set();
  return { faltas_dias: g("falta_injustificada").dias + g("falta_justificada").dias, faltas_injustificadas: g("falta_injustificada").dias,
    atestado_dias: g("atestado").dias, horas_extras_min: g("hora_extra").minutos, atrasos_min: g("atraso").minutos, atrasos: g("atraso").qtd,
    pessoas_com_falta: new Set([...pe("falta_injustificada"), ...pe("falta_justificada")]).size, por_tipo: Object.fromEntries(tot),
    por_funcionario: [...porFunc.values()].filter((x) => x.faltas || x.atestado || x.he_min || x.atrasos)
      .sort((a, b) => b.faltas - a.faltas || b.atestado - a.atestado || b.he_min - a.he_min || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0)) };
}
export async function vales(p) {
  const fdr = await import("../funcionarios/dados.js");
  const lista = await fdr.valesDoPeriodo(p.ini, p.fim);
  const soma = (tipo) => somaV(lista.filter((v) => v.tipo === tipo), (v) => v.valor);
  const porFunc = new Map();
  for (const v of lista) if (v.tipo === fdr.FUNCIONARIO) porFunc.set(v.funcionario, (porFunc.get(v.funcionario) || 0) + v.valor);
  return { funcionarios: soma(fdr.FUNCIONARIO), socios: soma(fdr.SOCIO), desconhecidos: somaV(lista.filter((v) => v.tipo !== fdr.FUNCIONARIO && v.tipo !== fdr.SOCIO), (v) => v.valor),
    qtd: lista.length, por_funcionario: [...porFunc].sort((a, b) => b[1] - a[1]) };
}
export async function socios(p, empresa = "") {
  const sd = await import("../socios/dados.js"), r = await import("../../socios/regras.js");
  const cfg = await sd.cfgS(), nomes = new Map((await sd.socios()).map((s) => [s.id, s.nome]));
  const por = new Map();
  for (const m of await sd.movimentacoes({ ini: p.ini, fim: p.fim })) {
    if (empresa && m.empresa && !mesmaEmpresa(empresa, m.empresa)) continue;
    const nome = nomes.get(m.socio_id) || "?";
    if (!por.has(nome)) por.set(nome, { consumo: 0, retiradas: 0, entradas: 0, id: null });
    const x = por.get(nome);
    x.id = m.socio_id;
    if (m.tipo === r.TIPO_VALE) x.consumo += m.valor; else if (m.direcao === r.ENTRADA) x.entradas += m.valor; else x.retiradas += m.valor;
  }
  const lista = [...por].sort((a, b) => (a[0] < b[0] ? -1 : 1)).map(([socio, v]) => ({ socio, ...v }));
  return { socios: lista, consumo: somaV(lista, (x) => x.consumo), retiradas: somaV(lista, (x) => x.retiradas), entradas: somaV(lista, (x) => x.entradas),
    tipos: Object.fromEntries(Object.entries(cfg.tipos || {}).map(([k, t]) => [k, t.nome])) };
}

// ------------------------------------------------------------- folha e despesas do período (proporcionais)

export async function folhaDoPeriodo(p, empresa, vps) {
  const fo = await import("../folha/dados.js"), fdr = await import("../funcionarios/dados.js");
  const funcs = new Map((await fdr.todos()).map((f) => [f.id, f]));
  const nomesEmp = new Map((await fo.empresas()).map((e) => [String(e.id), e.nome]));
  const lancs = [];
  for (const m of p.meses()) for (const l of await fo.lancamentos(m)) {
    const emp = nomesEmp.get(String(l.empresa_id)) || (funcs.get(l.funcionario_id) || {}).empresa;
    if (empresa && !mesmaEmpresa(empresa, emp)) continue;
    lancs.push({ funcionario_id: l.funcionario_id, total: l.total !== null && l.total !== undefined ? p.proporcional(l.total, m) : null, folha: p.proporcional(l.folha || 0, m) });
  }
  const setorDe = Object.fromEntries([...funcs].map(([i, f]) => [i, f.setor || ""]));
  return I.folhaPorSecao(lancs, setorDe, await setorSecao(), await secoes(), vps);
}
export async function despesasDoPeriodo(p, empresa = "") {
  const out = [];
  for (const m of p.meses()) for (const x of await despesas(m)) {
    if (empresa && !mesmaEmpresa(empresa, x.empresa)) continue;
    out.push({ ...x, valor: p.proporcional(x.valor, m) });
  }
  return out;
}

// ------------------------------------------------------------- vendas e compras do período (Fechamento do mês)

const batFornecedor = (filtro, it) => { const f = normalizar(filtro); return it.fornecedor_codigo === filtro.trim() || (!!f && normalizar(it.fornecedor).includes(f)); };
const somarQtd = (a, b) => { const n = Number(b); return Number.isFinite(n) ? a + n : a; };

export async function baseDoPeriodo(f, diasOk = null) {
  const p = f.periodo, meses = p.meses();
  const imps = await Promise.all(meses.map(async (m) => [m, await fd.importacao(m, "saidas"), await fd.importacao(m, "entradas")]));
  const mesesSaidas = imps.filter(([, s]) => s).map(([m]) => m);
  if (!mesesSaidas.length) return null;
  const cfg = await fd.secoes();
  const fora = new Set(cfg.filter((s) => s.fora_margem).map((s) => s.nome));
  const linhas = new Map(cfg.map((s) => [s.nome, { secao: s.nome, vendas: 0, custo: 0, compras: 0, fora_margem: fora.has(s.nome) }]));
  const lin = (s) => { if (!linhas.has(s)) linhas.set(s, { secao: s, vendas: 0, custo: 0, compras: 0, fora_margem: fora.has(s) }); return linhas.get(s); };
  const vpp = new Map(), vendasDia = {}, vendasDiaSecao = {}, itens = [];
  const resumos = new Map();
  for (const [m, s, e] of imps) if (s || e) resumos.set(m, await fd.resumoDoMes(m));
  let codsForn = null;
  if (f.fornecedor) {
    codsForn = new Set();
    for (const m of resumos.keys()) for (const it of await fd.itensEntrada(m)) if (batFornecedor(f.fornecedor, it)) codsForn.add(it.codigo);
  }
  for (const [m, res] of resumos) {
    const cl = res.classificacao;
    for (const v of await fd.vendas(m)) {
      const d = v.data;
      if (!(p.ini <= d && d <= p.fim) || (diasOk && !diasOk.has(d))) continue;
      if (codsForn && !codsForn.has(v.codigo)) continue;
      const s = cl.has(v.codigo) ? cl.get(v.codigo).secao : SEM_SECAO, ln = lin(s);
      ln.vendas += v.total; ln.custo += v.custo;
      if (!ln.fora_margem) { vendasDia[d] = (vendasDia[d] || 0) + v.total; (vendasDiaSecao[s] ||= {})[d] = ((vendasDiaSecao[s] || {})[d] || 0) + v.total; }
      if (!vpp.has(v.codigo)) vpp.set(v.codigo, { codigo: v.codigo, descricao: v.descricao, secao: s, vendas: 0, custo: 0, qtd: 0 });
      const x = vpp.get(v.codigo);
      x.vendas += v.total; x.custo += v.custo; x.qtd = somarQtd(x.qtd, v.qtd);
    }
    const inteiro = p.mesInteiro(m);
    for (const it of await fd.itensEntrada(m)) {
      const em = String(it.emissao || "").slice(0, 10);
      if (!inteiro && !(em && p.ini <= em && em <= p.fim)) continue;
      if (f.fornecedor && !batFornecedor(f.fornecedor, it)) continue;
      const s = res.secao_do_item.get(it.id) || SEM_SECAO, bon = operacaoBonificacao(it.operacao);
      if (!bon) lin(s).compras += it.total;
      itens.push({ ...it, secao: s, mes: m, bonificacao: bon });
    }
  }
  for (const x of vpp.values()) { x.lucro = x.vendas - x.custo; x.margem = I.pct(x.lucro, x.vendas); }
  const ordem = [...cfg.map((s) => s.nome), SEM_SECAO];
  const lista = [...linhas.values()].filter((l) => l.vendas || l.custo || l.compras)
    .sort((a, b) => { const ia = ordem.includes(a.secao) ? ordem.indexOf(a.secao) : ordem.length, ib = ordem.includes(b.secao) ? ordem.indexOf(b.secao) : ordem.length; return ia - ib || (a.secao < b.secao ? -1 : a.secao > b.secao ? 1 : 0); });
  const impS = imps.filter(([, s]) => s).map(([, s]) => s);
  const inis = impS.map((i) => i.ini).filter(Boolean), fins = impS.map((i) => i.fim).filter(Boolean);
  return { linhas: lista, vpp, vendas_dia: vendasDia, vendas_dia_secao: vendasDiaSecao, itens, cods_forn: codsForn, meses_saidas: mesesSaidas,
    cobertura: [inis.length ? inis.sort()[0] : null, fins.length ? fins.sort().slice(-1)[0] : null] };
}

// ------------------------------------------------------------- números do período

const membros = (secao) => new Set(secao === I.HORTI_TOTAL ? I.GRUPO_HORTI : [secao]);
export function selecionar(secs, total, secao) {
  if (!secao) return null;
  const mb = membros(secao);
  const escolhidas = secs.filter((s) => mb.has(s.secao) || s.secao === secao);
  if (!escolhidas.length) return null;
  if (escolhidas.length === 1 && !escolhidas[0].grupo.length && escolhidas[0].secao === secao) return escolhidas[0];
  const g = new I.Secao(secao, { grupo: escolhidas.map((s) => s.secao) });
  for (const s of escolhidas) g.somar(s);
  g.pct_vendas = I.pct(g.vendas, total.vendas);
  return g;
}

export async function numerosBasicos(f, fpd = null) {
  const p = f.periodo;
  if (f.soFechados && !fpd) fpd = await fechamentosPorDia(p);
  const diasOk = f.soFechados ? diasComCaixaFechado(fpd) : null;
  const b = await baseDoPeriodo(f, diasOk);
  if (!b) return null;
  const perdasSec = {};
  const listaPerdas = (await perdas(p.ini, p.fim)).filter((x) => !b.cods_forn || b.cods_forn.has(x.codigo));
  for (const x of listaPerdas) perdasSec[x.secao] = (perdasSec[x.secao] || 0) + x.valor;
  const vps = Object.fromEntries(b.linhas.filter((l) => !l.fora_margem && l.secao !== SEM_SECAO && l.vendas > 0).map((l) => [l.secao, l.vendas]));
  const parcial = !!f.fornecedor;          // só os produtos de um fornecedor: folha e despesas não se aplicam
  const folha = parcial ? FOLHA_VAZIA : await folhaDoPeriodo(p, f.empresa, vps);
  const desp = parcial ? [] : await despesasDoPeriodo(p, f.empresa);
  const { pags, dias: diasCaixa } = await pagamentosDoPeriodo(p, diasOk);
  const cartao = await taxaDeCartao(p, pags), custoCartao = parcial ? 0 : cartao.custo;
  const [secs, total] = I.montarSecoes(b.linhas, perdasSec, folha, desp, vps, I.rateioDaDespesa, false, custoCartao);
  const sel = selecionar(secs, total, f.secao);
  return { filtros: f, base: b, secoes: secs, loja: total, total: sel || total, selecao: sel, perdas: perdasSec, lista_perdas: listaPerdas, vps, folha,
    despesas: desp, pags, dias_caixa: diasCaixa, cartao, custo_cartao: custoCartao, parcial, dias_ok: diasOk, fpd };
}

export async function dados(f, juntarHorti = true) {
  const p = f.periodo, fpd = await fechamentosPorDia(p);
  const nb = await numerosBasicos(f, fpd);
  if (!nb) return null;
  const b = nb.base;
  let [secs, loja] = I.montarSecoes(b.linhas, nb.perdas, nb.folha, nb.despesas, nb.vps, I.rateioDaDespesa, juntarHorti, nb.custo_cartao);
  const total = nb.selecao || loja;
  if (nb.selecao) {
    const mb = new Set([...membros(f.secao), f.secao]);
    secs = secs.filter((s) => mb.has(s.secao) || s.grupo.some((g) => mb.has(g)));
    if (I.GRUPO_HORTI.includes(f.secao)) secs = nb.secoes.filter((s) => s.secao === f.secao);
  }
  const pagsOp = nb.pags.filter((x) => mesmaOperadora(f.operadora, x.usuario));
  const cupons = I.cuponsETicket(pagsOp);
  const folha = nb.folha, fixas = total.desp_fixas, variaveis = total.desp_variaveis;
  const folhaTotal = nb.selecao ? total.folha + total.folha_geral : folha.total;
  const custosFixos = fixas + total.folha_geral;
  const usoConsumo = somaV(b.linhas.filter((l) => l.fora_margem), (l) => l.compras);
  const cartao = nb.cartao, rotuloCartao = nb.parcial ? "não se aplica ao filtro de fornecedor" : cartao.fonte;
  const dre = [
    ["Vendas (relatório de saídas)", total.vendas, "receita"], ["(−) Custo das mercadorias vendidas", -total.custo, "custo"], ["= Lucro bruto", total.lucro_bruto, "subtotal"],
    ["(−) Perdas e quebras", -total.perdas, "custo"], ["(−) Folha das seções", -total.folha, "custo"], ["(−) Despesas variáveis", -total.desp_variaveis, "custo"],
    [`(−) Taxas de cartão (${rotuloCartao})`, -total.cartao, "custo"], ["= Margem de contribuição", total.mc, "subtotal"],
    ["(−) Folha geral (administrativo, frente de loja, sem setor)", -total.folha_geral, "custo"], ["(−) Despesas fixas", -total.desp_fixas, "custo"],
    ["= Resultado gerencial", total.resultado, "resultado"],
  ];
  const mb = nb.selecao ? new Set([...membros(f.secao), f.secao]) : null;
  const produtos = [...b.vpp.values()].filter((x) => !mb || mb.has(x.secao));
  const abcVenda = I.curvaAbc(produtos.map((x) => ({ ...x, valor: x.vendas })), "valor");
  const abcLucro = I.curvaAbc(produtos.map((x) => ({ ...x, valor: x.lucro })), "valor");
  let vendasDiaSel = b.vendas_dia;
  if (nb.selecao) {
    vendasDiaSel = {};
    for (const s of mb) for (const [dia, v] of Object.entries(b.vendas_dia_secao[s] || {})) vendasDiaSel[dia] = (vendasDiaSel[dia] || 0) + v;
  }
  const nDias = Object.keys(vendasDiaSel).length;
  const proj = p.tipo === "mes" ? I.projecaoMes(p.mes, vendasDiaSel)
    : { dias_com_venda: nDias, projecao: null, completo: true, media_dia: nDias ? I.roundPy(somaV(Object.values(vendasDiaSel)) / nDias) : null };
  const mcPct = total.mc_pct;
  const d = { filtros: f, periodo: p, mes: p.mes, secoes: secs, secoes_todas: nb.secoes, loja: nb.loja, total, selecao: nb.selecao, parcial: nb.parcial, dre, dre_curtos: DRE_CURTOS,
    base: b, lista_perdas: nb.lista_perdas,
    vendas: { faturamento: total.vendas, cupons, dias_caixa: nb.dias_caixa, projecao: proj, dia_semana: I.porDiaDaSemana(vendasDiaSel),
      por_dia: Object.entries(vendasDiaSel).sort((a, b2) => (a[0] < b2[0] ? -1 : 1)), cupons_da_loja: !!nb.selecao },
    abc_venda: abcVenda, abc_lucro: abcLucro,
    custos: { folha: folhaTotal, pessoal_venda: I.pct(folhaTotal, total.vendas), cartao, cartao_secao: total.cartao, despesas: fixas + variaveis, fixas, variaveis,
      despesas_venda: I.pct(fixas + variaveis, total.vendas), custos_fixos: custosFixos, mc: total.mc, mc_pct: mcPct, pe: I.pontoEquilibrio(custosFixos, mcPct),
      uso_consumo: usoConsumo, folha_det: folha, proporcional: !p.meses().every((m) => p.mesInteiro(m)) },
    controle: { caixa: await diferencasDeCaixa(fpd, f.operadora, nb.dias_ok), vales: await vales(p), socios: await socios(p, f.empresa),
      pessoas: await ocorrencias(p, f.empresa), recebimentos: recebimentos(pagsOp), dias_fechados: nb.dias_ok, fpd },
    metas: await metas() };
  d.comparativos = await comparativos(f, d);
  d.metas_status = statusMetas(d);
  return d;
}
export const dadosDoMes = (mes, juntarHorti = true) => dados(new I.Filtros(I.Periodo.doMes(mes)), juntarHorti);

// ------------------------------------------------------------- comparativos e metas

function resumoComparavel(t, secs = null, dias = null) {
  const out = { dias, vendas: t.vendas, lucro_bruto: t.lucro_bruto, margem: t.margem_bruta, perdas: t.perdas, mc: t.mc, mc_pct: t.mc_pct, compras: t.compras, resultado: t.resultado };
  if (secs) {
    const por = new Map(secs.map((s) => [s.secao, s]));
    if (I.GRUPO_HORTI.some((g) => por.has(g))) {
      const g = new I.Secao(I.HORTI_TOTAL);
      for (const n of I.GRUPO_HORTI) if (por.has(n)) g.somar(por.get(n));
      por.set(I.HORTI_TOTAL, g);
    }
    out.secoes = Object.fromEntries([...por].map(([k, s]) => [k, { vendas: s.vendas, margem: s.margem_bruta, mc: s.mc, mc_pct: s.mc_pct }]));
  }
  return out;
}
export async function comparativos(f, d) {
  const atual = resumoComparavel(d.total), out = { atual }, p = f.periodo;
  for (const [nome, outro] of [["mes_anterior", p.anterior()], ["ano_anterior", p.anoAnterior()]]) {
    const nb = await numerosBasicos(f.comPeriodo(outro));
    const x = nb ? resumoComparavel(nb.total, nb.secoes, Object.keys(nb.base.vendas_dia).length) : null;
    out[nome] = { mes: outro.mes, periodo: outro, rotulo: outro.rotulo(), valores: x,
      variacao: x ? Object.fromEntries(Object.keys(atual).filter((k) => k !== "dias").map((k) => [k, I.variacao(atual[k], x[k])])) : null,
      parcial: !!x && x.dias < outro.nDias };
  }
  return out;
}
export function statusMetas(d) {
  const m = d.metas, out = [];
  const vm = meta(m, "vendas_mes");
  if (vm !== undefined && d.periodo.tipo === "mes" && !d.selecao) {
    const base = d.vendas.projecao.projecao || d.total.vendas;
    out.push({ meta: "Vendas do mês", secao: "", alvo: vm, valor: base, tipo: "R$", atingido: I.pct(base, vm), ok: base >= vm, obs: d.vendas.projecao.completo ? "" : "projeção do mês" });
  }
  for (const s of d.secoes) for (const [chave, nome, atual, maiorMelhor] of [["margem_min", "Margem bruta", s.margem_bruta, true], ["mc_min", "Margem de contribuição", s.mc_pct, true], ["perda_max", "Perda", s.pct_perdas, false]]) {
    const alvo = meta(m, chave, s.secao) ?? meta(m, chave);
    if (alvo === undefined || atual === null) continue;
    out.push({ meta: nome, secao: s.secao, alvo: alvo / 100, valor: atual, tipo: "%", atingido: maiorMelhor ? I.pct(atual, alvo / 100) : null,
      ok: maiorMelhor ? atual >= alvo / 100 : atual <= alvo / 100, obs: "" });
  }
  return out;
}

// ------------------------------------------------------------- opções dos filtros e análises

export async function opcoesFiltros(p) {
  const fo = await import("../folha/dados.js"), fdr = await import("../funcionarios/dados.js");
  const empresas = new Set((await fo.empresas()).map((e) => e.nome));
  for (const f of await fdr.todos()) if (f.empresa) empresas.add(f.empresa);
  const fornecedores = new Set();
  for (const m of p.meses()) for (const n of await fd.notas(m)) fornecedores.add(n.fornecedor);
  const ops = new Set((await lembrar("operadoras", async () => (await banco.listar("caixa_fechamentos")).filter((f) => !f.excluido && !f.teste).map((f) => f.operadora), 300000)));
  return { empresas: [...empresas].sort((a, b) => (normalizar(a) < normalizar(b) ? -1 : 1)),
    secoes: [...(await secoes()).filter((s) => s !== "USO E CONSUMO"), I.HORTI_TOTAL, SEM_SECAO], operadoras: [...ops].sort(), fornecedores: [...fornecedores].sort() };
}
export const membrosDaSelecao = (d) => (d.selecao ? new Set([...membros(d.filtros.secao), d.filtros.secao]) : null);
export function analisePerdas(d) {
  const mb = membrosDaSelecao(d);
  const lista = d.lista_perdas.filter((x) => !mb || mb.has(x.secao));
  const vendas = Object.fromEntries(d.secoes_todas.map((s) => [s.secao, s.vendas]));
  const porSecao = new Map(), porMotivo = new Map(), porResp = new Map(), porDia = new Map(), prods = new Map();
  const add = (m, k, v) => m.set(k, (m.get(k) || 0) + v);
  for (const x of lista) {
    add(porSecao, x.secao, x.valor); add(porMotivo, x.motivo, x.valor); add(porResp, x.responsavel || "(não informado)", x.valor); add(porDia, x.data, x.valor);
    if (!prods.has(x.codigo)) prods.set(x.codigo, { codigo: x.codigo, descricao: x.descricao, secao: x.secao, qtd: 0, valor: 0, vezes: 0 });
    const pr = prods.get(x.codigo); pr.qtd = somarQtd(pr.qtd, x.qtd); pr.valor += x.valor; pr.vezes++;
  }
  const total = somaV([...porSecao.values()]);
  const secs = [...porSecao].sort((a, b) => b[1] - a[1]).map(([s, v]) => {
    const pc = I.pct(v, vendas[s] || 0), alvo = meta(d.metas, "perda_max", s) ?? meta(d.metas, "perda_max");
    return { secao: s, valor: v, vendas: vendas[s] || 0, pct: pc, meta: alvo !== undefined ? alvo / 100 : null, ok: alvo === undefined || pc === null ? null : pc <= alvo / 100 };
  });
  const ord = (m) => [...m].sort((a, b) => b[1] - a[1]);
  return { lista, total, pct_venda: I.pct(total, d.total.vendas), secoes: secs, motivos: ord(porMotivo), responsaveis: ord(porResp),
    produtos: [...prods.values()].sort((a, b) => b.valor - a.valor).slice(0, 20), por_dia: [...porDia].sort((a, b) => (a[0] < b[0] ? -1 : 1)) };
}

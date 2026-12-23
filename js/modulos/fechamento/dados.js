// Fechamento do mês por seção — dados na nuvem (porta de web/fechamento_db.py e partes de web/fechamento*.py).
//   fech_config/secoes      {lista:[{id, nome, ordem, fora_margem, ativa}], prox}
//   fech_config/regras      {lista:[{id, ordem, secao, termos, padrao, criado_por, criado_em, atualizado_em, excluido}], prox}
//   fech_config/correcoes   {mapa:{código: {secao, descricao, por, em}}}        — correção manual: vale para sempre
//   fech_grande/inventario  {código: {secao, descricao, inventario_id}}  (texto dividido em partes, pode ser grande)
//   fech_grande/inicial     {código: seção}                                     — classificação inicial (planilha)
//   fech_inventarios/{n}    um inventário importado (seção, data, arquivo, totais)
//   fech_importacoes/{n}    um relatório importado {mes, tipo, ini, fim, arquivo, resumo, por, em, excluido}
//   fech_grande/imp_{n}     os dados dele (entradas: notas com itens; saídas: vendas por dia e produto)
//   fech_lancado/{mes}      {valores:{seção: {valor, por, em}}}                 — valor lançado à mão por seção
// Substituir um mês: a importação anterior fica guardada (excluido = true) — é o backup. Tudo vai para a auditoria.
import { banco, proximoNumero, agora, gravarGrande, lerGrande } from "../../banco.js";
import * as sessao from "../../sessao.js";
import { montarConfig } from "../../config.js";
import { normaliza } from "../../util.js";
import * as C from "../../fechamento/classificacao.js";
import { reais } from "../../fechamento/leitores.js";

const CFG = "fech_config", GRANDE = "fech_grande", IMP = "fech_importacoes", INV = "fech_inventarios", LAN = "fech_lancado";
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
export const ENTIDADES = ["secao", "regra", "correcao_secao", "inventario_grupo", "classificacao_inicial", "importacao_fechamento", "lancado_secao"];
export const TIPOS = { entradas: "Entradas (compras)", saidas: "Saídas (vendas)", inventario: "Inventário de um grupo", inicial: "Classificação inicial (planilha)" };
export const EXTENSOES = { entradas: [".xls"], saidas: [".xlsx"], inventario: [".xlsx"], inicial: [".xlsx"] };
const MESES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro", "outubro", "novembro", "dezembro"];
export const mesTxt = (mes) => { const m = +String(mes).slice(5, 7); return m >= 1 && m <= 12 ? `${MESES[m - 1]}/${mes.slice(0, 4)}` : mes; };

// ------------------------------------------------------------- cache (o resumo é recalculado quando algo muda)

let versao = 0;
const cache = new Map();
const mudou = () => { versao++; cache.clear(); };
async function lembrar(k, ms, fn) {
  const c = cache.get(k);
  if (c && Date.now() - c.em < ms) return c.v;
  const v = await fn();
  cache.set(k, { v, em: Date.now() });
  return v;
}
export const esquecer = mudou;

// ------------------------------------------------------------- configuração (intragrupo)

let cfgGeral = null;
async function cfg() {
  if (!cfgGeral) { try { cfgGeral = montarConfig((await banco.obter("config", "geral")) || {}); } catch { cfgGeral = montarConfig(); } }
  return cfgGeral;
}
export async function intragrupo() {
  const nomes = ((await cfg()).fechamento?.intragrupo || []).map((n) => normaliza(n)).filter(Boolean);
  return nomes.length ? nomes : ["EMPORIO ALVES"];
}
export const eIntragrupo = (fornecedor, lista) => { const f = normaliza(fornecedor); return lista.some((n) => f.includes(n)); };

// ------------------------------------------------------------- seções e regras (com as padrão na primeira vez)

async function garantirConfig() {
  return lembrar("config", 60000, async () => {
    let [s, r] = await Promise.all([banco.obter(CFG, "secoes"), banco.obter(CFG, "regras")]);
    if (!s || !r) {
      await banco.transacao(async (t) => {
        const [s0, r0] = [await t.obter(CFG, "secoes"), await t.obter(CFG, "regras")];
        const tm = agora();
        if (!s0) t.gravar(CFG, "secoes", { lista: C.SECOES_PADRAO.map((nome, i) => ({ id: i + 1, nome, ordem: i, fora_margem: nome === C.USO_CONSUMO, ativa: true })), prox: C.SECOES_PADRAO.length + 1 });
        if (!r0) t.gravar(CFG, "regras", { lista: C.REGRAS_PADRAO.map(([secao, termos], i) => ({ id: i + 1, ordem: i * 10, secao, termos, padrao: true, criado_por: "sistema", criado_em: tm, atualizado_em: tm, excluido: false })), prox: C.REGRAS_PADRAO.length + 1 });
      });
      [s, r] = await Promise.all([banco.obter(CFG, "secoes"), banco.obter(CFG, "regras")]);
    }
    return { secoes: s, regras: r };
  });
}
const porOrdem = (a, b) => a.ordem - b.ordem || a.id - b.id;
export async function secoes(todas = false) {
  const { secoes: s } = await garantirConfig();
  return s.lista.filter((x) => todas || x.ativa).sort(porOrdem);
}
export const nomesSecoes = async () => (await secoes()).map((s) => s.nome);
export async function regras() {
  const { regras: r } = await garantirConfig();
  return r.lista.filter((x) => !x.excluido).sort(porOrdem);
}
export const regrasObjetos = async () => (await regras()).map((r) => new C.Regra(r.secao, r.termos, r.id));

/** Altera uma lista de configuração numa transação (fn recebe o documento e devolve o detalhe da auditoria). */
async function mudarConfig(doc, fn) {
  const r = await banco.transacao(async (t) => {
    const atual = await t.obter(CFG, doc);
    const res = fn(atual);
    if (res) t.gravar(CFG, doc, atual);
    return res;
  });
  mudou();
  return r;
}

export async function criarSecao(nome) {
  const r = await mudarConfig("secoes", (d) => {
    const s = d.lista.find((x) => x.nome === nome);
    if (s && s.ativa) return null;
    if (s) { s.ativa = true; return ["reativar", s.id]; }
    const id = d.prox++;
    d.lista.push({ id, nome, ordem: Math.max(0, ...d.lista.map((x) => x.ordem)) + 1, fora_margem: false, ativa: true });
    return ["criar", id];
  });
  if (r) await sessao.auditar("secao", r[1], r[0], { nome });
  return !!r;
}
export async function desativarSecao(nome) {
  const r = await mudarConfig("secoes", (d) => { const s = d.lista.find((x) => x.nome === nome && x.ativa); if (!s) return null; s.ativa = false; return s.id; });
  if (r) await sessao.auditar("secao", r, "desativar", { nome });
  return !!r;
}
export function termosValidos(t) {
  return String(t || "").split("+").map((p) => C.normalizar(p)).filter(Boolean).join(" + ").slice(0, 120);
}
/** Regra nova entra no COMEÇO da lista (vale antes das que vieram com o sistema). */
export async function criarRegra(secao, termos) {
  const tm = agora(), por = quem();
  const id = await mudarConfig("regras", (d) => {
    const vivas = d.lista.filter((x) => !x.excluido);
    const id = d.prox++;
    d.lista.push({ id, ordem: vivas.length ? Math.min(...vivas.map((x) => x.ordem)) - 10 : 0, secao, termos, padrao: false, criado_por: por, criado_em: tm, atualizado_em: tm, excluido: false });
    return id;
  });
  await sessao.auditar("regra", id, "criar", { secao, termos });
  return id;
}
export async function alterarRegra(id, secao, termos) {
  const antes = await mudarConfig("regras", (d) => {
    const r = d.lista.find((x) => x.id === id && !x.excluido);
    if (!r || (r.secao === secao && r.termos === termos)) return null;
    const a = { secao: r.secao, termos: r.termos };
    Object.assign(r, { secao, termos, atualizado_em: agora() });
    return a;
  });
  if (antes) await sessao.auditar("regra", id, "alterar", { antes, depois: { secao, termos } });
  return !!antes;
}
export async function excluirRegra(id) {
  const antes = await mudarConfig("regras", (d) => {
    const r = d.lista.find((x) => x.id === id && !x.excluido);
    if (!r) return null;
    r.excluido = true; r.atualizado_em = agora();
    return { secao: r.secao, termos: r.termos };
  });
  if (antes) await sessao.auditar("regra", id, "excluir", antes);
  return !!antes;
}

// ------------------------------------------------------------- correções manuais, inventário e classificação inicial

export async function correcoesCompletas() {
  return lembrar("correcoes", 60000, async () => ((await banco.obter(CFG, "correcoes")) || { mapa: {} }).mapa);
}
export const correcoes = async () => Object.fromEntries(Object.entries(await correcoesCompletas()).map(([c, x]) => [c, x.secao]));
/** itens = [[código, descrição]] → todos passam para a seção (vale para sempre). Retorna quantos mudaram. */
export async function corrigir(itens, secao) {
  const por = quem(), tm = agora(), mudaram = [];
  await banco.transacao(async (t) => {
    const d = (await t.obter(CFG, "correcoes")) || { mapa: {} };
    mudaram.length = 0;
    for (const [codigo, desc] of itens) {
      const antes = d.mapa[codigo];
      if (antes && antes.secao === secao) continue;
      d.mapa[codigo] = { secao, descricao: desc, por, em: tm };
      mudaram.push({ codigo, descricao: desc, antes: antes ? antes.secao : null });
    }
    if (mudaram.length) t.gravar(CFG, "correcoes", d);
  });
  mudou();
  for (const m of mudaram) await sessao.auditar("correcao_secao", m.codigo, "corrigir", { codigo: m.codigo, descricao: m.descricao, de: m.antes, para: secao });
  return mudaram.length;
}
export async function desfazerCorrecao(codigo) {
  let antes = null;
  await banco.transacao(async (t) => {
    const d = (await t.obter(CFG, "correcoes")) || { mapa: {} };
    antes = d.mapa[codigo] || null;
    if (antes) { delete d.mapa[codigo]; t.gravar(CFG, "correcoes", d); }
  });
  mudou();
  if (antes) await sessao.auditar("correcao_secao", codigo, "desfazer", { codigo, ...antes });
  return !!antes;
}

export async function inventarioMapa() {
  return lembrar("inventario", 60000, async () => (await lerGrande(GRANDE, "inventario")) || {});
}
export const inventario = async () => Object.fromEntries(Object.entries(await inventarioMapa()).map(([c, x]) => [c, x.secao]));
/** O último inventário importado de cada seção. */
export async function inventarios() {
  const todos = (await lembrar("inventarios", 60000, () => banco.listar(INV))).filter((x) => !x.excluido);
  const ult = new Map();
  for (const i of todos) if (!ult.has(i.secao) || i.id > ult.get(i.secao).id) ult.set(i.secao, i);
  return [...ult.values()].sort((a, b) => (a.secao < b.secao ? -1 : 1));
}
/** Substitui os produtos da seção pelos do relatório. Produto que estava em outra seção muda para esta. */
export async function gravarInventario(secao, inv, arquivo) {
  const id = await proximoNumero(INV), mapa = { ...(await lerGrande(GRANDE, "inventario") || {}) };
  const antes = Object.values(mapa).filter((x) => x.secao === secao).length;
  for (const [c, x] of Object.entries(mapa)) if (x.secao === secao) delete mapa[c];
  for (const i of inv.itens) mapa[i.codigo] = { secao, descricao: i.descricao, inventario_id: id };
  await banco.gravar(INV, String(id), { id, secao, data: inv.data, arquivo, n_itens: inv.itens.length, total: inv.total, n_negativos: inv.negativos.length,
    total_negativos: inv.negativos.reduce((s, i) => s + i.total, 0), por: quem(), em: agora(), excluido: false });
  await gravarGrande(GRANDE, "inventario", mapa, { atualizado_em: agora() });
  mudou();
  await sessao.auditar("inventario_grupo", id, "importar", { secao, arquivo, produtos: inv.itens.length, antes, total: inv.total });
  return id;
}
export async function inicial() {
  return lembrar("inicial", 60000, async () => (await lerGrande(GRANDE, "inicial")) || {});
}
export async function gravarInicial(pares, arquivo) {
  const antes = Object.keys(await inicial()).length;
  await gravarGrande(GRANDE, "inicial", pares, { atualizado_em: agora() });
  mudou();
  await sessao.auditar("classificacao_inicial", "inicial", "importar", { arquivo, produtos: Object.keys(pares).length, antes });
  return Object.keys(pares).length;
}

// ------------------------------------------------------------- importações do mês

const todasImportacoes = () => lembrar("importacoes", 30000, async () => (await banco.listar(IMP)).filter((x) => !x.excluido));
export async function importacao(mes, tipo) {
  const l = (await todasImportacoes()).filter((x) => x.mes === mes && x.tipo === tipo);
  return l.length ? l.reduce((a, b) => (b.id > a.id ? b : a)) : null;
}
/** [{mes, entradas, saidas}] do mais novo para o mais velho. */
export async function meses() {
  const out = new Map();
  for (const r of [...(await todasImportacoes())].sort((a, b) => (a.mes < b.mes ? 1 : a.mes > b.mes ? -1 : a.id - b.id))) {
    if (!out.has(r.mes)) out.set(r.mes, { mes: r.mes, entradas: null, saidas: null });
    out.get(r.mes)[r.tipo] = r;
  }
  return [...out.values()];
}
async function novaImportacao(mes, tipo, ini, fim, arquivo, resumo, dados) {
  const id = await proximoNumero(IMP);
  await gravarGrande(GRANDE, `imp_${id}`, dados, { importacao: id });
  const antigas = (await banco.listar(IMP, [["mes", "==", mes]])).filter((x) => x.tipo === tipo && !x.excluido);
  for (const a of antigas) {                           // a anterior sai do mês, mas os dados ficam guardados (backup)
    await banco.atualizar(IMP, String(a.id), { excluido: true, substituida_por: id, substituida_em: agora() });
    await sessao.auditar("importacao_fechamento", a.id, "substituir", { mes, tipo, por: id });
  }
  await banco.gravar(IMP, String(id), { id, mes, tipo, ini, fim, arquivo, resumo, por: quem(), em: agora(), excluido: false });
  const { avisos, ...semAvisos } = resumo;
  await sessao.auditar("importacao_fechamento", id, "importar", { mes, tipo, arquivo, ...semAvisos });
  mudou();
  return id;
}
/** Entradas: notas e itens ganham nº (a nota abre em #/fechamento/AAAA-MM/nota/nº). */
export async function gravarEntradas(mes, ent, arquivo, resumo) {
  let nid = 0, iid = 0;
  const notas = ent.notas.map((n) => ({ id: ++nid, fornecedor_codigo: n.fornecedor_codigo, fornecedor: n.fornecedor, numero: n.numero, operacao: n.operacao,
    emissao: n.emissao, total_produto: n.total_produto, total_nota: n.total_nota,
    itens: n.itens.map((i) => ({ id: ++iid, codigo: i.codigo, descricao: i.descricao, qtd: i.qtd, unitario: i.unitario, total: i.total })) }));
  return novaImportacao(mes, "entradas", ent.periodo[0], ent.periodo[1], arquivo, resumo, { notas });
}
export async function gravarSaidas(mes, sai, arquivo, resumo) {
  const vendas = sai.vendas.map((v) => [v.data, v.codigo, v.descricao, v.qtd, v.total, v.custo]);
  return novaImportacao(mes, "saidas", sai.periodo[0], sai.periodo[1], arquivo, resumo, { vendas });
}
async function dadosImp(imp) {
  if (!imp) return null;
  return lembrar(`imp_${imp.id}`, 600000, () => lerGrande(GRANDE, `imp_${imp.id}`));
}
export async function vendas(mes) {
  const d = await dadosImp(await importacao(mes, "saidas"));
  return d ? d.vendas.map(([data, codigo, descricao, qtd, total, custo]) => ({ data, codigo, descricao, qtd, total, custo })) : [];
}
/** Itens das notas do mês, cada um com os dados da nota (fornecedor, número, operação, emissão), na ordem da emissão. */
export async function itensEntrada(mes) {
  const d = await dadosImp(await importacao(mes, "entradas"));
  if (!d) return [];
  const notas = [...d.notas].sort((a, b) => ((a.emissao || "") < (b.emissao || "") ? -1 : (a.emissao || "") > (b.emissao || "") ? 1 : a.id - b.id));
  return notas.flatMap((n) => n.itens.map((it) => ({ ...it, fornecedor_codigo: n.fornecedor_codigo, fornecedor: n.fornecedor, numero: n.numero,
    operacao: n.operacao, emissao: n.emissao, nota: n.id })));
}
export async function notas(mes) {
  const d = await dadosImp(await importacao(mes, "entradas"));
  return d ? [...d.notas].sort((a, b) => ((a.emissao || "") < (b.emissao || "") ? -1 : (a.emissao || "") > (b.emissao || "") ? 1 : a.id - b.id)) : [];
}
export async function nota(mes, nid) {
  return (await notas(mes)).find((n) => n.id === Number(nid)) || null;
}

// ------------------------------------------------------------- resumo do mês

export async function resumoDoMes(mes) {
  return lembrar(`resumo_${mes}`, 60000, async () => {
    const [ss, rg, cor, inv, ini, vs, its] = await Promise.all([secoes(), regrasObjetos(), correcoes(), inventario(), inicial(), vendas(mes), itensEntrada(mes)]);
    return C.calcular(mes, vs, its, { secoes: ss.map((s) => s.nome), foraMargem: new Set(ss.filter((s) => s.fora_margem).map((s) => s.nome)),
      correcoes: cor, inventario: inv, inicial: ini, regras: rg });
  });
}
const dataBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "?");
export async function avisosDoMes(mes, res, impEnt, impSai) {
  const avisos = [];
  for (const [t, imp] of [["saídas", impSai], ["entradas", impEnt]]) {
    if (!imp) { avisos.push(`Falta importar as ${t} deste mês.`); continue; }
    const p = C.periodoParcial(mes, imp.ini, imp.fim);
    if (p) avisos.push(`Período parcial nas ${t}: só ${p}.`);
    for (const a of imp.resumo.avisos || []) avisos.push(`${t[0].toUpperCase()}${t.slice(1)}: ${a}`);
  }
  const sem = res.linha(C.SEM_SECAO);
  if (sem && sem.produtos) avisos.push(`${sem.produtos} produto(s) sem seção (vendas ${reais(sem.vendas)}, compras ${reais(sem.compras)}) — corrija em “Revisar”.`);
  for (const inv of await inventarios()) {
    if (inv.n_negativos) avisos.push(`Estoque negativo no inventário de ${inv.secao} (${dataBr(inv.data)}): ${inv.n_negativos} produto(s), ${reais(inv.total_negativos)}; total do grupo ${reais(inv.total)}.`);
  }
  const intra = new Map(), lista = await intragrupo();
  for (const n of await notas(mes)) if (eIntragrupo(n.fornecedor, lista)) intra.set(n.fornecedor, (intra.get(n.fornecedor) || 0) + n.total_produto);
  for (const [f, v] of intra) avisos.push(`Compras intragrupo: ${f} ${reais(v)} — entre lojas do grupo.`);
  return avisos;
}

// ------------------------------------------------------------- fornecedor × seção

export async function itensComSecao(mes, res) {
  return (await itensEntrada(mes)).map((it) => ({ ...it, secao: res.secao_do_item.get(it.id) || C.SEM_SECAO, bonificacao: C.operacaoBonificacao(it.operacao) }));
}
/** Compras do mês por fornecedor e por seção: [fornecedores do maior para o menor, seções com compra]. */
export async function matrizFornecedores(mes, res) {
  const lista = await intragrupo(), forn = new Map();
  for (const it of await itensComSecao(mes, res)) {
    if (!forn.has(it.fornecedor_codigo)) forn.set(it.fornecedor_codigo, { codigo: it.fornecedor_codigo, nome: it.fornecedor, secoes: {}, total: 0, bonificacao: 0, notas: new Set(), intragrupo: eIntragrupo(it.fornecedor, lista) });
    const f = forn.get(it.fornecedor_codigo);
    f.notas.add(it.nota);
    if (it.bonificacao) f.bonificacao += it.total;
    else { f.secoes[it.secao] = (f.secoes[it.secao] || 0) + it.total; f.total += it.total; }
  }
  const colunas = res.linhas.map((l) => l.secao).filter((s) => [...forn.values()].some((f) => f.secoes[s]));
  return [[...forn.values()].sort((a, b) => b.total - a.total || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0)), colunas];
}

// ------------------------------------------------------------- valor lançado à mão por seção

export async function lancados(mes) {
  const d = await banco.obter(LAN, mes);
  return Object.fromEntries(Object.entries((d && d.valores) || {}).map(([s, x]) => [s, x.valor]));
}
/** valores = {seção: centavos | null}; null apaga. Retorna quantas mudaram. */
export async function lancar(mes, valores) {
  const por = quem(), tm = agora(), mudancas = [];
  await banco.transacao(async (t) => {
    const d = (await t.obter(LAN, mes)) || { valores: {} };
    mudancas.length = 0;
    for (const [secao, valor] of Object.entries(valores)) {
      const antes = d.valores[secao] ? d.valores[secao].valor : null;
      if (antes === valor) continue;
      if (valor === null) delete d.valores[secao]; else d.valores[secao] = { valor, por, em: tm };
      mudancas.push({ mes, secao, antes, valor });
    }
    if (mudancas.length) t.gravar(LAN, mes, d);
  });
  for (const m of mudancas) await sessao.auditar("lancado_secao", `${mes}|${m.secao}`, "lancar", m);
  return mudancas.length;
}
/** Histórico dos valores lançados do mês (auditoria). */
export async function historicoLancado(mes) {
  const l = await banco.listar("auditoria", [["entidade", "==", "lancado_secao"]]);
  return l.filter((a) => a.detalhe && a.detalhe.mes === mes).sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 20);
}

/** '12.345,67' → [1234567, true]; vazio → [null, true]; inválido → [null, false]. “22.000” = 22 mil. */
export function lerValor(txt, centavos) {
  let t = String(txt || "").trim();
  if (!t) return [null, true];
  if (/^-?\d{1,3}(\.\d{3})+$/.test(t.replace("R$", "").trim())) t = t.replaceAll(".", "");
  const c = centavos(t);
  return c !== null && Math.abs(c) < 1e12 ? [c, true] : [null, false];
}

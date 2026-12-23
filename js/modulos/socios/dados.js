// Gestão Financeira dos Sócios na nuvem — porta de web/socios_db.py + partes de web/socios.py e web/vales.py.
// Coleções:
//   socios/{id}               cadastro (id = número sequencial; os 4 sócios iniciais na primeira vez)
//   socios_nomes/lista        só os nomes (para o caixa reconhecer o vale de sócio sem ver a participação)
//   socios_movs/{id}          movimentação (id sequencial); campo mes (AAAA-MM)
//   socios_descartes/{id}     “Não é do sócio” (lançamento do extrato ou vale), com justificativa
//   socios_vinculos/{chave}   trava: um lançamento do extrato/vale só vira UMA movimentação ativa (ou um descarte)
//   socios_vales/{chave}      vale funcionário comprado por SÓCIO (vem do Fechamento de Caixa)
//   socios_comprovantes/{id}  foto/PDF do comprovante, em partes
//   extrato_dias/{AAAA-MM-DD} lançamentos do extrato do banco daquele dia (gravados pela Conciliação ou aqui)
import { banco, proximoNumero, agora } from "../../banco.js";
import * as sessao from "../../sessao.js";
import { montarConfig } from "../../config.js";
import { hojeIso } from "../../util.js";
import * as r from "../../socios/regras.js";
import { salvarAnexo, abrirAnexo } from "../funcionarios/dados.js";

const SOC = "socios", MOVS = "socios_movs", DESC = "socios_descartes", LOCK = "socios_vinculos", VALES = "socios_vales";
const COMP = "socios_comprovantes", DIAS = "extrato_dias";
export const CAMPOS_SOCIO = ["nome", "nome_completo", "participacao", "participacao_provisoria", "nomes_banco", "ativo"];
export const CAMPOS_MOV = ["data", "socio_id", "direcao", "tipo", "valor", "forma", "empresa", "conta", "motivo",
  "comprovante", "comprovante_nome", "extrato_chave", "extrato_desc"];
export const SOCIOS_INICIAIS = [
  ["Igor Vinícius", "Igor Vinicius Alves da Silva", "IGOR VINICIUS ALVES DA SILVA"],
  ["Leonardo Alves", "Leonardo Alves da Silva", "LEONARDO ALVES DA SILVA"],
  ["Amanda Moraes", "Amanda Moraes Ferreira da Silva", "AMANDA MORAES FERREIRA DA SILVA"],
  ["Sebastião José", "Sebastião José da Silva", "SEBASTIAO JOSE DA SILVA\nSEBASTIÃO JOSÉ DA SILVA"],
];
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
export class VinculoDuplicado extends Error {
  constructor() { super("Este lançamento do extrato JÁ foi vinculado (ou marcado como “não é do sócio”). Nada foi gravado."); }
}

// ------------------------------------------------------------- configuração

let cfgCache = null;
export async function cfgS() {
  if (!cfgCache) {
    let salva = {};
    try { salva = (await banco.obter("config", "geral")) || {}; } catch { /* padrão */ }
    cfgCache = r.configSocios(montarConfig(salva));
    setTimeout(() => { cfgCache = null; }, 60_000);
  }
  return cfgCache;
}

// ------------------------------------------------------------- sócios

let cacheSocios = null;
async function semear() {
  const criados = await banco.transacao(async (t) => {
    if (await t.obter("socios_config", "meta")) return null;
    const cont = await t.obter("contadores", SOC);
    const ini = (cont && cont.ultimo) || 0;
    const tm = agora(), lista = [];
    SOCIOS_INICIAIS.forEach(([nome, completo, nomesBanco], i) => {
      const d = { nome, nome_completo: completo, participacao: 2500, participacao_provisoria: true, nomes_banco: nomesBanco,
        ativo: true, excluido: false, criado_em: tm, atualizado_em: tm };
      t.gravar(SOC, String(ini + i + 1), d);
      lista.push([ini + i + 1, d]);
    });
    t.gravar("contadores", SOC, { ultimo: ini + SOCIOS_INICIAIS.length });
    t.gravar("socios_config", "meta", { socios_iniciais: tm });
    return lista;
  });
  if (criados) {
    for (const [id, d] of criados) {
      await sessao.auditar("socio", id, "criar", { antes: null, depois: { nome: d.nome, nome_completo: d.nome_completo, participacao: 2500, nomes_banco: d.nomes_banco }, origem: "cadastro inicial" });
    }
  }
  return !!criados;
}
/** Todos os sócios (inclusive inativos), em ordem de cadastro. */
export async function socios({ incluirInativos = true } = {}) {
  if (!cacheSocios) {
    if (!(await banco.obter("socios_config", "meta"))) { if (await semear()) await atualizarNomes(null); }
    cacheSocios = (await banco.listar(SOC, [["excluido", "==", false]])).map((s) => ({ ...s, id: Number(s._id) })).sort((a, b) => a.id - b.id);
    setTimeout(() => { cacheSocios = null; }, 30_000);
  }
  return cacheSocios.filter((s) => incluirInativos || s.ativo).map((s) => ({ ...s }));
}
export async function socio(id) {
  const s = await banco.obter(SOC, String(id));
  return s && !s.excluido ? { ...s, id: Number(id) } : null;
}
async function atualizarNomes(lista) {
  cacheSocios = null;
  const ss = lista || (await socios());
  await banco.gravar("socios_nomes", "lista", { socios: ss.map((s) => ({ id: s.id, nome: s.nome, nome_completo: s.nome_completo, nomes_banco: s.nomes_banco, ativo: s.ativo })), atualizado_em: agora() });
}
export async function criarSocio(d) {
  const id = await proximoNumero(SOC);
  const t = agora();
  const dd = Object.fromEntries(CAMPOS_SOCIO.map((k) => [k, d[k]]));
  await banco.gravar(SOC, String(id), { ...dd, excluido: false, criado_em: t, atualizado_em: t });
  await sessao.auditar("socio", id, "criar", { antes: null, depois: dd });
  await atualizarNomes(null);
  return id;
}
export async function alterarSocio(id, d) {
  const antes = await socio(id);
  if (!antes) return false;
  const mudou = Object.fromEntries(CAMPOS_SOCIO.filter((k) => k in d && antes[k] !== d[k]).map((k) => [k, d[k]]));
  if (!Object.keys(mudou).length) return true;
  await banco.atualizar(SOC, String(id), { ...mudou, atualizado_em: agora() });
  await sessao.auditar("socio", id, "editar", { antes: Object.fromEntries(Object.keys(mudou).map((k) => [k, antes[k]])), depois: mudou });
  await atualizarNomes(null);
  return true;
}

// ------------------------------------------------------------- movimentações

let cacheMovs = null;
const limparMovs = () => { cacheMovs = null; };
/** Depois de gravar por fora (ex.: Trazer dados do portal antigo): esquece sócios e movimentações em memória. */
export const esquecerCache = () => { cacheMovs = null; cacheSocios = null; cfgCache = null; };
async function todasMovs() {
  if (!cacheMovs) {
    cacheMovs = (await banco.listar(MOVS, [["excluido", "==", false]])).map((m) => ({ ...m, id: Number(m._id) }));
    setTimeout(limparMovs, 30_000);
  }
  return cacheMovs;
}
/** Movimentações ativas (sem as marcadas como TESTE), por data e nº. ini/fim em AAAA-MM-DD (opcionais). */
export async function movimentacoes({ ini = null, fim = null, socio_id = null, incluirTestes = false } = {}) {
  return (await todasMovs()).filter((m) => (incluirTestes || !m.teste) && (!ini || m.data >= ini) && (!fim || m.data <= fim)
    && (socio_id === null || m.socio_id === socio_id)).map((m) => ({ ...m }))
    .sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.id - b.id));
}
/** Só dinheiro (sem o “Consumo na loja (vale)”): mapa, dia, ficha e relatório do mês. */
export const movsDinheiro = async (f = {}) => (await movimentacoes(f)).filter((m) => m.tipo !== r.TIPO_VALE);

export async function movimentacao(id, incluirExcluida = false) {
  const m = await banco.obter(MOVS, String(id));
  return m && (incluirExcluida || !m.excluido) ? { ...m, id: Number(id) } : null;
}

/** Cria a movimentação. Com extrato_chave, a trava garante um vínculo só (VinculoDuplicado se já usado). */
export async function criarMov(base, por = quem()) {
  const d = Object.fromEntries(CAMPOS_MOV.map((k) => [k, base[k] ?? null]));
  const tm = agora();
  const doc = { ...d, mes: d.data.slice(0, 7), registrado_por: por, criado_em: tm, atualizado_em: tm, excluido: false, teste: false };
  const id = await banco.transacao(async (t) => {
    const trava = d.extrato_chave ? await t.obter(LOCK, d.extrato_chave) : null;
    const cont = await t.obter("contadores", MOVS);
    if (trava && trava.ativo) throw new VinculoDuplicado();
    const n = ((cont && cont.ultimo) || 0) + 1;
    t.gravar("contadores", MOVS, { ultimo: n });
    t.gravar(MOVS, String(n), doc);
    if (d.extrato_chave) t.gravar(LOCK, d.extrato_chave, { ativo: true, tipo: "mov", ref_id: n, teve_mov: true, em: tm });
    return n;
  });
  limparMovs();
  await sessao.auditar("movimentacao", id, "criar", { antes: null, depois: d });
  return id;
}
export async function alterarMov(id, base) {
  const antes = await movimentacao(id);
  if (!antes) return false;
  const campos = CAMPOS_MOV.filter((k) => k !== "extrato_chave" && k !== "extrato_desc");   // o vínculo não muda na edição
  const mudou = Object.fromEntries(campos.filter((k) => k in base && (antes[k] ?? null) !== (base[k] ?? null)).map((k) => [k, base[k] ?? null]));
  if (!Object.keys(mudou).length) return true;
  if (mudou.data) mudou.mes = mudou.data.slice(0, 7);
  await banco.atualizar(MOVS, String(id), { ...mudou, atualizado_em: agora() });
  delete mudou.mes;
  limparMovs();
  await sessao.auditar("movimentacao", id, "editar", { antes: Object.fromEntries(Object.keys(mudou).map((k) => [k, antes[k] ?? null])), depois: mudou });
  return true;
}
export async function excluirMov(id) {
  const m = await movimentacao(id);
  if (!m) return false;
  await banco.transacao(async (t) => {
    const trava = m.extrato_chave ? await t.obter(LOCK, m.extrato_chave) : null;
    t.atualizar(MOVS, String(id), { excluido: true, atualizado_em: agora() });
    if (trava && trava.tipo === "mov" && trava.ref_id === id) t.atualizar(LOCK, m.extrato_chave, { ativo: false, em: agora() });
  });
  limparMovs();
  await sessao.auditar("movimentacao", id, "excluir", { antes: Object.fromEntries(CAMPOS_MOV.map((k) => [k, m[k] ?? null])), depois: null });
  return true;
}
export const salvarComprovante = async (arquivo) => salvarAnexo(arquivo, (await cfgS()).comprovante_max_mb, COMP);
export const abrirComprovante = (id) => abrirAnexo(id, COMP);

// ------------------------------------------------------------- vínculos com o extrato e descartes

export async function chavesVinculadas() {
  return Object.fromEntries((await todasMovs()).filter((m) => m.extrato_chave).map((m) => [m.extrato_chave, m.id]));
}
export async function descartes() {
  return (await banco.listar(DESC, [["excluido", "==", false]])).map((x) => ({ ...x, id: Number(x._id) })).sort((a, b) => b.id - a.id);
}
export async function descartar(chave, desc, justificativa) {
  const tm = agora();
  const doc = { extrato_chave: chave, extrato_desc: desc, justificativa, registrado_por: quem(), criado_em: tm, atualizado_em: tm, excluido: false };
  const id = await banco.transacao(async (t) => {
    const trava = await t.obter(LOCK, chave);
    const cont = await t.obter("contadores", DESC);
    if (trava && trava.ativo) throw new VinculoDuplicado();
    const n = ((cont && cont.ultimo) || 0) + 1;
    t.gravar("contadores", DESC, { ultimo: n });
    t.gravar(DESC, String(n), doc);
    t.gravar(LOCK, chave, { ativo: true, tipo: "descarte", ref_id: n, teve_mov: !!(trava && trava.teve_mov), em: tm });
    return n;
  });
  await sessao.auditar("descarte_extrato", id, "criar", { antes: null, depois: { extrato: desc, justificativa } });
  return id;
}
export async function desfazerDescarte(did) {
  const x = await banco.obter(DESC, String(did));
  if (!x || x.excluido) return false;
  await banco.transacao(async (t) => {
    const trava = await t.obter(LOCK, x.extrato_chave);
    t.atualizar(DESC, String(did), { excluido: true, atualizado_em: agora() });
    if (trava && trava.tipo === "descarte" && trava.ref_id === Number(did)) t.atualizar(LOCK, x.extrato_chave, { ativo: false, em: agora() });
  });
  await sessao.auditar("descarte_extrato", did, "excluir", { antes: { extrato_chave: x.extrato_chave, extrato_desc: x.extrato_desc, justificativa: x.justificativa }, depois: null });
  return true;
}

// ------------------------------------------------------------- extrato do banco (guardado por dia)

/** Guarda os lançamentos lidos (leitor da conciliação). Um dia já guardado não é gravado de novo (sem duplicar). */
export async function guardarExtrato(lancamentos) {
  const porDia = new Map();
  for (const it of r.itensDoExtrato(lancamentos)) { if (!porDia.has(it.data)) porDia.set(it.data, []); porDia.get(it.data).push(it); }
  let novos = 0, ja = 0;
  for (const [dia, itens] of porDia) {
    if (await banco.obter(DIAS, dia)) { ja += 1; continue; }
    await banco.gravar(DIAS, dia, { data: dia, mes: dia.slice(0, 7), itens, arquivos: [...new Set(itens.map((i) => i.arquivo))], gravado_em: agora(), por: quem() });
    novos += 1;
  }
  return { novos, ja };
}
/** Lançamentos guardados (desde o mês AAAA-MM, ou todos). */
export async function extratoGuardado(desdeMes = null) {
  const docs = await banco.listar(DIAS, desdeMes ? [["mes", ">=", desdeMes]] : []);
  docs.sort((a, b) => (a.data < b.data ? -1 : 1));
  return { itens: docs.flatMap((x) => x.itens.map(r.completarItem)), dias: docs.map((x) => x.data),
    arquivos: [...new Set(docs.flatMap((x) => x.arquivos || []))] };
}
/** De onde vem um lançamento a vincular: extrato do banco (dia informado) ou vale de sócio do caixa. */
export async function origemPorChave(chave, dia = "") {
  const cfg = await cfgS();
  if (chave.startsWith("vale:")) {
    const p = await banco.obter(VALES, chave);
    return p ? r.origemDoVale({ ...p, _id: chave }, cfg) : null;
  }
  let itens;
  if (/^\d{4}-\d{2}-\d{2}$/.test(dia)) { const x = await banco.obter(DIAS, dia); itens = x ? x.itens.map(r.completarItem) : []; }
  else itens = (await extratoGuardado()).itens;
  return r.lancamentoPorChave(itens, chave, await socios(), cfg);
}

// ------------------------------------------------------------- vales de sócio (do Fechamento de Caixa)

export async function pendenciasVale() {
  return (await banco.listar(VALES)).map((v) => ({ ...v, chave: v._id }))
    .sort((a, b) => (a.data + a.documento < b.data + b.documento ? -1 : 1));
}
/** Vales de sócio ainda não lançados nem descartados. */
export async function valesPendentes() {
  const usadas = new Set([...Object.keys(await chavesVinculadas()), ...(await descartes()).map((x) => x.extrato_chave)]);
  return (await pendenciasVale()).filter((v) => !usadas.has(v.chave));
}
/** nota preenchida = “A CONFERIR” (não é lançado sozinho); vazia = libera. */
export async function marcarValeAConferir(chave, nota) {
  nota = String(nota || "").trim().slice(0, 200);
  const p = await banco.obter(VALES, chave);
  if (!p) return false;
  if ((p.a_conferir || "") !== nota) {
    await banco.atualizar(VALES, chave, { a_conferir: nota });
    await sessao.auditar("vale_socio", chave, nota ? "a_conferir" : "liberar", { antes: { chave, a_conferir: p.a_conferir || "" }, depois: { chave, a_conferir: nota } });
  }
  return true;
}

/** Vales de SÓCIO do fechamento → “Consumo na loja (vale)” lançado AUTOMATICAMENTE (sem pendência de motivo).
 * Não duplica ao reprocessar; vale “A CONFERIR”, que já teve movimentação (mesmo excluída) ou descartado não volta.
 * vales = já classificados (classificarVales). Devolve quantos lançou agora. */
export async function registrarValesDeSocio(vales, relatorio) {
  const cfg = await cfgS();
  const por = sessao.usuario ? `${quem()} (automático)` : "automático (caixa)";
  let novos = 0;
  for (const v of vales) {
    if (v.tipo !== "socio") continue;
    const chave = v.chave || r.chaveVale(v);
    const tm = agora();
    const d = { data: v.data, socio_id: v.socio_id, direcao: r.SAIDA, tipo: r.TIPO_VALE, valor: v.valor, forma: "",
      empresa: cfg.empresas[0] || "", conta: "", motivo: r.motivoVale(v.documento, v.operadora, v.data, v.hora || ""),
      comprovante: null, comprovante_nome: null, extrato_chave: chave,
      extrato_desc: r.descricaoVale(v.data, v.documento, v.cliente.exibicao, v.operadora, v.valor) };
    const res = await banco.transacao(async (t) => {
      const p = await t.obter(VALES, chave);
      const trava = await t.obter(LOCK, chave);
      const cont = await t.obter("contadores", MOVS);
      if (!p) t.gravar(VALES, chave, { data: v.data, socio_id: v.socio_id, valor: v.valor, documento: v.documento, operadora: v.operadora,
        cliente_nome: v.cliente.exibicao, relatorio, criado_em: tm, hora: v.hora || "", a_conferir: "" });
      else if (v.hora && !p.hora) t.atualizar(VALES, chave, { hora: v.hora });
      if (p && p.a_conferir) return null;
      if (trava && (trava.teve_mov || trava.ativo)) return null;
      const n = ((cont && cont.ultimo) || 0) + 1;
      t.gravar("contadores", MOVS, { ultimo: n });
      t.gravar(MOVS, String(n), { ...d, mes: d.data.slice(0, 7), registrado_por: por, criado_em: tm, atualizado_em: tm, excluido: false, teste: false });
      t.gravar(LOCK, chave, { ativo: true, tipo: "mov", ref_id: n, teve_mov: true, em: tm });
      return n;
    });
    if (res) { novos += 1; await sessao.auditar("movimentacao", res, "criar", { antes: null, depois: d }); }
  }
  if (novos) limparMovs();
  return novos;
}

// ------------------------------------------------------------- auditoria

export const ENTIDADES = ["socio", "movimentacao", "descarte_extrato", "vale_socio"];
export async function auditoria(entidade = null, id = null) {
  const lista = entidade ? [entidade] : ENTIDADES;
  const itens = [];
  for (const e of lista) {
    const f = [["entidade", "==", e]];
    if (id !== null) f.push(["id", "==", String(id)]);
    try { itens.push(...(await banco.listar("auditoria", f))); } catch { /* sem permissão */ }
  }
  return itens.sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 1000);
}

export const hoje = hojeIso;

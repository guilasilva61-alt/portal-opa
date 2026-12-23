// Encartes Rápidos — dados na nuvem (porta de web/encartes_db.py).
//   encartes_listas/{n}  — {nome, itens:[{l1,l2,d1,d2,preco,unidade,validade,copias}], criado_por, criado_em,
//                           atualizado_por, atualizado_em, excluido}
//   encartes_usados/{h}  — encartes já usados (“usar de novo”): {chave, dados, vezes, ultimo_uso, ultimo_por, excluido}
//                           h = sha1(chave) — chave = textos + preço + unidade (sem validade e cópias)
// Criar/renomear/excluir lista e apagar encarte do histórico vão para a auditoria; exclusão é sempre lógica.
// Cota grátis (Spark): o autossalvamento só grava no histórico os encartes que ENTRARAM na lista naquele salvamento.
import { banco, proximoNumero, agora } from "../../banco.js";
import * as sessao from "../../sessao.js";
import { sha1 } from "../../sha1.js";
import { CAMPOS, chave } from "../../encartes/texto.js";

const LISTAS = "encartes_listas", USADOS = "encartes_usados";
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
const idUsado = (k) => sha1(k).slice(0, 24);
const dadosDe = (it) => Object.fromEntries(CAMPOS.map((k) => [k, it[k] ?? null]));

// ------------------------------------------------------------- listas

export async function criarLista(nome, itens) {
  const n = await proximoNumero(LISTAS), t = agora(), por = quem();
  await banco.gravar(LISTAS, String(n), { nome, itens, criado_por: por, criado_em: t, atualizado_por: por, atualizado_em: t, excluido: false });
  await sessao.auditar("lista_encartes", n, "criar", { nome, itens: itens.length });
  if (itens.length) await registrarUsados(itens, []);
  return n;
}
export async function lista(id) {
  const d = await banco.obter(LISTAS, String(id));
  return d && !d.excluido ? { ...d, id: Number(id) } : null;
}
export async function listas(limite = 200) {
  const ls = (await banco.listar(LISTAS, [["excluido", "==", false]])).map((d) => ({ ...d, id: Number(d._id) }));
  ls.sort((a, b) => (a.atualizado_em < b.atualizado_em ? 1 : a.atualizado_em > b.atualizado_em ? -1 : b.id - a.id));
  return ls.slice(0, limite);
}
/** Autossalvamento: {nome, itens} (já normalizados). */
export async function salvarLista(id, nome, itens) {
  const antes = await lista(id);
  if (!antes) return false;
  await banco.atualizar(LISTAS, String(id), { nome, itens, atualizado_por: quem(), atualizado_em: agora() });
  if (antes.nome !== nome) await sessao.auditar("lista_encartes", id, "renomear", { de: antes.nome, para: nome });
  await registrarUsados(itens, antes.itens || []);
  return true;
}
export async function excluirLista(id) {
  const l = await lista(id);
  if (!l) return false;
  await banco.atualizar(LISTAS, String(id), { excluido: true, atualizado_por: quem(), atualizado_em: agora() });
  await sessao.auditar("lista_encartes", id, "excluir", { nome: l.nome });
  return true;
}

// ------------------------------------------------------------- encartes usados

let cacheUsados = null, cacheEm = 0;
async function todosUsados() {
  if (!cacheUsados || Date.now() - cacheEm > 60000) {
    cacheUsados = await banco.listar(USADOS, [["excluido", "==", false]]);
    cacheEm = Date.now();
  }
  return cacheUsados;
}
export const esquecerCache = () => { cacheUsados = null; };

/** Grava no histórico os encartes da lista que ainda não estavam nela (com textos e preço). */
async function registrarUsados(itens, anteriores) {
  const ja = new Set(anteriores.map((it) => chave(dadosDe(it))));
  const novos = new Map();
  for (const it of itens) {
    if (!(it.l1 || it.l2) || it.preco === null || it.preco === undefined) continue;
    const d = dadosDe(it), k = chave(d);
    if (!ja.has(k)) novos.set(k, d);
  }
  if (!novos.size) return;
  const t = agora(), por = quem();
  for (const [k, d] of novos) {
    const id = idUsado(k), atual = await banco.obter(USADOS, id);
    if (atual && !atual.excluido) await banco.atualizar(USADOS, id, { dados: d, ultimo_uso: t, ultimo_por: por });
    else await banco.gravar(USADOS, id, { chave: k, dados: d, vezes: 1, ultimo_uso: t, ultimo_por: por, excluido: false });
  }
  cacheUsados = null;
}

/** Ao imprimir/salvar PDF: soma 1 em “vezes” de cada encarte da lista que está no histórico. */
export async function contarImpressao(itens) {
  const ids = [...new Set(itens.map((it) => idUsado(chave(dadosDe(it)))))];
  if (!ids.length) return;
  await banco.transacao(async (t) => {
    const atuais = [];
    for (const id of ids) atuais.push([id, await t.obter(USADOS, id)]);
    for (const [id, u] of atuais) if (u && !u.excluido) t.atualizar(USADOS, id, { vezes: (u.vezes || 0) + 1 });
  });
  cacheUsados = null;
}

/** Tira um encarte do histórico (fica na auditoria). As listas que o usam não mudam. */
export async function excluirUsado(id) {
  const u = await banco.obter(USADOS, id);
  if (!u || u.excluido) return false;
  await banco.atualizar(USADOS, id, { excluido: true, ultimo_por: quem() });
  await sessao.auditar("encarte_usado", id, "excluir", u.dados);
  cacheUsados = null;
  return true;
}

/** json.dumps(dados) do Python (para a busca, igual ao LIKE do portal antigo). */
const jsonPy = (d) => "{" + Object.entries(d).map(([k, v]) => `${JSON.stringify(k)}: ${JSON.stringify(v)}`).join(", ") + "}";

/** Encartes usados, mais recentes primeiro; `busca` = palavras que precisam aparecer (sem diferença de maiúsculas). */
export async function usados(busca = "", limite = 60) {
  const termos = String(busca).toUpperCase().split(/\s+/).filter(Boolean);
  const maius = (s) => s.replace(/[a-z]/g, (c) => c.toUpperCase());     // UPPER() do SQLite: só A–Z
  return (await todosUsados())
    .filter((u) => { const j = maius(jsonPy(u.dados)); return termos.every((t) => j.includes(t)); })
    .sort((a, b) => (a.ultimo_uso < b.ultimo_uso ? 1 : a.ultimo_uso > b.ultimo_uso ? -1 : 0))
    .slice(0, limite)
    .map((u) => ({ ...u.dados, id: u._id, vezes: u.vezes, ultimo_uso: u.ultimo_uso }));
}
export async function usado(id) {
  const u = await banco.obter(USADOS, id);
  return u && !u.excluido ? { ...u.dados, id, vezes: u.vezes } : null;
}

/** Marcas (Linha 2) já usadas, com quantas vezes — ajudam a corrigir erros de digitação da lista colada. */
export async function marcas() {
  const cont = {};
  for (const u of await todosUsados()) {
    const m = String(u.dados.l2 || "").trim();
    if (m) cont[m] = (cont[m] || 0) + Math.max(1, u.vezes || 0);
  }
  return cont;
}

/** Últimas listas (painel do dia). */
export async function ultimasListas(n = 5) {
  return (await listas(n)).map((l) => ({ id: l.id, nome: l.nome, qtd: l.itens.length }));
}

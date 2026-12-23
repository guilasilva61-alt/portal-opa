// Gestão de Folha na nuvem — porta de web/folha_db.py e das regras de web/folha.py.
// Coleções (só ADMIN e quem tem o módulo Folha — regras do Firestore):
//   folha_empresas/{id}        empresa pagadora (nome, razão social, CNPJ, cidade)
//   funcionarios_folha/{fid}   salário em carteira e empresa pagadora (o CPF fica em funcionarios_pessoal)
//   folha_lancamentos/{id}     lançamento do mês (total, folha, motivos[], status, nº do recibo, recibo congelado)
//   folha_ativos/{AAAA-MM_fid} aponta o lançamento ativo (1 por funcionário/mês — o UNIQUE do banco antigo)
//   folha_numeros/{empresa_ano} último nº de recibo da empresa no ano
//   folha_anexos/{id}          foto/PDF da via assinada, em partes
import { banco, proximoNumero, agora } from "../../banco.js";
import * as sessao from "../../sessao.js";
import { montarConfig } from "../../config.js";
import { brl } from "../../util.js";
import { lerValor } from "../../caixa/motor.js";
import * as rg from "../../rh/regras.js";
import * as fd from "../funcionarios/dados.js";

export const MOTIVOS_PADRAO = ["Meta", "Assiduidade", "Função", "Produtividade", "Complemento", "Outros"];
export const STATUS_TXT = { rascunho: "RASCUNHO", emitido: "EMITIDO", assinado: "ASSINADO" };
export const EMPRESAS_INICIAIS = [["OPA", "OPA FRIGORIFICO & HORTIFRUTI LTDA", "59.595.979/0001-30"], ["Empório Alves", "", ""], ["Aero Atacado", "", ""]];
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
const auditar = (ent, id, acao, antes, depois) => sessao.auditar(ent, id, acao, { antes, depois });
export const reais = (c) => brl(c);

// ------------------------------------------------------------- configuração e utilidades

export async function cfgFolha() {
  let salva = {};
  try { salva = (await banco.obter("config", "geral")) || {}; } catch { /* padrão */ }
  const c = montarConfig(salva).folha || {};
  let motivos = (c.motivos || []).map((x) => String(x).trim()).filter(Boolean);
  if (!motivos.length) motivos = [...MOTIVOS_PADRAO];
  if (!motivos.includes("Complemento")) motivos.push("Complemento");
  return { motivos, vias: String(c.recibo_vias ?? "1").trim() === "2" ? 2 : 1 };
}
export function compValida(txt, hoje) {
  if (!txt) return hoje.slice(0, 7);
  if (!/^\d{4}-(0[1-9]|1[0-2])$/.test(txt)) throw new Error("Competência inválida (use AAAA-MM).");
  return txt;
}
export function compTxt(comp) {
  const t = rg.nomeMes(Number(comp.slice(0, 4)), Number(comp.slice(5, 7)));
  return t.charAt(0).toUpperCase() + t.slice(1);
}
export function compVizinha(comp, delta) {
  const [a, m] = rg.mesVizinho(Number(comp.slice(0, 4)), Number(comp.slice(5, 7)), delta);
  return `${String(a).padStart(4, "0")}-${String(m).padStart(2, "0")}`;
}
export const limites = (comp) => rg.limitesMes(Number(comp.slice(0, 4)), Number(comp.slice(5, 7)));

/** → [centavos|null, erro|null]; vazio = null; "0", "0,00", "0,0" = 0. */
export function lerDinheiro(txt, rotulo) {
  txt = String(txt ?? "").trim();
  if (!txt) return [null, null];
  try { return [["0", "0,00", "0,0"].includes(txt) ? 0 : lerValor(txt), null]; } catch (e) { return [null, `${rotulo}: ${e.message}`]; }
}
export function cpfValido(cpf) {
  const d = String(cpf || "").replace(/\D/g, "");
  if (d.length !== 11 || d === d[0].repeat(11)) return false;
  for (const n of [9, 10]) {
    let soma = 0;
    for (let i = 0; i < n; i++) soma += Number(d[i]) * (n + 1 - i);
    if (((soma * 10) % 11) % 10 !== Number(d[n])) return false;
  }
  return true;
}
export function fmtCpf(cpf) {
  const d = String(cpf || "").replace(/\D/g, "");
  return d.length === 11 ? `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}` : "";
}
export function gratificacao(l) {
  if (!l || l.total === null || l.total === undefined || l.folha === null || l.folha === undefined) return null;
  return l.total - l.folha;
}
/** O que impede a emissão do recibo (vazio = pode emitir). func traz empresa_pagadora. */
export function pendencias(l, func, empresa) {
  const p = [];
  if (!l || l.total === null || l.total === undefined) p.push("Digite o valor total a receber.");
  if (!l || l.folha === null || l.folha === undefined) p.push("Digite o valor pago na folha (líquido) deste mês.");
  const g = gratificacao(l);
  if (g !== null && g <= 0) p.push("Diferença negativa ou zero: não gera recibo.");
  if (g !== null && g > 0 && l.motivos && l.motivos.length) {
    const soma = l.motivos.reduce((s, m) => s + m.valor, 0);
    if (soma !== g) p.push(`A soma dos motivos (R$ ${reais(soma)}) é diferente da gratificação (R$ ${reais(g)}).`);
  }
  if (!func.empresa_pagadora) p.push("Funcionário sem empresa pagadora (Cadastro da folha).");
  else if (!empresa || !empresa.razao_social || !empresa.cnpj) p.push(`Empresa “${func.empresa_pagadora}” sem razão social/CNPJ (Administração › Empresas).`);
  return p;
}
export const numeroTxt = (n, ano) => `${String(n).padStart(4, "0")}/${ano}`;

// ------------------------------------------------------------- empresas pagadoras

export async function empresas() {
  let lista = (await banco.listar("folha_empresas")).map((e) => ({ ...e, id: e._id }));
  if (!lista.length) {               // primeira vez: as 3 empresas do portal antigo (o ADMIN completa)
    const t = agora();
    for (const [i, [nome, razao, cnpj]] of EMPRESAS_INICIAIS.entries()) {
      const id = String(i + 1);
      await banco.gravar("folha_empresas", id, { nome, razao_social: razao, cnpj, cidade: "", criado_em: t, atualizado_em: t });
      await auditar("empresa", id, "criar", null, { nome, razao_social: razao, cnpj });
    }
    lista = (await banco.listar("folha_empresas")).map((e) => ({ ...e, id: e._id }));
  }
  return lista.sort((a, b) => (a.criado_em < b.criado_em ? -1 : a.criado_em > b.criado_em ? 1 : Number(a.id) - Number(b.id)));
}
export async function salvarEmpresa(eid, dados) {
  const t = agora();
  if (eid) {
    const antes = await banco.obter("folha_empresas", eid);
    const mudou = {};
    for (const k of ["nome", "razao_social", "cnpj", "cidade"]) if ((antes[k] ?? "") !== (dados[k] ?? "")) mudou[k] = dados[k];
    if (Object.keys(mudou).length) {
      await banco.atualizar("folha_empresas", eid, { ...mudou, atualizado_em: t });
      await auditar("empresa", eid, "editar", Object.fromEntries(Object.keys(mudou).map((k) => [k, antes[k]])), mudou);
    }
    return eid;
  }
  const id = `e${Date.now().toString(36)}`;
  await banco.gravar("folha_empresas", id, { nome: dados.nome, razao_social: dados.razao_social, cnpj: dados.cnpj, cidade: dados.cidade || "", criado_em: t, atualizado_em: t });
  await auditar("empresa", id, "criar", null, dados);
  return id;
}

// ------------------------------------------------------------- cadastro da folha (salário, empresa pagadora, CPF)

/** {fid: {salario_carteira, empresa_pagadora, cpf}} de todos. */
export async function dadosFolhaTodos() {
  const r = {};
  for (const x of await banco.listar("funcionarios_folha")) r[Number(x._id)] = { salario_carteira: x.salario_carteira ?? null, empresa_pagadora: x.empresa_pagadora || "", cpf: "" };
  let pess = [];
  try { pess = await banco.listar("funcionarios_pessoal"); } catch { /* sem permissão */ }
  for (const p of pess) (r[Number(p._id)] ||= { salario_carteira: null, empresa_pagadora: "", cpf: "" }).cpf = p.cpf || "";
  return r;
}
export async function comDadosFolha(funcs) {
  const dados = await dadosFolhaTodos();
  return funcs.map((f) => ({ ...f, salario_carteira: null, empresa_pagadora: "", cpf: "", ...(dados[f.id] || {}) }));
}
export async function alterarDadosFolha(fid, dados) {
  const atual = (await banco.obter("funcionarios_folha", String(fid))) || {};
  const pess = (await banco.obter("funcionarios_pessoal", String(fid))) || {};
  const antes = { salario_carteira: atual.salario_carteira ?? null, empresa_pagadora: atual.empresa_pagadora || "", cpf: pess.cpf || "" };
  const mudou = {};
  for (const k of ["salario_carteira", "empresa_pagadora", "cpf"]) if (k in dados && antes[k] !== dados[k]) mudou[k] = dados[k];
  if (!Object.keys(mudou).length) return;
  const t = agora();
  if ("salario_carteira" in mudou || "empresa_pagadora" in mudou) {
    await banco.gravar("funcionarios_folha", String(fid), { salario_carteira: dados.salario_carteira ?? antes.salario_carteira,
      empresa_pagadora: dados.empresa_pagadora ?? antes.empresa_pagadora, atualizado_em: t });
  }
  if ("cpf" in mudou) await banco.gravar("funcionarios_pessoal", String(fid), { ...pess, cpf: mudou.cpf, atualizado_em: t });
  // LGPD: o CPF não vai para a auditoria, só a marca de que mudou
  const oculta = (o) => Object.fromEntries(Object.entries(o).map(([k, v]) => [k, k === "cpf" ? (v ? "(preenchido)" : "") : v]));
  await auditar("funcionario_folha", fid, "editar", oculta(Object.fromEntries(Object.keys(mudou).map((k) => [k, antes[k]]))), oculta(mudou));
}

// ------------------------------------------------------------- lançamentos

const doc = (x) => ({ ...x, id: Number(x._id), motivos: x.motivos || [] });
export async function lancamentos(comp) {
  return (await banco.listar("folha_lancamentos", [["competencia", "==", comp], ["excluido", "==", false]])).map(doc).sort((a, b) => a.id - b.id);
}
export async function lancamentosDoFuncionario(fid) {
  return (await banco.listar("folha_lancamentos", [["funcionario_id", "==", fid], ["excluido", "==", false]])).map(doc)
    .sort((a, b) => (a.competencia > b.competencia ? -1 : a.competencia < b.competencia ? 1 : a.id - b.id));
}
export async function lancamento(lid) {
  const x = await banco.obter("folha_lancamentos", String(lid));
  return x && !x.excluido ? { ...x, id: Number(lid), motivos: x.motivos || [] } : null;
}
export async function doFuncionario(fid, comp) {
  const p = await banco.obter("folha_ativos", `${comp}_${fid}`);
  return p && p.id ? lancamento(p.id) : null;
}

/** Cria/atualiza o RASCUNHO (total, folha e, se vier, os motivos [[motivo, valor]]). Emitido/assinado não muda. */
export async function salvarValores(fid, comp, total, folha, motivos = null) {
  const chave = `${comp}_${fid}`;
  const ptr = await banco.obter("folha_ativos", chave);
  const idNovo = ptr && ptr.id ? null : await proximoNumero("folha_lancamentos");
  const t = agora();
  const res = await banco.transacao(async (tx) => {
    const p = await tx.obter("folha_ativos", chave);
    const r = p && p.id ? await tx.obter("folha_lancamentos", String(p.id)) : null;
    const aud = [];
    let lid, atual;
    if (!r || r.excluido) {
      if (!idNovo) throw new Error("Outra pessoa mexeu neste lançamento ao mesmo tempo. Abra de novo e confira.");
      lid = idNovo;
      atual = { funcionario_id: fid, competencia: comp, total, folha, status: "rascunho", empresa_id: null, numero: null, ano_numero: null,
        recibo: null, emitido_em: null, emitido_por: null, assinado_em: null, assinado_por: null, anexo: null, anexo_nome: null,
        motivos: [], excluido: false, motivo_exclusao: null, criado_em: t, atualizado_em: t };
      aud.push(["criar", null, { funcionario_id: fid, competencia: comp, total, folha }]);
    } else {
      lid = Number(p.id);
      if (r.status !== "rascunho") throw new Error("Recibo já emitido: volte para rascunho antes de alterar.");
      atual = { ...r };
      const mudou = {};
      if ((r.total ?? null) !== total) mudou.total = total;
      if ((r.folha ?? null) !== folha) mudou.folha = folha;
      if (Object.keys(mudou).length) {
        aud.push(["editar", Object.fromEntries(Object.keys(mudou).map((k) => [k, r[k] ?? null])), mudou]);
        Object.assign(atual, mudou, { atualizado_em: t });
      }
    }
    if (motivos !== null) {
      const antes = atual.motivos || [], novos = motivos.map(([m, v]) => ({ motivo: m, valor: v }));
      if (JSON.stringify(antes) !== JSON.stringify(novos)) { atual.motivos = novos; aud.push(["motivos", { motivos: antes }, { motivos: novos }]); }
    }
    tx.gravar("folha_lancamentos", String(lid), atual);
    if (!p || p.id !== lid) tx.gravar("folha_ativos", chave, { id: lid });
    return [lid, aud];
  });
  const [lid, aud] = res;
  for (const [a, antes, depois] of aud) await auditar("lancamento_folha", lid, a, antes, depois);
  return lid;
}

/** Congela o recibo e dá o nº (mantém o nº se já teve um nesta empresa/ano). */
export async function emitir(lid, empresaId, ano, recibo, motivos) {
  const t = agora();
  const [numero, final] = await banco.transacao(async (tx) => {
    const r = await tx.obter("folha_lancamentos", String(lid));
    if (!r || r.excluido || r.status !== "rascunho") throw new Error("Só um rascunho pode ser emitido.");
    const chaveNum = `${empresaId}_${ano}`;
    const cont = await tx.obter("folha_numeros", chaveNum);
    let n;
    if (r.numero && r.empresa_id === empresaId && r.ano_numero === ano) n = r.numero;
    else { n = ((cont && cont.ultimo) || 0) + 1; tx.gravar("folha_numeros", chaveNum, { ultimo: n, atualizado_em: t }); }
    const rec = { ...recibo, numero: n, ano };
    tx.gravar("folha_lancamentos", String(lid), { ...r, status: "emitido", empresa_id: empresaId, numero: n, ano_numero: ano, recibo: rec,
      motivos: motivos.map(([m, v]) => ({ motivo: m, valor: v })), emitido_em: t, emitido_por: quem(), atualizado_em: t });
    return [n, rec];
  });
  await auditar("lancamento_folha", lid, "emitir", null, final);
  return numero;
}
export async function voltarRascunho(lid, motivo) {
  const r = await lancamento(lid);
  await banco.atualizar("folha_lancamentos", String(lid), { status: "rascunho", recibo: null, assinado_em: null, assinado_por: null, atualizado_em: agora() });
  await auditar("lancamento_folha", lid, "voltar_rascunho", { status: r.status }, { status: "rascunho", motivo });
}
export async function marcarAssinado(lid, anexo, anexoNome) {
  const t = agora();
  const mud = { status: "assinado", assinado_em: t, assinado_por: quem(), atualizado_em: t };
  if (anexo) Object.assign(mud, { anexo, anexo_nome: anexoNome });
  await banco.atualizar("folha_lancamentos", String(lid), mud);
  await auditar("lancamento_folha", lid, "assinado", null, { anexo: anexoNome || null });
}
export async function excluir(lid, motivo) {
  const r = await lancamento(lid);
  if (!r) return false;
  await banco.atualizar("folha_lancamentos", String(lid), { excluido: true, motivo_exclusao: motivo, atualizado_em: agora() });
  await banco.gravar("folha_ativos", `${r.competencia}_${r.funcionario_id}`, { id: null });
  await auditar("lancamento_folha", lid, "excluir", Object.fromEntries(["funcionario_id", "competencia", "total", "folha", "status", "numero"].map((k) => [k, r[k] ?? null])), { motivo });
  return true;
}

// ------------------------------------------------------------- informação do mês e resumo

/** Só para mostrar: vales funcionário e ocorrências do mês, por funcionário (nada é descontado). */
export async function informacoes(comp) {
  const [ini, fim] = limites(comp);
  const vales = {}, ocs = {};
  try {
    for (const v of await fd.valesDoPeriodo(ini, fim)) {
      if (!v.funcionario_id) continue;
      const x = (vales[v.funcionario_id] ||= { qtd: 0, valor: 0 });
      x.qtd += 1; x.valor += v.valor;
    }
  } catch { /* relatórios ilegíveis não impedem a folha */ }
  const cfg = await fd.cfgRH();
  try {
    for (const o of await fd.ocorrencias(ini, fim)) {
      const t = cfg.tipos[o.tipo], nome = t ? t.nome : o.tipo;
      const x = (ocs[o.funcionario_id] ||= {});
      x[nome] = (x[nome] || 0) + 1;
    }
  } catch { /* sem permissão */ }
  return [vales, ocs];
}

/** lancs do mês + {fid: funcionário com empresa_pagadora} → resumo por empresa, motivo e funcionário. */
export function resumoDados(lancs, funcsPorId) {
  const linhas = [], porEmpresa = {}, porMotivo = new Map();
  for (const l of lancs) {
    const f = funcsPorId[l.funcionario_id] || { nome: `#${l.funcionario_id}`, empresa_pagadora: "" };
    const g = gratificacao(l);
    const empresa = (l.recibo ? l.recibo.empresa : f.empresa_pagadora) || "—";
    const motivos = l.motivos.length ? l.motivos : g && g > 0 ? [{ motivo: "Complemento", valor: g }] : [];
    const x = { nome: f.nome, fid: l.funcionario_id, empresa, total: l.total || 0, folha: l.folha || 0, grat: g && g > 0 ? g : 0, status: l.status,
      numero: l.numero && l.status !== "rascunho" ? numeroTxt(l.numero, l.ano_numero) : "", motivos };
    linhas.push(x);
    const e = (porEmpresa[empresa] ||= { empresa, qtd: 0, total: 0, folha: 0, grat: 0 });
    e.qtd += 1;
    for (const k of ["total", "folha", "grat"]) e[k] += x[k];
    for (const m of motivos) porMotivo.set(m.motivo, (porMotivo.get(m.motivo) || 0) + m.valor);
  }
  const cmp = (a, b) => (a < b ? -1 : a > b ? 1 : 0);
  linhas.sort((a, b) => cmp(a.empresa, b.empresa) || cmp(a.nome.toLowerCase(), b.nome.toLowerCase()));
  const tot = Object.fromEntries(["total", "folha", "grat"].map((k) => [k, linhas.reduce((s, x) => s + x[k], 0)]));
  return { linhas, empresas: Object.values(porEmpresa).sort((a, b) => cmp(a.empresa, b.empresa)),
    motivos: [...porMotivo.entries()].sort((a, b) => b[1] - a[1]), tot };
}

// Fechamento de Caixa: dados na nuvem e cálculo do resultado (porta de web/caixa.py + caixa_db.py).
//
// Coleções:
//   caixa_relatorios/{hash16}          envio de um arquivo (nome, datas, quem enviou)
//   caixa_vendas/{data}_{hash16}       vendas JÁ LIDAS daquele arquivo naquela data (pagamentos, sangrias, suprimentos)
//   caixa_versoes/{data}               versões do relatório da data: {atual, versoes:[{versao, hash, nome, enviado_em, enviado_por}]}
//   caixa_fechamentos/{nº}             o fechamento inteiro: comprovantes, decisões, sangrias marcadas, dinheiro, eventos
//   caixa_config/codigos               {mapa: {códigoSiscomsoft: login}}
import { banco, proximoNumero, agora } from "../../banco.js";
import { montarConfig, eUsuarioCompartilhado } from "../../config.js";
import { lerPlanilha } from "../../planilha.js";
import { lerVendas } from "../../caixa/leitor_vendas.js";
import * as cx from "../../caixa/motor.js";
import { CREDITO, DEBITO, PIX, normaliza } from "../../util.js";
import { usuario, auditar } from "../../sessao.js";

export const ROTULO = { [CREDITO]: "Crédito", [DEBITO]: "Débito", [PIX]: "PIX", [cx.VALE]: "Vale Funcionário",
  [cx.SANGRIA]: "Sangria", [cx.DINHEIRO]: "Dinheiro" };
export const TECLA = { [CREDITO]: "F1", [DEBITO]: "F2", [PIX]: "F3", [cx.VALE]: "F4", [cx.SANGRIA]: "F5", [cx.DINHEIRO]: "F6" };

export let cfg = montarConfig();
export async function carregarConfig() {
  try { cfg = montarConfig((await banco.obter("config", "geral")) || {}); } catch { cfg = montarConfig(); }
  return cfg;
}

const reais = cx.reais;
export const fmtIso = (iso) => {
  if (!iso) return "";
  const d = iso.slice(0, 10).split("-");
  return `${d[2]}/${d[1]}/${d[0]}` + (iso.length > 10 ? " " + iso.slice(11, 16) : "");
};
export const quem = () => (usuario ? usuario.nome || usuario.email : "");

// ------------------------------------------------------------- relatórios e versões

async function sha256(buf) {
  const h = await crypto.subtle.digest("SHA-256", buf);
  return [...new Uint8Array(h)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** Lê o arquivo (sem gravar nada). Retorna {nome, hash, res, datas, avisos} ou lança erro com a explicação. */
export async function lerArquivo(file) {
  const nome = file.name;
  if (!/\.xlsx$/i.test(nome)) throw new Error(`“${nome}” não é .xlsx. Envie o relatório “Vendas por Tipo de Recebimento” do Siscomsoft.`);
  const buf = await file.arrayBuffer();
  if (!buf.byteLength) throw new Error(`“${nome}” está vazio (0 bytes).`);
  if (!window.XLSX) throw new Error("A leitura de planilhas ainda não carregou. Confira a internet e tente de novo.");
  const abas = lerPlanilha(window.XLSX, buf);
  const res = lerVendas([{ nome, abas }], cfg);
  if (!res.pagamentos.length) {
    const erros = res.avisos.filter((a) => a.nivel === "ERRO").map((a) => a.mensagem);
    throw new Error(`“${nome}”: ` + (erros.length ? erros.join("; ") : "não tem vendas."));
  }
  return { nome, hash: (await sha256(buf)).slice(0, 16), res, datas: cx.datasDoRelatorio(res.pagamentos), avisos: res.avisos };
}

const fatia = (res, d) => ({
  pagamentos: res.pagamentos.filter((p) => p.data_venda === d),
  sangrias: res.sangrias.filter((s) => s.data === d),
  suprimentos: res.suprimentos.filter((s) => s.data === d),
  total_suprimento: res.total_suprimento, total_sangria: res.total_sangria,
  // “Totais Vendas” do rodapé vale para o dia inteiro só quando o relatório tem uma data só (Conferência do dia)
  totais_arquivo: cx.datasDoRelatorio(res.pagamentos).length === 1 ? res.totais_arquivo || null : null,
});

export const versaoAtual = async (data) => {
  const v = await banco.obter("caixa_versoes", data);
  if (!v) return null;
  return { ...v.versoes.find((x) => x.versao === v.atual), data };
};
export async function datasAtuais() {
  const vs = await banco.listar("caixa_versoes");
  return vs.map((v) => ({ ...v.versoes.find((x) => x.versao === v.atual), data: v._id })).sort((a, b) => (a.data < b.data ? 1 : -1));
}

// Vendas de um dia: guardadas como texto compacto (uma lista por pagamento, na ordem de CAMPOS) e dividido em
// partes de até 450 mil caracteres (o Firestore aceita no máximo 1 MB por documento e não aceita lista dentro de lista).
const CAMPOS_PAG = ["arquivo", "linha", "data_venda", "hora", "nf", "vendedor", "cliente", "total_venda", "documento", "tipo",
  "grupo", "vencimento", "valor", "usuario", "desconto"];
const TAM_PARTE = 450_000;          // caracteres (acentos ocupam 2 bytes: fica bem abaixo de 1 MB)

export function compactarVendas(v) {
  const texto = JSON.stringify({ ...v, pagamentos: v.pagamentos.map((p) => CAMPOS_PAG.map((c) => p[c] ?? null)) });
  const partes = [];
  for (let i = 0; i < texto.length; i += TAM_PARTE) partes.push(texto.slice(i, i + TAM_PARTE));
  return partes.length ? partes : [""];
}
export function descompactarVendas(partes) {
  const v = JSON.parse(partes.join(""));
  v.pagamentos = v.pagamentos.map((l) => Object.fromEntries(CAMPOS_PAG.map((c, i) => [c, l[i]])));
  return v;
}

async function gravarVendas(k, meta, v) {
  const partes = compactarVendas(v);
  for (let i = 1; i < partes.length; i++) await banco.gravar("caixa_vendas", `${k}~${i}`, { texto: partes[i] });
  await banco.gravar("caixa_vendas", k, { ...meta, n_partes: partes.length, texto: partes[0], qtd_pagamentos: v.pagamentos.length });
}

const cacheVendas = new Map();
/** Vendas lidas de uma data numa versão (hash): {pagamentos, sangrias, suprimentos, total_suprimento, total_sangria, nome}. */
export async function vendasDe(data, hash) {
  const k = `${data}_${hash}`;
  if (!cacheVendas.has(k)) {
    const d = await banco.obter("caixa_vendas", k);
    if (!d) throw new Error(`Não achei as vendas de ${fmtIso(data)} (versão ${hash}).`);
    const partes = [d.texto];
    for (let i = 1; i < (d.n_partes || 1); i++) partes.push((await banco.obter("caixa_vendas", `${k}~${i}`)).texto);
    cacheVendas.set(k, { ...descompactarVendas(partes), nome: d.nome });
  }
  return cacheVendas.get(k);
}

/**
 * Guarda o arquivo lido. Para cada data: sem relatório → v1; igual ao atual → nada; diferente → pergunta(data, atual)
 * decide se substitui (nova versão; fechamentos abertos passam a usar a nova; fechados que mudaram ficam REVER).
 * Retorna mensagens [{texto, tipo}].
 */
export async function guardarRelatorio(lido, pergunta) {
  const { nome, hash, res, datas } = lido;
  const msgs = [];
  const por = quem();
  const t = agora();
  if (!(await banco.obter("caixa_relatorios", hash))) {
    await banco.gravar("caixa_relatorios", hash, { nome, hash, datas, enviado_em: t, enviado_por: por, teste: false });
  }
  if (datas.length > 1) msgs.push({ tipo: "aviso", texto: `Este relatório tem vendas de ${datas.length} datas (${datas.map(fmtIso).join(", ")}): cada data é tratada separadamente.` });
  for (const d of datas) {
    const k = `${d}_${hash}`;
    if (!(await banco.obter("caixa_vendas", k))) await gravarVendas(k, { data: d, hash, nome }, fatia(res, d));
    const doc = await banco.obter("caixa_versoes", d);
    const atual = doc && doc.versoes.find((x) => x.versao === doc.atual);
    if (atual && atual.hash === hash) { msgs.push({ tipo: "aviso", texto: `Este arquivo já é a versão atual (v${atual.versao}) do relatório de ${fmtIso(d)} — nada mudou.` }); continue; }
    if (atual && !(await pergunta(d, atual))) { msgs.push({ tipo: "ok", texto: `Cancelado: continua valendo a v${atual.versao} do relatório de ${fmtIso(d)}.` }); continue; }
    const n = doc ? Math.max(...doc.versoes.map((x) => x.versao)) + 1 : 1;
    const nova = { versao: n, hash, nome, enviado_em: t, enviado_por: por };
    await banco.gravar("caixa_versoes", d, { atual: n, versoes: [...(doc ? doc.versoes : []), nova] });
    if (atual) {
      await reavaliarFechamentos(d, atual, nova);
      msgs.push({ tipo: "ok", texto: `Relatório de ${fmtIso(d)} substituído: agora vale a v${n}. Comprovantes digitados foram mantidos.` });
    } else msgs.push({ tipo: "ok", texto: `Relatório de ${fmtIso(d)} guardado (v1).` });
  }
  return msgs;
}

async function reavaliarFechamentos(data, antiga, nova) {
  const velho = await vendasDe(data, antiga.hash), novo = await vendasDe(data, nova.hash);
  for (const f of await fechamentosDaData(data)) {
    if (f.status === "Aberto") {
      await mudar(f.id, (x) => { x.hash = nova.hash; evento(x, "relatorio", `relatório substituído: passa a usar a v${nova.versao} (por ${quem()})`); });
      continue;
    }
    const resumo = (vs) => { const p = pagsDoFechamento(f, vs.pagamentos); return `${p.length}|${p.reduce((s, x) => s + x.valor, 0)}`; };
    if (resumo(velho) !== resumo(novo)) {
      const motivo = `Relatório de ${fmtIso(data)} substituído pela v${nova.versao} em ${fmtIso(agora())} por ${quem() || "—"}: as vendas deste caixa mudaram`;
      await mudar(f.id, (x) => { x.rever = true; x.rever_motivo = motivo; evento(x, "rever", motivo); });
    }
  }
}

// ------------------------------------------------------------- fechamentos

const evento = (f, tipo, texto = "") => { (f.eventos ||= []).push({ em: agora(), tipo, texto }); };

/** Lê, altera e grava o fechamento numa transação (dois computadores ao mesmo tempo não se atropelam). */
export async function mudar(fid, fn, { exigeAberto = false } = {}) {
  return banco.transacao(async (t) => {
    const f = await t.obter("caixa_fechamentos", fid);
    if (!f || f.excluido) throw new Error(`Fechamento nº ${fid} não encontrado.`);
    if (exigeAberto && f.status !== "Aberto") throw new Error("Este fechamento está FECHADO. Reabra para alterar.");
    const r = fn(f);
    f.atualizado_em = agora();
    t.gravar("caixa_fechamentos", fid, f);
    return r === undefined ? f : r;
  });
}

export async function fechamento(fid) {
  const f = await banco.obter("caixa_fechamentos", String(fid));
  return f && !f.excluido ? f : null;
}
export const fechamentosDaData = async (data) =>
  (await banco.listar("caixa_fechamentos", [["data", "==", data]])).filter((f) => !f.excluido).sort((a, b) => a.id - b.id);
export const fechamentosDoDia = async (data, operadora, exceto = null) =>
  (await fechamentosDaData(data)).filter((f) => f.operadora === operadora && f.id !== exceto);

export async function criarFechamento(data, operadora, conferente, cp = {}) {
  const atual = await versaoAtual(data);
  if (!atual) throw new Error(`Não há relatório de ${fmtIso(data)}.`);
  const id = await proximoNumero("caixa_fechamento");
  const t = agora();
  const f = { id, data, operadora, conferente, hash: atual.hash, status: "Aberto", observacao: "", criado_em: t, atualizado_em: t,
    processado_em: null, fechado_em: null, resultado: null, quem_operou: cp.quem_operou || "", funcionario_id: cp.funcionario_id ?? null,
    nf_ini: cp.nf_ini ?? null, nf_fim: cp.nf_fim ?? null, hora_ini: cp.hora_ini || "", hora_fim: cp.hora_fim || "",
    teste: false, excluido: false, rever: false, rever_motivo: null, comprovantes: [], prox_comp: 1, decisoes: [],
    sangrias_marcadas: [], dinheiro: null, criado_por: usuario ? usuario.uid : "",
    eventos: [{ em: t, tipo: "criado", texto: `por ${conferente}` + (cp.quem_operou ? ` — operou: ${cp.quem_operou}` : "") }] };
  await banco.gravar("caixa_fechamentos", String(id), f);
  return id;
}

export const eCompartilhado = (operadora) => eUsuarioCompartilhado(operadora, cfg.caixa.usuarios_compartilhados);
export const recorteDe = (f) => new cx.Recorte({ nf_ini: f.nf_ini, nf_fim: f.nf_fim, hora_ini: f.hora_ini || "", hora_fim: f.hora_fim || "" });
export const pagsDoFechamento = (f, pagamentos) => cx.pagamentosDoUsuario(pagamentos, f.operadora, f.data, recorteDe(f));
export const nomeOperadora = (f) => f.operadora + (f.quem_operou ? ` (${f.quem_operou})` : "");

export function statusDe(f) {
  if (f.status === "Fechado") return f.rever ? "REVER" : "FECHADO";
  return "PROCESSANDO";
}
export function escolherFechamento(fs) {
  if (!fs.length) return null;
  const fechados = fs.filter((f) => f.status === "Fechado");
  return (fechados.length ? fechados : fs).reduce((a, b) => (b.id > a.id ? b : a));
}
export function statusResumo(fs) {
  const sts = new Set(fs.map(statusDe));
  return sts.has("REVER") ? "REVER" : sts.has("PROCESSANDO") ? "PROCESSANDO" : "FECHADO";
}

// ------------------------------------------------------------- usuário compartilhado (treinamento01…)

async function vendasDoFechamento(f) {
  return new Set(pagsDoFechamento(f, (await vendasDe(f.data, f.hash)).pagamentos).map((p) => p.nf));
}

export async function conflitos(data, operadora, nfs, exceto = null) {
  const saida = [];
  for (const o of await fechamentosDoDia(data, operadora, exceto)) {
    const vs = await vendasDoFechamento(o);
    const comum = [...nfs].filter((n) => vs.has(n));
    if (comum.length) saida.push({ id: o.id, nome: nomeOperadora(o), recorte: recorteDe(o).descricao(),
      nfs: comum.sort((a, b) => a.length - b.length || (a < b ? -1 : a > b ? 1 : 0)) });
  }
  return saida;
}

export async function sobras(data, operadora, pagamentos) {
  const todas = cx.vendas(cx.pagamentosDoUsuario(pagamentos, operadora, data));
  const fechs = await fechamentosDoDia(data, operadora);
  const cobertas = new Set();
  for (const o of fechs) (await vendasDoFechamento(o)).forEach((n) => cobertas.add(n));
  const faltam = Object.entries(todas).filter(([nf]) => !cobertas.has(nf)).map(([, v]) => v).sort((a, b) => (a.hora < b.hora ? -1 : a.hora > b.hora ? 1 : 0));
  return { qtd: faltam.length, total: Object.keys(todas).length, n_fechamentos: fechs.length,
    valor: reais(faltam.reduce((s, v) => s + v.valor, 0)), hora_ini: faltam.length ? faltam[0].hora.slice(0, 5) : "",
    hora_fim: faltam.length ? faltam[faltam.length - 1].hora.slice(0, 5) : "", nfs: faltam.slice(0, 30).map((v) => v.nf) };
}

const RE_HHMM = /^([01]\d|2[0-3]):[0-5]\d$/;
/** Campos do fechamento de usuário compartilhado: quem operou (obrigatório), caixa (série) e horário. → [cp, erros] */
export async function lerCompartilhado(form, operadora, data, pagamentos, exceto = null) {
  const erros = [];
  const cp = { funcionario_id: null, quem_operou: "", nf_ini: null, nf_fim: null, hora_ini: "", hora_fim: "" };
  const nome = (form.quem_operou || "").split(/\s+/).filter(Boolean).join(" ").slice(0, 80);
  const fidTxt = String(form.funcionario_id || "").trim();
  if (/^\d+$/.test(fidTxt)) {               // escolhido da lista de funcionários
    let func = null;
    try { func = await (await import("../funcionarios/dados.js")).funcionario(Number(fidTxt)); } catch { func = null; }
    if (!func) erros.push("Funcionário escolhido não encontrado.");
    else { cp.funcionario_id = func.id; cp.quem_operou = func.nome; }
  } else if (nome) cp.quem_operou = nome;
  else erros.push(`“${operadora}” é um usuário COMPARTILHADO: informe QUEM OPEROU (escolha da lista de funcionários ou digite o nome de quem está em experiência).`);
  const serie = (form.serie || "").trim();
  if (serie) {
    const [a, b] = serie.split("-").map(Number);
    if (Number.isInteger(a) && Number.isInteger(b)) { cp.nf_ini = Math.min(a, b); cp.nf_fim = Math.max(a, b); }
    else erros.push("Caixa (série da NFC-e) inválido.");
  }
  for (const [campo, rot] of [["hora_ini", "Horário inicial"], ["hora_fim", "Horário final"]]) {
    const v = (form[campo] || "").trim().slice(0, 5);
    if (v && !RE_HHMM.test(v)) erros.push(`${rot} inválido (use HH:MM, ex. 14:59).`);
    else cp[campo] = v;
  }
  if (cp.hora_ini && cp.hora_fim && cp.hora_ini > cp.hora_fim) erros.push("O horário inicial é depois do final.");
  if (erros.length) return [cp, erros];
  const rec = new cx.Recorte(cp);
  const nfs = new Set(cx.pagamentosDoUsuario(pagamentos, operadora, data, rec).map((p) => p.nf));
  if (!nfs.size) erros.push(`Nenhuma venda de ${operadora} em ${fmtIso(data)} no recorte escolhido (${rec.descricao()}).`);
  for (const c of await conflitos(data, operadora, nfs, exceto)) {
    const mostra = c.nfs.slice(0, 8).join(", ") + (c.nfs.length > 8 ? "…" : "");
    erros.push(`${c.nfs.length} venda(s) deste recorte já estão no fechamento nº ${c.id} — ${c.nome}, ${c.recorte} (NF ${mostra}). A mesma venda não pode entrar em dois fechamentos: ajuste o caixa ou o horário.`);
  }
  return [cp, erros];
}

/** Funcionários ativos para “quem operou”; quem usa este login compartilhado (ou está em experiência) vem primeiro.
 *  Quem não pode ver Funcionários recebe a lista vazia (digita o nome). */
export async function funcionariosParaEscolha(operadora) {
  let lista = [];
  try { lista = await (await import("../funcionarios/dados.js")).funcionarios(); } catch { return []; }
  const op = String(operadora || "").toLowerCase();
  return lista.map((x) => ({ id: x.id, nome: x.nome, apelido: x.apelido || "", usa: (x.usuario_compartilhado || "") === op, experiencia_ate: x.experiencia_ate || "" }))
    .sort((a, b) => (a.usa !== b.usa ? (a.usa ? -1 : 1) : !a.experiencia_ate !== !b.experiencia_ate ? (a.experiencia_ate ? -1 : 1) : a.nome.toLowerCase().localeCompare(b.nome.toLowerCase())));
}

// ------------------------------------------------------------- códigos do Siscomsoft (sangria vem com código)

export async function codigos() { return ((await banco.obter("caixa_config", "codigos")) || {}).mapa || {}; }
export async function salvarCodigo(codigo, login) {
  const mapa = await codigos();
  mapa[codigo.trim()] = login.trim();
  await banco.gravar("caixa_config", "codigos", { mapa, atualizado_em: agora() });
}
export async function removerCodigo(codigo) {
  const mapa = await codigos();
  delete mapa[codigo];
  await banco.gravar("caixa_config", "codigos", { mapa, atualizado_em: agora() });
}

// ------------------------------------------------------------- resultado (porta de calcular)

async function sangriasMarcadasEmOutros(f) {
  const r = {};
  for (const o of await fechamentosDoDia(f.data, f.operadora, f.id)) for (const k of o.sangrias_marcadas || []) r[k] = o.id;
  return r;
}

export async function sangriasDoFechamento(f, vs, mapaCodigos = null) {
  const cods = mapaCodigos || (await codigos());
  const marcadas = new Set(f.sangrias_marcadas || []);
  const compartilhado = eCompartilhado(f.operadora);
  const rec = recorteDe(f);
  const emOutros = compartilhado ? await sangriasMarcadasEmOutros(f) : {};
  const grupos = {};
  for (const [nome, lista] of [["sangrias", vs.sangrias], ["suprimentos", vs.suprimentos]]) {
    const minhas = [], deOutros = [], semDono = [], aConfirmar = [];
    for (let s of cx.sangriasComChave(lista)) {
      if (s.data !== f.data) continue;
      const dono = cods[s.usuario_codigo] ?? null;
      s = { ...s, dono, marcada: marcadas.has(s.chave) };
      if (compartilhado && (dono === f.operadora || dono === null)) {
        if (s.marcada) minhas.push(s);
        else if (s.chave in emOutros) deOutros.push({ ...s, dono: `fechamento nº ${emOutros[s.chave]}` });
        else aConfirmar.push({ ...s, no_horario: rec.contemHora(s.hora) });
      } else if (dono === f.operadora || (dono === null && s.marcada)) minhas.push(s);
      else if (dono === null) semDono.push(s);
      else deOutros.push(s);
    }
    grupos[nome] = { minhas, de_outros: deOutros, sem_dono: semDono, a_confirmar: aConfirmar };
  }
  return grupos;
}

/** Resultado da conferência (sempre recalculado enquanto o fechamento está aberto). */
export async function calcular(f, opcoes = {}) {
  const tiposVale = cx.tiposValeDoConfig(cfg);
  const vs = opcoes.vendas || (await vendasDe(f.data, f.hash));
  const nomeRel = opcoes.nomeRelatorio ?? vs.nome;
  const pags = pagsDoFechamento(f, vs.pagamentos);
  const sg = await sangriasDoFechamento(f, vs, opcoes.codigos);
  const minhasSangrias = sg.sangrias.minhas;
  const todos = (f.comprovantes || []).map((r) => ({ id: r.id, carteira: r.carteira, valor: r.valor, ordem: r.ordem }));
  const lancadosDinheiro = todos.filter((x) => x.carteira === cx.DINHEIRO);
  const comps = todos.filter((x) => x.carteira !== cx.DINHEIRO);
  const usouF5 = comps.some((x) => x.carteira === cx.SANGRIA);
  const sistema = cx.itensSistema(pags, f.operadora, f.data, tiposVale, usouF5 ? minhasSangrias : []);
  const decisoes = Object.fromEntries((f.decisoes || []).map((d) => [d.chave, d.decisao]));
  const rejeitadas = new Set(Object.entries(decisoes).filter(([, d]) => d === "rejeitada").map(([k]) => k));
  const ocs = cx.conferir(sistema, comps, cx.regrasDoConfig(cfg), rejeitadas);
  const ordemTipo = Object.fromEntries([...cx.ERROS, ...cx.SUGESTOES, cx.OK].map((t, n) => [t, n]));
  const chaveOrd = (o) => [ordemTipo[o.tipo], cx.carteiraOcorrencia(o), Math.min(...(o.comprovantes.length ? o.comprovantes.map((c) => c.ordem) : [1e9]))];
  ocs.sort((a, b) => { const x = chaveOrd(a), y = chaveOrd(b); for (let i = 0; i < 3; i++) if (x[i] !== y[i]) return x[i] < y[i] ? -1 : 1; return 0; });

  const resumo = cx.resumoCarteiras(sistema, comps);
  const totais = cx.totaisSistema(pags, f.operadora, f.data, tiposVale);
  const contagem = {};
  for (const o of ocs) contagem[o.tipo] = (contagem[o.tipo] || 0) + 1;

  // ---- dinheiro: (lançado F6 + sangrias do RELATÓRIO − troco) × vendas em dinheiro
  const din = f.dinheiro || { modo: "cedulas", cedulas: {}, contado: null, suprimento: null };
  const supDetalhado = sg.suprimentos.minhas.reduce((s, x) => s + x.centavos, 0);
  let suprimento, origemSup;
  if (din.suprimento !== null && din.suprimento !== undefined) [suprimento, origemSup] = [din.suprimento, "informado no fechamento"];
  else if (sg.suprimentos.minhas.length) [suprimento, origemSup] = [supDetalhado, "do relatório (detalhado)"];
  else [suprimento, origemSup] = [0, "não informado — considerado 0,00"];
  const totalSangrias = minhasSangrias.reduce((s, x) => s + x.centavos, 0);
  const vendasDinheiro = totais.dinheiro.valor;
  let avisoDinheiro = "", lancado = null, origemLancado = "";
  if (lancadosDinheiro.length) {
    lancado = lancadosDinheiro.reduce((s, x) => s + x.valor, 0);
    origemLancado = `F6 — ${lancadosDinheiro.length} lançamento(s)`;
    if (din.contado !== null && din.contado !== undefined && din.contado !== lancado) {
      avisoDinheiro = `A tela “Contagem do dinheiro” também tem um valor (R$ ${reais(din.contado)}); vale o lançado no F6.`;
    }
  } else if (din.contado !== null && din.contado !== undefined) [lancado, origemLancado] = [din.contado, "contagem da gaveta"];
  let situacao, dif, totalConf, rotuloSit, contaTxt;
  if (lancado !== null) {
    const conta = cx.conferirDinheiroVendas(lancado, totalSangrias, suprimento, vendasDinheiro, cfg.caixa.tolerancia_dinheiro);
    [situacao, dif, totalConf] = [conta.situacao, conta.diferenca, conta.total_conferido];
    rotuloSit = situacao === cx.CONFERE ? "CONFERE" : `${situacao} R$ ${reais(Math.abs(dif))}`;
    contaTxt = `${reais(lancado)} (dinheiro) + ${reais(totalSangrias)} (sangria do relatório) − ${reais(suprimento)} (troco) = ${reais(totalConf)} × vendido ${reais(vendasDinheiro)} → ${rotuloSit}`;
  } else {
    [situacao, dif, totalConf, rotuloSit, contaTxt] = ["", null, null, "dinheiro ainda não lançado (F6)", ""];
  }
  const dinheiro = { suprimento: reais(suprimento), origem_suprimento: origemSup, vendas: reais(vendasDinheiro),
    qtd_vendas: totais.dinheiro.qtd, sangrias: reais(totalSangrias), qtd_sangrias: minhasSangrias.length,
    lancado: lancado !== null ? reais(lancado) : "", origem_lancado: origemLancado,
    total_conferido: totalConf !== null ? reais(totalConf) : "", diferenca: dif !== null ? reais(dif) : "", conta: contaTxt,
    aviso: avisoDinheiro, situacao, rotulo: rotuloSit, modo: din.modo,
    total_suprimento_relatorio: vs.total_suprimento !== null && vs.total_suprimento !== undefined ? reais(vs.total_suprimento) : "" };

  const linha = (rotulo, qtdS, sis, qtdC, conf, sit = null) => {
    const difL = conf !== null ? conf - sis : null;
    const s = sit || (difL === 0 ? "OK" : difL === null ? "—" : "DIFERENÇA");
    return { rotulo, qtd_sistema: qtdS, sistema: reais(sis), qtd_conferido: qtdC, conferido: conf !== null ? reais(conf) : "—",
      diferenca: difL !== null ? reais(difL) : "—", diferenca_centavos: difL, situacao: s,
      classe: s === "OK" || s === "CONFERE" ? "ok" : s === "—" ? "falta" : "problema" };
  };
  const resumoFech = [CREDITO, DEBITO, PIX, cx.VALE].map((k) => linha(ROTULO[k], resumo[k].qtd_sistema, resumo[k].valor_sistema, resumo[k].qtd_comprovantes, resumo[k].valor_comprovantes));
  resumoFech.push(linha("Dinheiro (lançado + sangrias − troco × vendido)", totais.dinheiro.qtd, vendasDinheiro, null, totalConf, lancado !== null ? rotuloSit : "—"));
  if (usouF5) resumoFech.push(linha("Sangrias (comprovantes F5 × relatório)", resumo[cx.SANGRIA].qtd_sistema, resumo[cx.SANGRIA].valor_sistema, resumo[cx.SANGRIA].qtd_comprovantes, resumo[cx.SANGRIA].valor_comprovantes));
  else resumoFech.push({ rotulo: "Sangrias (do relatório)", qtd_sistema: minhasSangrias.length, sistema: reais(totalSangrias), qtd_conferido: null,
    conferido: "—", diferenca: "—", diferenca_centavos: null, situacao: "comprovantes não lançados (F5 é opcional)", classe: "falta" });
  resumoFech.push({ rotulo: "Suprimento (troco inicial)", qtd_sistema: null, sistema: reais(suprimento), qtd_conferido: null, conferido: "—",
    diferenca: "—", diferenca_centavos: null, situacao: origemSup, classe: "falta" });

  const fmtSangria = (s) => ({ chave: s.chave, data: fmtIso(s.data), hora: s.hora, observacao: s.observacao, valor: reais(s.centavos),
    codigo: s.usuario_codigo, dono: s.dono || "", marcada: s.marcada, no_horario: s.no_horario || false });
  const mapear = (g) => Object.fromEntries(Object.entries(g).map(([k, v]) => [k, v.map(fmtSangria)]));
  const somaR = (k) => Object.values(resumo).reduce((s, r) => s + r[k], 0);
  const vales = cx.valesDoDia(pags, f.data, f.operadora, tiposVale).map((v) => ({ documento: v.documento, hora: v.hora, valor: reais(v.valor),
    nome: v.cliente.exibicao, codigo_cliente: v.cliente.codigo, tipo: "", socio: "", funcionario: "" }));

  return {
    resumo_fechamento: resumoFech,
    dinheiro,
    sangrias: mapear(sg.sangrias),
    suprimentos: mapear(sg.suprimentos),
    vales,
    carteiras: cx.CARTEIRAS.map((c) => ({ carteira: c, rotulo: ROTULO[c], qtd_sistema: resumo[c].qtd_sistema, valor_sistema: reais(resumo[c].valor_sistema),
      qtd_comprovantes: resumo[c].qtd_comprovantes, valor_comprovantes: reais(resumo[c].valor_comprovantes), diferenca: reais(resumo[c].diferenca),
      diferenca_centavos: resumo[c].diferenca })),
    total_sistema: reais(somaR("valor_sistema")),
    total_comprovantes: reais(somaR("valor_comprovantes")),
    total_diferenca: reais(somaR("diferenca")),
    total_diferenca_centavos: somaR("diferenca"),
    fora_do_banco: Object.entries(totais.fora_do_banco).map(([tipo, v]) => ({ tipo, qtd: v.qtd, valor: reais(v.valor) })),
    ocorrencias: ocs.map((o) => ({ tipo: o.tipo, classe: cx.classeOcorrencia(o), mensagem: o.mensagem, chave: cx.chaveOcorrencia(o),
      carteira: cx.carteiraOcorrencia(o), decisao: cx.SUGESTOES.includes(o.tipo) ? decisoes[cx.chaveOcorrencia(o)] || "" : "",
      sistema: o.sistema.map((i) => ({ carteira: i.carteira, valor: reais(i.valor), documento: i.documento, hora: i.hora, nf: i.nf })),
      comprovantes: o.comprovantes.map((c) => ({ ordem: c.ordem, carteira: c.carteira, valor: reais(c.valor) })) })),
    contagem,
    n_ok: contagem[cx.OK] || 0,
    n_sugestoes: cx.SUGESTOES.reduce((s, t) => s + (contagem[t] || 0), 0),
    n_pendentes: ocs.filter((o) => cx.SUGESTOES.includes(o.tipo) && !decisoes[cx.chaveOcorrencia(o)]).length,
    n_erros: cx.ERROS.reduce((s, t) => s + (contagem[t] || 0), 0),
    relatorio: nomeRel,
    operadora: nomeOperadora(f),
    recorte: eCompartilhado(f.operadora) || !recorteDe(f).vazio ? recorteDe(f).descricao() : "",
    qtd_vendas: new Set(pags.map((p) => p.nf)).size,
  };
}

// ------------------------------------------------------------- ações do fechamento

export function estadoDigitacao(f) {
  const por = Object.fromEntries(cx.CARTEIRAS_DIGITACAO.map((c) => [c, { qtd: 0, soma: 0 }]));
  for (const c of f.comprovantes) { por[c.carteira].qtd += 1; por[c.carteira].soma += c.valor; }
  return {
    lancados: [...f.comprovantes].sort((a, b) => b.ordem - a.ordem),
    carteiras: por,
    total: { qtd: f.comprovantes.length, soma: f.comprovantes.reduce((s, c) => s + c.valor, 0) },
  };
}

export const incluirComprovante = (fid, carteira, valor) => mudar(fid, (f) => {
  if (!cx.CARTEIRAS_DIGITACAO.includes(carteira)) throw new Error("Carteira inválida.");
  const ordem = f.comprovantes.reduce((m, c) => Math.max(m, c.ordem), 0) + 1;
  f.comprovantes.push({ id: f.prox_comp++, ordem, carteira, valor, criado_em: agora(), origem: "" });
}, { exigeAberto: true });

export const alterarComprovante = (fid, cid, carteira, valor) => mudar(fid, (f) => {
  const c = f.comprovantes.find((x) => x.id === cid);
  if (!c) throw new Error("Lançamento não encontrado.");
  Object.assign(c, { carteira, valor });
}, { exigeAberto: true });

export const excluirComprovante = (fid, cid) => mudar(fid, (f) => {
  const n = f.comprovantes.length;
  f.comprovantes = f.comprovantes.filter((x) => x.id !== cid);
  if (f.comprovantes.length === n) throw new Error("Lançamento não encontrado.");
}, { exigeAberto: true });

/** Ctrl+Z: apaga o último lançamento incluído. Retorna o fechamento e o que foi desfeito. */
export async function desfazer(fid) {
  let desfeito = null;
  const f = await mudar(fid, (x) => {
    if (!x.comprovantes.length) throw new Error("Nada para desfazer.");
    const ultimo = x.comprovantes.reduce((a, b) => (b.id > a.id ? b : a));
    desfeito = ultimo;
    x.comprovantes = x.comprovantes.filter((c) => c.id !== ultimo.id);
  }, { exigeAberto: true });
  return { f, desfeito };
}

export const decidir = (fid, chave, decisao) => mudar(fid, (f) => {
  f.decisoes = (f.decisoes || []).filter((d) => d.chave !== chave);
  if (decisao !== "desfazer") f.decisoes.push({ chave, decisao, em: agora() });
}, { exigeAberto: true });

export const salvarObservacao = (fid, texto) => mudar(fid, (f) => { f.observacao = texto; }, { exigeAberto: true });

export const marcarProcessado = (fid) => mudar(fid, (f) => { f.processado_em = agora(); evento(f, "processado"); }, { exigeAberto: true });

/** Vales de SÓCIO deste fechamento → “Consumo na loja (vale)” na Gestão dos Sócios (não duplica). Devolve quantos lançou. */
export async function registrarValesDoFechamento(f) {
  const vs = await vendasDe(f.data, f.hash);
  const vales = cx.valesDoDia(pagsDoFechamento(f, vs.pagamentos), f.data, f.operadora, cx.tiposValeDoConfig(cfg));
  if (!vales.length) return 0;
  const { classificarVales } = await import("../funcionarios/dados.js");
  const classificados = await classificarVales(vales);
  if (!classificados.some((v) => v.tipo === "socio")) return 0;
  const { registrarValesDeSocio } = await import("../socios/dados.js");
  return registrarValesDeSocio(classificados, vs.nome);
}

export async function marcarSangria(fid, chave, marcar) {
  const f = await fechamento(fid);
  if (marcar && eCompartilhado(f.operadora)) {
    const outro = (await sangriasMarcadasEmOutros(f))[chave];
    if (outro) throw new Error(`Esta sangria já foi confirmada no fechamento nº ${outro} — não pode entrar em dois.`);
  }
  return mudar(fid, (x) => {
    const s = new Set(x.sangrias_marcadas || []);
    if (marcar) s.add(chave); else s.delete(chave);
    x.sangrias_marcadas = [...s];
  }, { exigeAberto: true });
}

export const salvarDinheiro = (fid, modo, cedulas, contado, suprimento) =>
  mudar(fid, (f) => { f.dinheiro = { modo, cedulas, contado, suprimento, atualizado_em: agora() }; }, { exigeAberto: true });

export async function fechar(fid, observacao) {
  if (observacao !== undefined) await salvarObservacao(fid, observacao);
  const f = await fechamento(fid);
  if (f.status !== "Aberto") throw new Error("Este fechamento já está FECHADO.");
  await registrarValesDoFechamento(f);
  const r = await calcular(f);
  return mudar(fid, (x) => {
    const t = agora();
    Object.assign(x, { status: "Fechado", fechado_em: t, resultado: JSON.stringify(r) });
    evento(x, "fechado");
  }, { exigeAberto: true });
}

export async function reabrir(fid, motivo) {
  const atual = await versaoAtual((await fechamento(fid)).data);
  let trocou = null;
  await mudar(fid, (f) => {
    if (f.status !== "Fechado") return;
    Object.assign(f, { status: "Aberto", fechado_em: null, resultado: null, rever: false, rever_motivo: null });
    evento(f, "reaberto", `${motivo} (por ${quem()})`);
    if (atual && atual.hash !== f.hash) {
      f.hash = atual.hash; trocou = atual.versao;
      evento(f, "relatorio", `reaberto: passa a usar a versão atual v${atual.versao}`);
    }
  });
  await auditar("fechamento_caixa", fid, "reabrir", { motivo });
  return trocou;
}

export async function apagar(fid, motivo) {
  const f = await fechamento(fid);
  await mudar(fid, (x) => {
    const t = agora();
    Object.assign(x, { excluido: true, excluido_em: t, excluido_por: quem(), motivo_exclusao: motivo });
    evento(x, "excluido", `por ${quem()} — ${motivo}`);
  });
  await auditar("fechamento_caixa", fid, "excluir", { descricao: `nº ${fid} — ${nomeOperadora(f)} — ${f.data} — ${f.status}`,
    comprovantes: f.comprovantes.length, motivo });
}

export async function alterarCompartilhado(fid, cp) {
  return mudar(fid, (f) => {
    const antes = { quem_operou: f.quem_operou, nf_ini: f.nf_ini, nf_fim: f.nf_fim, hora_ini: f.hora_ini, hora_fim: f.hora_fim };
    Object.assign(f, cp);
    evento(f, "recorte", `por ${quem()} — antes: ${JSON.stringify(antes)}`);
  }, { exigeAberto: true });
}

/** Histórico: os fechamentos (mais novos primeiro), de uma data ou de um mês ("AAAA-MM"), com filtro de operadora. */
export async function listar({ data = "", mes = "", operadora = "" } = {}) {
  const filtros = data ? [["data", "==", data]] : mes ? [["data", ">=", `${mes}-01`], ["data", "<=", `${mes}-31`]] : [];
  const op = operadora.toLowerCase();
  return (await banco.listar("caixa_fechamentos", filtros))
    .filter((f) => !f.excluido && !f.teste && (!op || f.operadora.toLowerCase().includes(op) || (f.quem_operou || "").toLowerCase().includes(op)))
    .sort((a, b) => (a.data === b.data ? b.id - a.id : a.data < b.data ? 1 : -1))
    .slice(0, 300);
}

export { normaliza };

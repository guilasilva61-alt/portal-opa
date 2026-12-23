// Administração › Trazer dados do portal antigo (só ADMIN).
// 1) No computador do portal antigo: py -3 ferramentas\exportar_portal_antigo.py  → gera um .json (fica fora do projeto).
// 2) Aqui: abrir o .json → PRÉVIA (o que entra, o que já existe e fica como está, o que precisa ser refeito à mão)
//    → confirmar → grava. Cada registro trazido leva o campo migrado = "<tabela>:<nº antigo>": rodar de novo não duplica.
// Nada da nuvem é apagado nem substituído: o que já existe (mesmo sócio, mesmo funcionário, mesmo código…) fica como está.
// Senhas não vêm: os usuários são criados de novo em Administração › Usuários (cada um com o próprio e-mail).
import { rota, ir } from "../main.js";
import { banco, proximoNumero, agora } from "../banco.js";
import { html, cru, avisar, acao, confirmar, $ } from "../ui.js";
import * as sessao from "../sessao.js";
import { normaliza } from "../util.js";
import { submenuAdmin } from "./admin_extras.js";

const bool = (v) => v === true || v === 1 || v === "1";
const json = (t, padrao) => { if (t === null || t === undefined || t === "") return padrao; if (typeof t !== "string") return t; try { return JSON.parse(t); } catch { return padrao; } };
const nome = (s) => normaliza(String(s || "")).replace(/\s+/g, " ").trim();
const porQuem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
const b64Arquivo = (b64, nomeArq, tipo = "") => { const bin = atob(b64), u = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i); return new File([u], nomeArq, { type: tipo }); };
const tipoDe = (n) => ({ ".pdf": "application/pdf", ".png": "image/png", ".jpg": "image/jpeg", ".jpeg": "image/jpeg", ".webp": "image/webp" })[(String(n).match(/\.[^.]+$/) || [""])[0].toLowerCase()] || "";

/** Confere o arquivo (formato, versão) → doc ou erro. */
export function lerExportacao(texto) {
  let d;
  try { d = JSON.parse(texto); } catch { throw new Error("Este arquivo não é o .json gerado pelo exportar_portal_antigo.py."); }
  if (!d || d.formato !== "portal-opa-antigo" || !d.tabelas) throw new Error("Este arquivo não é o .json gerado pelo exportar_portal_antigo.py.");
  if (d.versao !== 1) throw new Error(`Versão do arquivo (${d.versao}) desconhecida: gere de novo com o exportar_portal_antigo.py desta versão do portal.`);
  return d;
}

async function migrados(col) {
  return new Map((await banco.listar(col)).filter((x) => x.migrado).map((x) => [x.migrado, x._id]));
}

/** Monta o plano (só LÊ a nuvem). → {secoes:[{nome, criar, iguais, avisos}], manuais:[...], usuarios:[...], _ops}. */
export async function planejar(doc) {
  const T = (k) => doc.tabelas[k] || [];
  const secoes = [], manuais = [], ops = [];
  const sec = (nomeSec) => { const s = { nome: nomeSec, criar: [], iguais: [], avisos: [] }; secoes.push(s); return s; };

  // ---------- funcionários (precisa vir antes: os outros apontam para eles)
  const sF = sec("Funcionários (cadastro, dados pessoais, salário)");
  const funcsNuvem = await banco.listar("funcionarios");
  const porNome = new Map(funcsNuvem.filter((f) => !f.excluido).map((f) => [nome(f.nome), Number(f._id)]));
  const jaF = await migrados("funcionarios");
  const mapaF = new Map();               // id antigo → id na nuvem (número) ou "novo:<id antigo>"
  for (const f of T("pessoal.funcionarios")) {
    const k = `funcionarios:${f.id}`;
    if (jaF.has(k)) { mapaF.set(f.id, Number(jaF.get(k))); sF.iguais.push(`${f.nome} (já trazido)`); continue; }
    if (!bool(f.excluido) && porNome.has(nome(f.nome))) { mapaF.set(f.id, porNome.get(nome(f.nome))); sF.iguais.push(`${f.nome} (já cadastrado na nuvem)`); continue; }
    mapaF.set(f.id, `novo:${f.id}`);
    sF.criar.push(`${f.nome}${bool(f.excluido) ? " (excluído — vem como excluído)" : ""}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const id = await proximoNumero("funcionarios"), t = agora();
      ctx.func.set(f.id, id);
      const d = { nome: f.nome, apelido: f.apelido || "", funcao: f.funcao || "", setor: f.setor || "", empresa: f.empresa || "", turno: f.turno || "",
        admissao: f.admissao || null, desligamento: f.desligamento || null, usuario_siscomsoft: f.usuario_siscomsoft || "", experiencia_ate: f.experiencia_ate || null,
        usuario_compartilhado: f.usuario_compartilhado || "", encostado_desde: f.encostado_desde || null, codigo_siscomsoft: f.codigo_siscomsoft || "",
        limite_vale: f.limite_vale ?? null, admissao_a_confirmar: bool(f.admissao_a_confirmar), socio_id: null, usuario_sugerido: f.usuario_sugerido || "",
        excluido: bool(f.excluido), criado_em: f.criado_em || t, atualizado_em: t, migrado: `funcionarios:${f.id}` };
      ctx.socioDoFunc.set(id, f.socio_id ?? null);
      await banco.gravar("funcionarios", String(id), d);
      const pes = Object.fromEntries(["cpf", "celular", "endereco", "bairro", "cidade", "uf", "cep"].filter((c) => f[c]).map((c) => [c, f[c]]));
      if (Object.keys(pes).length) await banco.gravar("funcionarios_pessoal", String(id), { ...pes, atualizado_em: t });
      if (f.salario_carteira !== null && f.salario_carteira !== undefined || f.empresa_pagadora)
        await banco.gravar("funcionarios_folha", String(id), { salario_carteira: f.salario_carteira ?? null, empresa_pagadora: f.empresa_pagadora || "", atualizado_em: t });
      ctx.n("funcionarios");
    } });
  }
  const funcId = (ctx, antigo) => { if (antigo === null || antigo === undefined) return null; const m = mapaF.get(antigo); return typeof m === "number" ? m : ctx.func.get(antigo) ?? null; };

  // ---------- sócios
  const sS = sec("Sócios (cadastro, movimentações, vales, descartes)");
  const sociosNuvem = (await banco.listar("socios")).filter((s) => !s.excluido);
  const mapaS = new Map();
  for (const s of T("financeiro.socios")) {
    const achou = sociosNuvem.find((x) => nome(x.nome) === nome(s.nome) || (s.nome_completo && nome(x.nome_completo) === nome(s.nome_completo)));
    if (achou) {
      mapaS.set(s.id, Number(achou._id));
      const dif = ["participacao", "nomes_banco"].filter((c) => String(achou[c] ?? "") !== String(s[c] ?? ""));
      sS.iguais.push(`${s.nome} (já cadastrado${dif.length ? ` — no portal antigo ${dif.join(" e ")} estava diferente; confira em Sócios › Cadastro` : ""})`);
      continue;
    }
    if (bool(s.excluido)) continue;
    mapaS.set(s.id, `novo:${s.id}`);
    sS.criar.push(`sócio ${s.nome}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const id = await proximoNumero("socios"), t = agora();
      ctx.soc.set(s.id, id);
      await banco.gravar("socios", String(id), { nome: s.nome, nome_completo: s.nome_completo || "", participacao: s.participacao ?? 0, participacao_provisoria: bool(s.participacao_provisoria),
        nomes_banco: s.nomes_banco || "", ativo: bool(s.ativo), excluido: false, criado_em: s.criado_em || t, atualizado_em: t, migrado: `socios:${s.id}` });
      ctx.n("socios");
    } });
  }
  const socId = (ctx, antigo) => { const m = mapaS.get(antigo); return typeof m === "number" ? m : ctx.soc.get(antigo) ?? null; };
  ops.push({ etapa: 2, fn: async (ctx) => {          // vínculo funcionário ↔ sócio e a lista de nomes que o caixa usa
    for (const [fid, sid] of ctx.socioDoFunc) if (sid !== null) { const n = socId(ctx, sid); if (n) await banco.atualizar("funcionarios", String(fid), { socio_id: n }); }
    if (ctx.soc.size) {
      const ss = (await banco.listar("socios")).filter((s) => !s.excluido).map((s) => ({ id: Number(s._id), nome: s.nome, nome_completo: s.nome_completo, nomes_banco: s.nomes_banco, ativo: s.ativo }));
      await banco.gravar("socios_nomes", "lista", { socios: ss.sort((a, b) => a.id - b.id), atualizado_em: agora() });
    }
  } });
  const jaM = await migrados("socios_movs");
  for (const m of T("financeiro.movimentacoes")) {
    const k = `movimentacoes:${m.id}`;
    if (jaM.has(k)) { sS.iguais.push(`movimentação nº ${m.id} (já trazida)`); continue; }
    const trava = m.extrato_chave ? await banco.obter("socios_vinculos", m.extrato_chave) : null;
    if (trava && trava.ativo && !bool(m.excluido)) { sS.iguais.push(`movimentação nº ${m.id} de ${m.data} (esse lançamento já está na nuvem)`); continue; }
    sS.criar.push(`movimentação de ${m.data} · ${m.tipo} · R$ ${(m.valor / 100).toFixed(2).replace(".", ",")}${bool(m.excluido) ? " (excluída)" : ""}`);
    ops.push({ etapa: 3, fn: async (ctx) => {
      const sid = socId(ctx, m.socio_id);
      if (!sid) { ctx.aviso(`Movimentação nº ${m.id} não trazida: o sócio dela não foi encontrado.`); return; }
      let comp = null, compNome = null;
      const arq = m.comprovante && (doc.arquivos || {})[`comprovantes/${m.comprovante}`];
      if (arq) {
        const { salvarComprovante } = await import("./socios/dados.js");
        const [id, nm, erro] = await salvarComprovante(b64Arquivo(arq, m.comprovante_nome || m.comprovante, tipoDe(m.comprovante)));
        if (erro) ctx.aviso(`Comprovante da movimentação nº ${m.id}: ${erro}`); else { comp = id; compNome = m.comprovante_nome || nm; }
      } else if (m.comprovante) ctx.aviso(`Movimentação nº ${m.id}: o arquivo do comprovante não veio no .json.`);
      const n = await proximoNumero("socios_movs"), t = agora();
      await banco.gravar("socios_movs", String(n), { data: m.data, socio_id: sid, direcao: m.direcao, tipo: m.tipo, valor: m.valor, forma: m.forma || "", empresa: m.empresa || "",
        conta: m.conta || "", motivo: m.motivo || "", comprovante: comp, comprovante_nome: compNome, extrato_chave: m.extrato_chave || null, extrato_desc: m.extrato_desc || null,
        mes: String(m.data).slice(0, 7), registrado_por: m.registrado_por || "", criado_em: m.criado_em || t, atualizado_em: t, excluido: bool(m.excluido), teste: bool(m.teste), migrado: k });
      if (m.extrato_chave && !bool(m.excluido)) await banco.gravar("socios_vinculos", m.extrato_chave, { ativo: true, tipo: "mov", ref_id: n, teve_mov: true, em: t });
      ctx.n("socios_movs");
    } });
  }
  for (const p of T("financeiro.pendencias_vale")) {
    if (await banco.obter("socios_vales", p.chave)) { sS.iguais.push(`vale de sócio de ${p.data} (já está na nuvem)`); continue; }
    sS.criar.push(`vale de sócio de ${p.data} (${p.operadora})`);
    ops.push({ etapa: 3, fn: async (ctx) => {
      await banco.gravar("socios_vales", p.chave, { data: p.data, socio_id: socId(ctx, p.socio_id), valor: p.valor, documento: p.documento || "", operadora: p.operadora || "",
        cliente_nome: p.cliente_nome || "", relatorio: p.relatorio || "", criado_em: p.criado_em || agora(), hora: p.hora || "", a_conferir: p.a_conferir || "", migrado: `pendencias_vale:${p.chave}` });
      ctx.n("socios_vales");
    } });
  }
  const jaD = await migrados("socios_descartes");
  for (const x of T("financeiro.extrato_descartes")) {
    const k = `extrato_descartes:${x.id}`;
    if (jaD.has(k)) continue;
    const trava = await banco.obter("socios_vinculos", x.extrato_chave);
    if (trava && trava.ativo && !bool(x.excluido)) { sS.iguais.push(`descarte do extrato nº ${x.id} (esse lançamento já está resolvido na nuvem)`); continue; }
    sS.criar.push(`descarte do extrato: ${x.extrato_desc}`);
    ops.push({ etapa: 3, fn: async (ctx) => {
      const n = await proximoNumero("socios_descartes"), t = agora();
      await banco.gravar("socios_descartes", String(n), { extrato_chave: x.extrato_chave, extrato_desc: x.extrato_desc, justificativa: x.justificativa, registrado_por: x.registrado_por || "",
        criado_em: x.criado_em || t, atualizado_em: t, excluido: bool(x.excluido), migrado: k });
      if (!bool(x.excluido)) await banco.gravar("socios_vinculos", x.extrato_chave, { ativo: true, tipo: "descarte", ref_id: n, teve_mov: false, em: t });
      ctx.n("socios_descartes");
    } });
  }

  // ---------- caixa: relatórios (o .xlsx é lido de novo aqui) e fechamentos
  const sC = sec("Fechamento de Caixa (relatórios, fechamentos, códigos do Siscomsoft)");
  const relPorId = new Map(T("caixa.relatorios").map((r) => [r.id, r]));
  const versoesNuvem = new Map((await banco.listar("caixa_versoes")).map((v) => [v._id, v]));
  const datasVazias = new Set();
  const versoesAntigas = [...T("caixa.relatorio_versoes")].sort((a, b) => (a.data < b.data ? -1 : a.data > b.data ? 1 : a.versao - b.versao));
  const relsEmOrdem = [...new Set(versoesAntigas.map((v) => v.relatorio_id)), ...T("caixa.relatorios").map((r) => r.id)].filter((v, i, a) => a.indexOf(v) === i);
  for (const rid of relsEmOrdem) {
    const r = relPorId.get(rid);
    if (!r) continue;
    const h16 = String(r.hash).slice(0, 16), existe = await banco.obter("caixa_relatorios", h16);
    const datas = String(r.datas || "").split(",").filter(Boolean);
    for (const d of datas) if (!versoesNuvem.has(d)) datasVazias.add(d);
    if (existe && datas.every((d) => versoesNuvem.has(d) && versoesNuvem.get(d).versoes.some((x) => x.hash === h16))) { sC.iguais.push(`relatório ${r.nome} (${datas.join(", ")}) já está na nuvem`); continue; }
    const arq = (doc.arquivos || {})[`relatorios/${r.arquivo}`];
    if (!arq) { sC.avisos.push(`O arquivo do relatório ${r.nome} (${datas.join(", ")}) não veio no .json: envie esse relatório em Caixas do dia antes, senão os fechamentos dele não abrem.`); continue; }
    sC.criar.push(`relatório ${r.nome} — vendas de ${datas.join(", ")}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const cxd = await import("./caixa/dados.js");
      await cxd.carregarConfig();
      const lido = await cxd.lerArquivo(b64Arquivo(arq, r.nome, "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet"));
      if (lido.hash !== h16) ctx.aviso(`Relatório ${r.nome}: o arquivo não bate com o guardado no portal antigo (marca ${lido.hash} ≠ ${h16}).`);
      for (const m of await cxd.guardarRelatorio(lido, async (d) => datasVazias.has(d))) if (m.tipo !== "ok") ctx.aviso(m.texto);
      if (bool(r.teste)) await banco.atualizar("caixa_relatorios", lido.hash, { teste: true });
      ctx.n("caixa_relatorios");
    } });
  }
  const jaFc = await migrados("caixa_fechamentos");
  const por = (tab, campo = "fechamento_id") => { const m = new Map(); for (const x of T(tab)) { if (!m.has(x[campo])) m.set(x[campo], []); m.get(x[campo]).push(x); } return m; };
  const comps = por("caixa.comprovantes"), decs = por("caixa.decisoes"), evs = por("caixa.eventos"), sangs = por("caixa.fechamento_sangrias"), dins = por("caixa.fechamento_dinheiro");
  for (const f of T("caixa.fechamentos")) {
    const k = `fechamentos:${f.id}`;
    if (jaFc.has(k)) { sC.iguais.push(`fechamento nº ${f.id} (já trazido: nº ${jaFc.get(k)} na nuvem)`); continue; }
    const r = relPorId.get(f.relatorio_id);
    if (!r) { sC.avisos.push(`Fechamento nº ${f.id} não vem: o relatório dele não está no .json.`); continue; }
    const nc = (comps.get(f.id) || []).length;
    sC.criar.push(`fechamento nº ${f.id} · ${f.data} · ${f.operadora}${f.quem_operou ? ` (${f.quem_operou})` : ""} · ${f.status === "Fechado" ? "FECHADO" : "ABERTO"} · ${nc} comprovante(s)${bool(f.excluido) ? " · excluído" : ""}${bool(f.teste) ? " · TESTE" : ""}`);
    ops.push({ etapa: 2, fn: async (ctx) => {
      const id = await proximoNumero("caixa_fechamento"), t = agora();
      const cs = [...(comps.get(f.id) || [])].sort((a, b) => a.ordem - b.ordem || a.id - b.id);
      const din = (dins.get(f.id) || [])[0];
      const eventos = [...(evs.get(f.id) || [])].sort((a, b) => a.id - b.id).map((e) => ({ em: e.em, tipo: e.tipo, texto: e.texto || "" }));
      eventos.push({ em: t, tipo: "migrado", texto: `trazido do portal antigo (lá era o nº ${f.id}) por ${porQuem()}` });
      await banco.gravar("caixa_fechamentos", String(id), { id, data: f.data, operadora: f.operadora, conferente: f.conferente || "", hash: String(r.hash).slice(0, 16), status: f.status,
        observacao: f.observacao || "", criado_em: f.criado_em || t, atualizado_em: t, processado_em: f.processado_em || null, fechado_em: f.fechado_em || null, resultado: f.resultado || null,
        quem_operou: f.quem_operou || "", funcionario_id: funcId(ctx, f.funcionario_id), nf_ini: f.nf_ini ?? null, nf_fim: f.nf_fim ?? null, hora_ini: f.hora_ini || "", hora_fim: f.hora_fim || "",
        teste: bool(f.teste), excluido: bool(f.excluido), excluido_em: f.excluido_em || null, excluido_por: f.excluido_por || null, motivo_exclusao: f.motivo_exclusao || null,
        rever: bool(f.rever), rever_motivo: f.rever_motivo || null,
        comprovantes: cs.map((c, i) => ({ id: i + 1, ordem: c.ordem, carteira: c.carteira, valor: c.valor, criado_em: c.criado_em || t, origem: c.origem || "" })), prox_comp: cs.length + 1,
        decisoes: (decs.get(f.id) || []).map((d) => ({ chave: d.chave, decisao: d.decisao, em: d.em })), sangrias_marcadas: (sangs.get(f.id) || []).map((s) => s.chave),
        dinheiro: din ? { modo: din.modo, cedulas: json(din.cedulas, {}), contado: din.contado ?? null, suprimento: din.suprimento ?? null, atualizado_em: din.atualizado_em || t } : null,
        criado_por: sessao.usuario ? sessao.usuario.uid : "", eventos, migrado: k });
      ctx.fechamentos.push({ id, antigo: f.id, fechado: f.status === "Fechado" && !bool(f.excluido), resultado: f.resultado, fechado_em: f.fechado_em || "" });
      ctx.n("caixa_fechamentos");
    } });
  }
  const codsNuvem = ((await banco.obter("caixa_config", "codigos")) || {}).mapa || {};
  const novosCods = T("caixa.codigos_siscomsoft").filter((c) => !(String(c.codigo) in codsNuvem));
  for (const c of T("caixa.codigos_siscomsoft")) if (String(c.codigo) in codsNuvem) sC.iguais.push(`código ${c.codigo} do Siscomsoft (já na nuvem)`);
  if (novosCods.length) {
    sC.criar.push(`${novosCods.length} código(s) do Siscomsoft: ${novosCods.map((c) => `${c.codigo} → ${c.usuario}`).join(", ")}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const atual = ((await banco.obter("caixa_config", "codigos")) || {}).mapa || {};
      for (const c of novosCods) if (!(String(c.codigo) in atual)) atual[String(c.codigo)] = c.usuario;
      await banco.gravar("caixa_config", "codigos", { mapa: atual, atualizado_em: agora() });
      ctx.n("caixa_codigos", novosCods.length);
    } });
  }

  // ---------- ocorrências, escala, vales de funcionário
  const sO = sec("Ocorrências, escala e vales de funcionário");
  const { mesesDoIntervalo } = await import("../rh/regras.js");
  const jaO = await migrados("ocorrencias");
  for (const o of T("pessoal.ocorrencias")) {
    const k = `ocorrencias:${o.id}`;
    if (jaO.has(k)) { sO.iguais.push(`ocorrência nº ${o.id} (já trazida)`); continue; }
    sO.criar.push(`ocorrência ${String(o.tipo).replaceAll("_", " ")} de ${o.inicio}${bool(o.excluido) ? " (excluída)" : ""}`);
    ops.push({ etapa: 2, fn: async (ctx) => {
      const fid = funcId(ctx, o.funcionario_id);
      if (!fid) { ctx.aviso(`Ocorrência nº ${o.id} não trazida: funcionário não encontrado.`); return; }
      let anexo = null, anexoNome = null;
      const arq = o.anexo && (doc.arquivos || {})[`anexos/${o.anexo}`];
      if (arq) {
        const fd = await import("./funcionarios/dados.js");
        const [aid, nm, erro] = await fd.salvarAnexo(b64Arquivo(arq, o.anexo_nome || o.anexo, tipoDe(o.anexo)), 50);
        if (erro) ctx.aviso(`Anexo da ocorrência nº ${o.id}: ${erro}`); else { anexo = aid; anexoNome = o.anexo_nome || nm; }
      } else if (o.anexo) ctx.aviso(`Ocorrência nº ${o.id}: o arquivo do anexo não veio no .json.`);
      const id = await proximoNumero("ocorrencias"), t = agora();
      await banco.gravar("ocorrencias", String(id), { funcionario_id: fid, tipo: o.tipo, inicio: o.inicio, fim: o.fim, minutos: o.minutos ?? null, motivo: o.motivo || "", anexo, anexo_nome: anexoNome,
        meses: mesesDoIntervalo(o.inicio, o.fim), registrado_por: o.registrado_por || "", registrado_por_nome: "", criado_em: o.criado_em || t, atualizado_em: t,
        excluido: bool(o.excluido), teste: bool(o.teste), migrado: k });
      ctx.n("ocorrencias");
    } });
  }
  const escPorMes = new Map();
  for (const e of T("pessoal.escala")) { const m = String(e.data).slice(0, 7); if (!escPorMes.has(m)) escPorMes.set(m, []); escPorMes.get(m).push(e); }
  for (const [mes, lista] of escPorMes) {
    const celN = (((await banco.obter("escala", mes)) || {}).celulas) || {};
    const novos = lista.filter((e) => { const m = mapaF.get(e.funcionario_id); return typeof m !== "number" || !(`${m}_${String(e.data).slice(8, 10)}` in celN); }).length;
    if (!novos) { sO.iguais.push(`escala de ${mes.slice(5)}/${mes.slice(0, 4)} (já na nuvem)`); continue; }
    sO.criar.push(`escala de ${mes.slice(5)}/${mes.slice(0, 4)}: ${novos} turno(s) (só onde a nuvem ainda está vazia)`);
    ops.push({ etapa: 2, fn: async (ctx) => {
      const atual = (await banco.obter("escala", mes)) || { celulas: {} }, cel = { ...(atual.celulas || {}) };
      let n = 0;
      for (const e of lista) {
        const fid = funcId(ctx, e.funcionario_id);
        const ch = `${fid}_${String(e.data).slice(8, 10)}`;
        if (fid && !(ch in cel)) { cel[ch] = e.turno; n++; }
      }
      if (n) await banco.gravar("escala", mes, { ...atual, celulas: cel, atualizado_em: agora(), atualizado_por: porQuem() });
      ctx.n("escala (turnos)", n);
    } });
  }
  const ordemN = ((await banco.obter("escala_config", "ordem")) || {}).ids || [];
  if (T("pessoal.escala_ordem").some((x) => { const m = mapaF.get(x.funcionario_id); return typeof m !== "number" || !ordemN.includes(m); })) {
    sO.criar.push("ordem das colunas da escala");
    ops.push({ etapa: 2, fn: async (ctx) => {
      const atual = ((await banco.obter("escala_config", "ordem")) || {}).ids || [];
      const novos = [...T("pessoal.escala_ordem")].sort((a, b) => a.posicao - b.posicao).map((x) => funcId(ctx, x.funcionario_id)).filter((x) => x && !atual.includes(x));
      if (novos.length) await banco.gravar("escala_config", "ordem", { ids: [...atual, ...novos], atualizado_em: agora() });
    } });
  }
  for (const x of T("pessoal.escala_teste")) {
    if (((await banco.obter("escala_config", `teste_${x.mes}`)) || {}).teste) continue;
    sO.criar.push(`escala de ${x.mes} marcada como TESTE`);
    ops.push({ etapa: 2, fn: async () => { await banco.gravar("escala_config", `teste_${x.mes}`, { teste: true, em: x.marcado_em || agora(), por: x.marcado_por || porQuem() }); } });
  }
  for (const v of T("pessoal.vales_vinculos")) {
    if (await banco.obter("vales_vinculos", String(v.codigo_cliente))) { sO.iguais.push(`vínculo do vale ${v.nome_cliente} (já na nuvem)`); continue; }
    sO.criar.push(`vínculo do vale: ${v.nome_cliente}`);
    ops.push({ etapa: 2, fn: async (ctx) => {
      const fid = funcId(ctx, v.funcionario_id);
      if (!fid) return;
      await banco.gravar("vales_vinculos", String(v.codigo_cliente), { nome_cliente: v.nome_cliente, funcionario_id: fid, atualizado_em: v.atualizado_em || agora(), migrado: `vales_vinculos:${v.codigo_cliente}` });
      ctx.n("vales_vinculos");
    } });
  }

  // ---------- folha: empresas (completa o que falta)
  const sE = sec("Empresas pagadoras (Folha)");
  const empsNuvem = await banco.listar("folha_empresas");
  for (const e of T("folha.empresas")) {
    const achou = empsNuvem.find((x) => nome(x.nome) === nome(e.nome));
    const campos = ["razao_social", "cnpj", "cidade"];
    if (achou) {
      const falta = campos.filter((c) => e[c] && !achou[c]);
      if (!falta.length) { sE.iguais.push(`${e.nome} (já na nuvem)`); continue; }
      sE.criar.push(`${e.nome}: completar ${falta.join(", ")}`);
      ops.push({ etapa: 1, fn: async (ctx) => { await banco.atualizar("folha_empresas", achou._id, { ...Object.fromEntries(falta.map((c) => [c, e[c]])), atualizado_em: agora() }); ctx.n("folha_empresas"); } });
    } else {
      sE.criar.push(`empresa ${e.nome}`);
      ops.push({ etapa: 1, fn: async (ctx) => {
        const t = agora();
        await banco.gravar("folha_empresas", `e${Date.now().toString(36)}${e.id}`, { nome: e.nome, razao_social: e.razao_social || "", cnpj: e.cnpj || "", cidade: e.cidade || "", criado_em: e.criado_em || t, atualizado_em: t, migrado: `empresas:${e.id}` });
        ctx.n("folha_empresas");
      } });
    }
  }
  if (T("folha.lancamentos").length) manuais.push(`${T("folha.lancamentos").length} lançamento(s) da Gestão de Folha: os recibos têm número e empresa — lance de novo pela tela da Folha (o portal antigo continua com o histórico).`);

  // ---------- encartes
  const sN = sec("Encartes rápidos (listas e histórico “usar de novo”)");
  const jaL = await migrados("encartes_listas");
  for (const l of T("encartes.listas")) {
    const k = `listas:${l.id}`;
    if (jaL.has(k)) { sN.iguais.push(`lista “${l.nome}” (já trazida)`); continue; }
    const itens = json(l.itens, []);
    sN.criar.push(`lista “${l.nome}” (${itens.length} produto(s))${bool(l.excluido) ? " (excluída)" : ""}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const n = await proximoNumero("encartes_listas"), t = agora();
      await banco.gravar("encartes_listas", String(n), { nome: l.nome, itens, criado_por: l.criado_por || "", criado_em: l.criado_em || t, atualizado_por: l.atualizado_por || "", atualizado_em: l.atualizado_em || t,
        excluido: bool(l.excluido), migrado: k });
      ctx.n("encartes_listas");
    } });
  }
  const { sha1 } = await import("../sha1.js");
  const { CAMPOS, chave } = await import("../encartes/texto.js");
  let nUs = 0;
  for (const u of T("encartes.usados")) {
    const dados = json(u.dados, null);
    if (!dados) continue;
    const d = Object.fromEntries(CAMPOS.map((c) => [c, dados[c] ?? null])), kk = chave(d), id = sha1(kk).slice(0, 24);
    if (await banco.obter("encartes_usados", id)) continue;
    nUs++;
    ops.push({ etapa: 1, fn: async (ctx) => {
      await banco.gravar("encartes_usados", id, { chave: kk, dados: d, vezes: u.vezes || 1, ultimo_uso: u.ultimo_uso || agora(), ultimo_por: u.ultimo_por || "", excluido: false, migrado: `usados:${u.id}` });
      ctx.n("encartes_usados");
    } });
  }
  if (nUs) sN.criar.push(`${nUs} encarte(s) no histórico “usar de novo”`);
  if (T("encartes.usados").length > nUs) sN.iguais.push(`${T("encartes.usados").length - nUs} encarte(s) do histórico já estão na nuvem`);

  // ---------- Fechamento do mês e Painel gerencial
  const sM = sec("Fechamento do mês e Painel gerencial");
  const corrNuvem = ((await banco.obter("fech_config", "correcoes")) || { mapa: {} }).mapa;
  const corrNovas = T("fechamento.correcoes").filter((c) => !(String(c.codigo) in corrNuvem));
  if (corrNovas.length) {
    sM.criar.push(`${corrNovas.length} correção(ões) de seção de produto`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const d = (await banco.obter("fech_config", "correcoes")) || { mapa: {} };
      for (const c of corrNovas) if (!(String(c.codigo) in d.mapa)) d.mapa[String(c.codigo)] = { secao: c.secao, descricao: c.descricao || "", por: c.por || "", em: c.em || agora() };
      await banco.gravar("fech_config", "correcoes", d);
      ctx.n("correcoes", corrNovas.length);
    } });
  }
  const { REGRAS_PADRAO, SECOES_PADRAO } = await import("../fechamento/regras_padrao.js").catch(() => ({}));
  const assinaturaR = (l) => l.filter((x) => !bool(x.excluido)).map((x) => `${x.secao}|${x.termos}|${bool(x.padrao) ? 1 : 0}`).sort().join("\n");
  const regrasNuvem = ((await banco.obter("fech_config", "regras")) || {}).lista;
  const baseR = regrasNuvem || (REGRAS_PADRAO || []).map(([secao, termos]) => ({ secao, termos, padrao: true }));
  if (T("fechamento.regras").length && baseR.length && assinaturaR(T("fechamento.regras")) !== assinaturaR(baseR))
    manuais.push("As palavras-chave das seções (Fechamento do mês › Seções e palavras-chave) estão diferentes no portal antigo: confira e ajuste na nuvem.");
  const secNuvem = (((await banco.obter("fech_config", "secoes")) || {}).lista || (SECOES_PADRAO || []).map((n) => ({ nome: n, fora_margem: n === "USO E CONSUMO" }))).map((s) => `${s.nome}|${bool(s.fora_margem) ? 1 : 0}`).sort().join(",");
  if (T("fechamento.secoes").length && secNuvem && T("fechamento.secoes").map((s) => `${s.nome}|${bool(s.fora_margem) ? 1 : 0}`).sort().join(",") !== secNuvem)
    manuais.push("As seções do Fechamento do mês estão diferentes no portal antigo: confira em Fechamento do mês › Seções.");
  for (const [tab, txt] of [["fechamento.importacoes", "relatório(s) importado(s) no Fechamento do mês: importe de novo as planilhas de cada mês (entradas e saídas)"],
    ["fechamento.inventarios", "inventário(s): importe de novo em Fechamento do mês › Inventário"],
    ["fechamento.classificacao_inicial", "produto(s) na classificação inicial: importe de novo a planilha de classificação"]]) if (T(tab).length) manuais.push(`${T(tab).length} ${txt}.`);
  const lancPorMes = new Map();
  for (const x of T("fechamento.lancado")) { if (!lancPorMes.has(x.mes)) lancPorMes.set(x.mes, {}); lancPorMes.get(x.mes)[x.secao] = { valor: x.valor, por: x.por || "", em: x.em || "" }; }
  for (const [mes, valores] of lancPorMes) {
    const vN = (((await banco.obter("fech_lancado", mes)) || {}).valores) || {};
    if (Object.keys(valores).every((s) => s in vN)) continue;
    sM.criar.push(`valores lançados à mão de ${mes} (${Object.keys(valores).length} seção(ões); só as que a nuvem não tem)`);
    ops.push({ etapa: 1, fn: async () => { const a = (await banco.obter("fech_lancado", mes)) || { valores: {} }; await banco.gravar("fech_lancado", mes, { ...a, valores: { ...valores, ...(a.valores || {}) } }); } });
  }
  const jaP = await migrados("ger_perdas"), jaDe = await migrados("ger_despesas");
  for (const p of T("gerencial.perdas")) {
    const k = `perdas:${p.id}`;
    if (jaP.has(k)) continue;
    sM.criar.push(`perda de ${p.data}: ${p.descricao}${bool(p.excluido) ? " (excluída)" : ""}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const id = await proximoNumero("ger_perdas"), t = agora();
      if (p.foto) ctx.aviso(`Perda de ${p.data} (${p.descricao}): a foto não vem — está no portal antigo.`);
      await banco.gravar("ger_perdas", String(id), { id, data: p.data, codigo: p.codigo || "", descricao: p.descricao || "", secao: p.secao || "", qtd: String(p.qtd ?? ""), custo_unit: p.custo_unit ?? null,
        valor: p.valor, motivo: p.motivo || "", responsavel: p.responsavel || "", observacao: p.observacao || "", foto: null, origem: p.origem || "manual", criado_por: p.criado_por || "",
        criado_em: p.criado_em || t, atualizado_em: t, excluido: bool(p.excluido), migrado: k });
      ctx.n("ger_perdas");
    } });
  }
  for (const x of T("gerencial.despesas")) {
    const k = `despesas:${x.id}`;
    if (jaDe.has(k)) continue;
    sM.criar.push(`despesa ${x.competencia}: ${x.descricao}${bool(x.excluido) ? " (excluída)" : ""}`);
    ops.push({ etapa: 1, fn: async (ctx) => {
      const id = await proximoNumero("ger_despesas"), t = agora();
      await banco.gravar("ger_despesas", String(id), { id, competencia: x.competencia, data: x.data || null, descricao: x.descricao, categoria: x.categoria || "", empresa: x.empresa || "", valor: x.valor,
        tipo: x.tipo, rateio: x.rateio, pcts: json(x.pcts, {}), criado_por: x.criado_por || "", criado_em: x.criado_em || t, atualizado_em: t, excluido: bool(x.excluido), migrado: k });
      ctx.n("ger_despesas");
    } });
  }
  for (const [tab, doc2, chaveDe, rot] of [["gerencial.metas", "metas", (x) => `${x.chave}|${x.secao}`, "meta(s)"], ["gerencial.setor_secao", "setor_secao", (x) => x.setor, "setor(es) → seção"]]) {
    const mapaN = (((await banco.obter("ger_config", doc2)) || {}).mapa) || {};
    const lista = T(tab).filter((x) => !(chaveDe(x) in mapaN));
    if (!lista.length) continue;
    sM.criar.push(`${lista.length} ${rot} do painel (só as que a nuvem não tem)`);
    ops.push({ etapa: 1, fn: async () => {
      const d = (await banco.obter("ger_config", doc2)) || { mapa: {} };
      for (const x of lista) { const kk = chaveDe(x); if (!(kk in d.mapa)) d.mapa[kk] = doc2 === "metas" ? x.valor : x.secao; }
      await banco.gravar("ger_config", doc2, d);
    } });
  }

  // ---------- usuários: só a lista, para criar de novo
  const mods = new Map();
  for (const m of T("pessoal.usuario_modulos")) { if (!mods.has(m.usuario_id)) mods.set(m.usuario_id, []); mods.get(m.usuario_id).push(m.modulo); }
  const usuarios = T("pessoal.usuarios").map((u) => ({ login: u.login, nome: u.nome, perfil: u.perfil, ativo: bool(u.ativo), modulos: [...(mods.get(u.id) || []), ...(bool(u.supervisor_caixa) ? ["supervisor_caixa"] : []), ...(bool(u.folha) ? ["folha"] : [])] }));

  return { gerado_em: doc.gerado_em, _codigos: T("caixa.codigos_siscomsoft"), secoes: secoes.filter((s) => s.criar.length || s.iguais.length || s.avisos.length), manuais, usuarios, _ops: ops };
}

/** Grava o plano (etapas em ordem). → relatório {contagem, avisos, conferencia:[{id, antigo, ok, diferencas}]}. */
export async function executar(plano) {
  const contagem = {}, avisos = [];
  const ctx = { func: new Map(), soc: new Map(), socioDoFunc: new Map(), fechamentos: [], n: (k, q = 1) => { contagem[k] = (contagem[k] || 0) + q; }, aviso: (t) => avisos.push(t) };
  for (const etapa of [1, 2, 3]) for (const op of plano._ops.filter((o) => o.etapa === etapa)) {
    try { await op.fn(ctx); } catch (e) { console.error(e); avisos.push(`Erro: ${e.message || e}`); }
  }
  // conferência: o resultado congelado do portal antigo × a conta da nuvem com os mesmos comprovantes
  const conferencia = [];
  if (ctx.fechamentos.some((f) => f.fechado)) {
    const cxd = await import("./caixa/dados.js");
    await cxd.carregarConfig();
    const codsHoje = await cxd.codigos();
    for (const f of ctx.fechamentos.filter((x) => x.fechado)) {
      try {
        // os códigos do Siscomsoft como estavam quando o caixa foi FECHADO (um código ligado depois muda de quem é a sangria)
        const cods = { ...codsHoje };
        for (const c of plano._codigos || []) if (c.atualizado_em && f.fechado_em && c.atualizado_em > f.fechado_em) delete cods[String(c.codigo)];
        const r = await cxd.calcular(await cxd.fechamento(f.id), { codigos: cods }), velho = json(f.resultado, {});
        const campos = ["total_sistema", "total_comprovantes", "total_diferenca", "n_ok", "n_erros", "n_sugestoes"];
        const dif = campos.filter((c) => String(r[c]) !== String(velho[c])).map((c) => `${c}: antigo ${velho[c]} × nuvem ${r[c]}`);
        conferencia.push({ id: f.id, antigo: f.antigo, ok: !dif.length, diferencas: dif });
      } catch (e) { conferencia.push({ id: f.id, antigo: f.antigo, ok: false, diferencas: [e.message || String(e)] }); }
    }
  }
  for (const [cam, fn] of [["./funcionarios/dados.js", "limparCache"], ["./socios/dados.js", "esquecerCache"], ["./encartes/dados.js", "esquecerCache"], ["./gerencial/dados.js", "esquecer"], ["./fechamento/dados.js", "esquecer"]]) {
    try { const m = await import(cam); if (typeof m[fn] === "function") m[fn](); } catch { /* módulo sem permissão: nada em memória */ }
  }
  await sessao.auditar("migracao", plano.gerado_em || agora(), "trazer", { contagem, avisos: avisos.slice(0, 50), conferencia: conferencia.map((c) => ({ nuvem: c.id, antigo: c.antigo, ok: c.ok })) });
  return { contagem, avisos, conferencia };
}

let planoAtual = null;
rota("admin/migracao", "Trazer dados do portal antigo", "admin", async (tela) => {
  planoAtual = null;
  tela.innerHTML = html`${submenuAdmin("migracao")}<h1>⇪ Trazer dados do portal antigo</h1>
    <div class="cartao" style="max-width:880px;text-align:left">
      <p><b>1.</b> No computador do portal antigo, dê dois cliques em <code>ferramentas\\exportar_portal_antigo.py</code> (ou rode
        <code>py -3 exportar_portal_antigo.py</code>). Ele só LÊ os dados e gera o arquivo <code>portal_antigo_para_nuvem_AAAA-MM-DD.json</code> na pasta Downloads.</p>
      <p><b>2.</b> Abra esse arquivo aqui. Primeiro aparece a <b>prévia</b>; nada é gravado sem você confirmar.</p>
      <p class="nota" style="text-align:left">Pode trazer mais de uma vez: o que já foi trazido não duplica, e nada que já está na nuvem é apagado ou trocado.
        O arquivo tem dados reais — depois de trazer, apague-o (nunca coloque no GitHub).</p>
      <label>Arquivo .json <input type="file" id="arq-migracao" accept=".json,application/json"></label></div>
    <div id="previa-migracao"></div>`;
  $("#arq-migracao", tela).onchange = (ev) => acao(null, async () => {
    const f = ev.currentTarget.files[0];
    if (!f) return;
    const caixa = $("#previa-migracao", tela);
    caixa.innerHTML = '<p class="nota">Lendo o arquivo e conferindo o que já está na nuvem…</p>';
    try {
      planoAtual = await planejar(lerExportacao(await f.text()));
    } catch (e) { caixa.innerHTML = ""; throw e; }
    desenharPrevia(caixa, planoAtual);
  });
});

function desenharPrevia(caixa, p) {
  const total = p.secoes.reduce((s, x) => s + x.criar.length, 0);
  caixa.innerHTML = html`<h2>Prévia — arquivo gerado em ${String(p.gerado_em || "").replace("T", " ")}</h2>
    ${p.secoes.map((s) => cru(html`<div class="cartao" style="max-width:880px;text-align:left"><h3>${s.nome}</h3>
      ${s.criar.length ? cru(html`<p><b>Vai entrar (${s.criar.length}):</b></p><ul>${s.criar.map((x) => cru(html`<li>${x}</li>`))}</ul>`) : cru('<p class="nota" style="text-align:left">Nada novo.</p>')}
      ${s.iguais.length ? cru(html`<details><summary>Já está na nuvem — fica como está (${s.iguais.length})</summary><ul>${s.iguais.map((x) => cru(html`<li>${x}</li>`))}</ul></details>`) : ""}
      ${s.avisos.map((a) => cru(html`<div class="flash flash-aviso">${a}</div>`))}</div>`))}
    ${p.manuais.length ? cru(html`<div class="cartao" style="max-width:880px;text-align:left"><h3>Precisa fazer à mão</h3><ul>${p.manuais.map((x) => cru(html`<li>${x}</li>`))}</ul></div>`) : ""}
    ${p.usuarios.length ? cru(html`<div class="cartao" style="max-width:880px;text-align:left"><h3>Usuários (crie de novo em Administração › Usuários, com o e-mail de cada um)</h3>
      <table class="tabela"><thead><tr><th>Login antigo</th><th>Nome</th><th>Perfil</th><th>Módulos</th><th>Situação</th></tr></thead><tbody>
      ${p.usuarios.map((u) => cru(html`<tr><td>${u.login}</td><td>${u.nome}</td><td>${u.perfil}</td><td><small>${u.perfil === "ADMIN" ? "todos" : u.modulos.join(", ")}</small></td><td>${u.ativo ? "ativo" : "inativo"}</td></tr>`))}</tbody></table></div>`) : ""}
    <p>${total ? cru(html`<button type="button" class="botao-pequeno destaque" id="gravar-migracao">Trazer ${total} item(ns) para a nuvem</button>`) : cru("<b>Nada novo para trazer.</b>")}
      <button type="button" class="botao-pequeno" id="cancelar-migracao">Cancelar</button></p>
    <div id="resultado-migracao"></div>`;
  $("#cancelar-migracao", caixa).onclick = () => { planoAtual = null; ir("admin/migracao"); };
  const bg = $("#gravar-migracao", caixa);
  if (bg) bg.onclick = () => acao(bg, async () => {
    if (!(await confirmar(`Trazer ${total} item(ns) do portal antigo para a nuvem? (nada da nuvem é apagado)`, "Trazer"))) return;
    bg.textContent = "Gravando… não feche a página";
    const r = await executar(p);
    planoAtual = null;
    bg.remove();
    $("#resultado-migracao", caixa).innerHTML = html`<div class="cartao" style="max-width:880px;text-align:left"><h2>✓ Pronto</h2>
      <ul>${Object.entries(r.contagem).map(([k, v]) => cru(html`<li>${k}: ${v}</li>`))}</ul>
      ${r.conferencia.length ? cru(html`<h3>Conferência dos caixas FECHADOS (resultado do portal antigo × conta da nuvem)</h3><ul>
        ${r.conferencia.map((c) => cru(html`<li>${c.ok ? "✓" : "⚠"} nº ${c.antigo} (agora nº ${c.id}) ${c.ok ? "— igual" : `— diferente: ${c.diferencas.join("; ")} (fica valendo o resultado guardado no portal antigo)`}</li>`))}</ul>`) : ""}
      ${r.avisos.map((a) => cru(html`<div class="flash flash-aviso">${a}</div>`))}</div>`;
    avisar("Dados do portal antigo trazidos para a nuvem.", "ok");
  });
}

// Gestão de Funcionários na nuvem — porta de web/rh_db.py + partes de web/funcionarios.py e web/vales.py.
// Coleções:
//   funcionarios/{id}          cadastro (sem dados pessoais) — id = número sequencial (contadores/funcionarios)
//   funcionarios_pessoal/{id}  CPF, celular, endereço (LGPD: só ADMIN e quem tem Funcionários ou Folha — regras do Firestore)
//   ocorrencias/{id}           ocorrência; campo meses[] (AAAA-MM) para buscar por mês sem ler tudo
//   anexos/{id}                foto/PDF da ocorrência, em partes (o plano grátis não tem Cloud Storage)
//   vales_vinculos/{codigo}    cliente do Siscomsoft (vale funcionário) → funcionário
import { banco, proximoNumero, agora } from "../../banco.js";
import * as sessao from "../../sessao.js";
import { montarConfig, eUsuarioCompartilhado } from "../../config.js";
import { normaliza, dataBr, hojeIso, fmtData } from "../../util.js";
import * as rg from "../../rh/regras.js";
import { valesDoDia } from "../../caixa/motor.js";
import { chaveVale, linhas as linhasPy } from "../../socios/regras.js";

export const CAMPOS_FUNCIONARIO = ["nome", "apelido", "funcao", "setor", "empresa", "turno", "admissao", "desligamento",
  "usuario_siscomsoft", "experiencia_ate", "usuario_compartilhado", "encostado_desde"];
export const CAMPOS_IMPORTACAO = ["nome", "apelido", "empresa", "admissao", "admissao_a_confirmar", "cpf", "codigo_siscomsoft",
  "celular", "endereco", "bairro", "cidade", "uf", "cep", "limite_vale", "socio_id", "usuario_sugerido"];
export const CAMPOS_PESSOAIS = ["cpf", "celular", "endereco", "bairro", "cidade", "uf", "cep"];
export const CAMPOS_OCORRENCIA = ["funcionario_id", "tipo", "inicio", "fim", "minutos", "motivo", "anexo", "anexo_nome"];
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");

// ------------------------------------------------------------- configuração

let cfgCache = null;
export async function cfgRH() {
  if (!cfgCache) {
    let salva = {};
    try { salva = (await banco.obter("config", "geral")) || {}; } catch { /* sem permissão: padrão */ }
    const c = montarConfig(salva);
    const { tipos, erros } = montarTipos(c);
    const feriados = {};
    for (const [br, nome] of Object.entries(c.feriados)) { const iso = dataBr(br); if (iso) feriados[iso] = nome; }
    cfgCache = { ...c, tipos, erros, feriadosNome: feriados, empresas: c.funcionarios.empresas, setores: c.funcionarios.setores,
      anexo_max_mb: c.funcionarios.anexo_max_mb, tipo: (k) => rg.tipoDe(tipos, k) };
    setTimeout(() => { cfgCache = null; }, 60_000);
  }
  return cfgCache;
}
const montarTipos = (c) => rg.montarTipos(c.tipos_ocorrencia);

// ------------------------------------------------------------- funcionários

let cacheFuncs = null;
export const limparCache = () => { cacheFuncs = null; };
/** Todos os cadastros não excluídos (lista pequena: fica guardada por 30 s para não gastar leituras). */
export async function todos() {
  if (!cacheFuncs) {
    cacheFuncs = (await banco.listar("funcionarios", [["excluido", "==", false]])).map((f) => ({ ...f, id: Number(f._id) }));
    setTimeout(limparCache, 30_000);
  }
  return cacheFuncs.map((f) => ({ ...f }));
}
export async function funcionarios(opts = {}) {
  return rg.filtrarFuncionarios(await todos(), { hoje: hojeIso(), ...opts });
}
export async function funcionario(id, incluirExcluido = false) {
  const f = await banco.obter("funcionarios", String(id));
  if (!f || (f.excluido && !incluirExcluido)) return null;
  return { ...f, id: Number(id) };
}
export async function dadosPessoais(id) {
  if (!sessao.veDadosPessoais()) return {};
  try { return (await banco.obter("funcionarios_pessoal", String(id))) || {}; } catch { return {}; }
}
const vazioFunc = () => ({ apelido: "", funcao: "", setor: "", empresa: "", turno: "", admissao: null, desligamento: null,
  usuario_siscomsoft: "", experiencia_ate: null, usuario_compartilhado: "", encostado_desde: null, codigo_siscomsoft: "",
  limite_vale: null, admissao_a_confirmar: false, socio_id: null, usuario_sugerido: "" });

export async function criarFuncionario(dados, acao = "criar") {
  const id = await proximoNumero("funcionarios");
  const d = Object.fromEntries(CAMPOS_FUNCIONARIO.map((k) => [k, dados[k] ?? null]));
  for (const k of ["apelido", "funcao", "setor", "empresa", "turno", "usuario_siscomsoft", "usuario_compartilhado"]) d[k] = d[k] || "";
  const extra = {};
  for (const k of CAMPOS_IMPORTACAO) if (k in dados && !CAMPOS_PESSOAIS.includes(k)) extra[k] = dados[k];
  const t = agora();
  await banco.gravar("funcionarios", String(id), { ...vazioFunc(), ...d, ...extra, excluido: false, criado_em: t, atualizado_em: t });
  const pessoais = Object.fromEntries(CAMPOS_PESSOAIS.filter((k) => dados[k]).map((k) => [k, dados[k]]));
  if (Object.keys(pessoais).length) await banco.gravar("funcionarios_pessoal", String(id), { ...pessoais, atualizado_em: t });
  limparCache();
  await sessao.auditar("funcionario", id, acao, { antes: null, depois: { ...d, ...ocultarPessoais(extra) } });
  return id;
}
export const ocultarPessoais = (d) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, CAMPOS_PESSOAIS.includes(k) && v ? "(dado pessoal)" : v]));

/** Grava só o que mudou. Campos pessoais vão para funcionarios_pessoal (auditoria sem o valor). */
export async function alterarFuncionario(id, dados, acao = "editar", campos = CAMPOS_FUNCIONARIO) {
  const antes = await funcionario(id);
  if (!antes) return false;
  const pess = CAMPOS_PESSOAIS.filter((k) => campos.includes(k) && k in dados);
  const antesP = pess.length ? await dadosPessoais(id) : {};
  const mudou = {}, mudouP = {};
  for (const k of campos) {
    if (!(k in dados)) continue;
    if (CAMPOS_PESSOAIS.includes(k)) { if ((antesP[k] || "") !== (dados[k] || "")) mudouP[k] = dados[k] || ""; }
    else if ((antes[k] ?? null) !== (dados[k] ?? null)) mudou[k] = dados[k] ?? null;
  }
  if (!Object.keys(mudou).length && !Object.keys(mudouP).length) return true;
  const t = agora();
  await banco.atualizar("funcionarios", String(id), { ...mudou, atualizado_em: t });
  if (Object.keys(mudouP).length) await banco.gravar("funcionarios_pessoal", String(id), { ...antesP, ...mudouP, atualizado_em: t });
  limparCache();
  await sessao.auditar("funcionario", id, acao, {
    antes: ocultarPessoais(Object.fromEntries([...Object.keys(mudou).map((k) => [k, antes[k] ?? null]), ...Object.keys(mudouP).map((k) => [k, antesP[k] || ""])])),
    depois: ocultarPessoais({ ...mudou, ...mudouP }) });
  return true;
}
export async function excluirFuncionario(id) {
  const f = await funcionario(id);
  if (!f) return false;
  await banco.atualizar("funcionarios", String(id), { excluido: true, atualizado_em: agora() });
  limparCache();
  await sessao.auditar("funcionario", id, "excluir", { antes: Object.fromEntries(CAMPOS_FUNCIONARIO.map((k) => [k, f[k] ?? null])), depois: null });
  return true;
}
export async function decidirSugestao(id, confirmar) {
  const f = await funcionario(id);
  if (!f || !f.usuario_sugerido) return false;
  const mud = { usuario_sugerido: "" };
  if (confirmar) mud.usuario_siscomsoft = f.usuario_sugerido;
  await banco.atualizar("funcionarios", String(id), { ...mud, atualizado_em: agora() });
  limparCache();
  await sessao.auditar("funcionario", id, confirmar ? "confirmar_usuario" : "descartar_usuario",
    { antes: { usuario_siscomsoft: f.usuario_siscomsoft, usuario_sugerido: f.usuario_sugerido }, depois: mud });
  return true;
}

/** Validação do formulário de cadastro (porta de _dados_funcionario). → [dados, erros] */
export function validarFuncionario(form, cfg) {
  const erros = [];
  const d = {};
  for (const k of ["nome", "apelido", "funcao", "setor", "empresa", "turno", "usuario_siscomsoft"]) d[k] = String(form[k] || "").trim();
  if (!d.nome) erros.push("Nome é obrigatório.");
  if (!cfg.empresas.includes(d.empresa)) erros.push("Escolha a empresa.");
  d.admissao = form.admissao || null;
  d.usuario_siscomsoft = d.usuario_siscomsoft.toLowerCase();
  d.experiencia_ate = form.experiencia_ate || null;
  d.usuario_compartilhado = String(form.usuario_compartilhado || "").trim().toLowerCase();
  if (d.usuario_compartilhado && !eUsuarioCompartilhado(d.usuario_compartilhado, cfg.caixa.usuarios_compartilhados)) {
    erros.push(`“${d.usuario_compartilhado}” não é um usuário compartilhado (precisa começar com “treinamento” ou estar na lista em Administração › Usuários compartilhados).`);
  }
  return [d, erros];
}
export const usuariosCompartilhados = (cfg) => [...new Set(cfg.caixa.usuarios_compartilhados.map((u) => u.toLowerCase()))].sort();

// ------------------------------------------------------------- ocorrências

const idsDe = (l) => l.map((o) => ({ ...o, id: Number(o._id) }));
/** Ocorrências (não excluídas, de funcionário não excluído) que tocam [inicio, fim]. As de TESTE ficam de fora. */
export async function ocorrencias(inicio, fim, { funcionario_id = null, tipo = "", incluirTestes = false } = {}) {
  const meses = rg.mesesDoIntervalo(inicio, fim);
  let lista = [];
  for (let i = 0; i < meses.length; i += 30) {            // array-contains-any aceita até 30 valores
    lista = lista.concat(idsDe(await banco.listar("ocorrencias", [["meses", "array-contains-any", meses.slice(i, i + 30)]])));
  }
  const vistos = new Set(), ativos = new Set((await todos()).map((f) => f.id));
  return lista.filter((o) => {
    if (vistos.has(o.id)) return false;
    vistos.add(o.id);
    return !o.excluido && ativos.has(o.funcionario_id) && o.inicio <= fim && o.fim >= inicio && (incluirTestes || !o.teste)
      && (funcionario_id === null || o.funcionario_id === funcionario_id) && (!tipo || o.tipo === tipo);
  }).sort((a, b) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : a.id - b.id));
}
export async function ocorrencia(id, incluirExcluida = false) {
  const o = await banco.obter("ocorrencias", String(id));
  if (!o || (o.excluido && !incluirExcluida)) return null;
  return { ...o, id: Number(id) };
}
export async function criarOcorrencia(dados) {
  const id = await proximoNumero("ocorrencias");
  const d = Object.fromEntries(CAMPOS_OCORRENCIA.map((k) => [k, dados[k] ?? null]));
  const t = agora();
  await banco.gravar("ocorrencias", String(id), { ...d, meses: rg.mesesDoIntervalo(d.inicio, d.fim), registrado_por: quem(),
    registrado_por_nome: sessao.usuario ? sessao.usuario.nome : "", criado_em: t, atualizado_em: t, excluido: false, teste: false });
  await sessao.auditar("ocorrencia", id, "criar", { antes: null, depois: d });
  return id;
}
export async function alterarOcorrencia(id, dados) {
  const antes = await ocorrencia(id);
  if (!antes) return false;
  const mudou = {};
  for (const k of CAMPOS_OCORRENCIA) if (k in dados && (antes[k] ?? null) !== (dados[k] ?? null)) mudou[k] = dados[k] ?? null;
  if (!Object.keys(mudou).length) return true;
  const novo = { ...antes, ...mudou };
  await banco.atualizar("ocorrencias", String(id), { ...mudou, meses: rg.mesesDoIntervalo(novo.inicio, novo.fim), atualizado_em: agora() });
  await sessao.auditar("ocorrencia", id, "editar", { antes: Object.fromEntries(Object.keys(mudou).map((k) => [k, antes[k] ?? null])), depois: mudou });
  return true;
}
export async function excluirOcorrencia(id) {
  const antes = await ocorrencia(id);
  if (!antes) return false;
  await banco.atualizar("ocorrencias", String(id), { excluido: true, atualizado_em: agora() });
  await sessao.auditar("ocorrencia", id, "excluir", { antes: Object.fromEntries(CAMPOS_OCORRENCIA.map((k) => [k, antes[k] ?? null])), depois: null });
  return true;
}

/** Validação (porta de _dados_ocorrencia). fonte: {funcionario_id, tipo, inicio, fim, horas, minutos, motivo}. → [dados, erros] */
export async function validarOcorrencia(fonte, cfg) {
  const erros = [];
  const d = { tipo: String(fonte.tipo || "").trim(), motivo: String(fonte.motivo || "").trim() };
  d.funcionario_id = parseInt(fonte.funcionario_id, 10) || 0;
  const func = d.funcionario_id ? await funcionario(d.funcionario_id) : null;
  if (!func) erros.push("Escolha o funcionário.");
  const tipo = cfg.tipos[d.tipo];
  if (!tipo) erros.push("Escolha o tipo de ocorrência.");
  d.inicio = /^\d{4}-\d{2}-\d{2}$/.test(fonte.inicio || "") ? fonte.inicio : null;
  if (!d.inicio) erros.push(fonte.inicio ? "Data inválida." : "Data é obrigatória.");
  d.fim = d.inicio;
  if (tipo && tipo.medida === "periodo" && fonte.fim) {
    if (!/^\d{4}-\d{2}-\d{2}$/.test(fonte.fim)) erros.push("Data final inválida.");
    else if (d.inicio && fonte.fim < d.inicio) erros.push("A data final não pode ser antes da inicial.");
    else if (d.inicio && rg.dias(d.inicio, fonte.fim).length - 1 > 366) erros.push("Período maior que um ano — confira as datas.");
    else d.fim = fonte.fim;
  }
  d.minutos = null;
  if (tipo && tipo.medida === "horas") {
    const h = Number(fonte.horas || 0), mi = Number(fonte.minutos || 0);
    if (!Number.isInteger(h) || !Number.isInteger(mi) || h < 0 || mi < 0 || mi >= 60) erros.push("Horas/minutos inválidos.");
    else d.minutos = h * 60 + mi;
    if (d.minutos === 0) erros.push(`Informe as horas/minutos de “${tipo.nome}”.`);
  }
  if (d.motivo.length < 3) erros.push("O MOTIVO é obrigatório (escreva o que aconteceu).");
  if (func && d.inicio && !erros.length && !(rg.ativoNoDia(func, d.inicio) && rg.ativoNoDia(func, d.fim))) {
    erros.push(`${func.nome} não estava na empresa nessa data (admissão ${fmtData(func.admissao) || "—"}, desligamento ${fmtData(func.desligamento) || "—"}).`);
  }
  return [d, erros];
}
export async function conflitosDe(d, cfg, ignorarId = null) {
  const exist = (await ocorrencias(d.inicio, d.fim, { funcionario_id: d.funcionario_id })).filter((o) => o.id !== ignorarId);
  return rg.conflitos({ ...d, id: ignorarId }, exist, cfg.tipos);
}

// ------------------------------------------------------------- anexos (foto/PDF) guardados no Firestore

const PARTE_ANEXO = 700_000;            // caracteres base64 por documento (fica abaixo de 1 MB)
const EXT_ANEXO = [".pdf", ".jpg", ".jpeg", ".png", ".webp"];
export async function salvarAnexo(arquivo, maxMb, col = "anexos") {
  if (!arquivo || !arquivo.size) return [null, null, null];
  const nome = arquivo.name.slice(0, 120);
  const ext = (nome.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  if (!EXT_ANEXO.includes(ext)) return [null, null, "Anexo: envie foto (JPG/PNG/WEBP) ou PDF."];
  if (arquivo.size > maxMb * 1024 * 1024) return [null, null, `Anexo maior que ${maxMb} MB.`];
  const b64 = await new Promise((ok, erro) => {
    const r = new FileReader();
    r.onload = () => ok(String(r.result).split(",")[1]);
    r.onerror = () => erro(new Error("Não consegui ler o anexo."));
    r.readAsDataURL(arquivo);
  });
  const id = `${Date.now().toString(36)}${Math.random().toString(36).slice(2, 10)}`;
  const partes = [];
  for (let i = 0; i < b64.length; i += PARTE_ANEXO) partes.push(b64.slice(i, i + PARTE_ANEXO));
  for (let i = 1; i < partes.length; i++) await banco.gravar(col, `${id}~${i}`, { b64: partes[i] });
  await banco.gravar(col, id, { nome, tipo: arquivo.type || "application/octet-stream", tamanho: arquivo.size, n_partes: partes.length || 1,
    b64: partes[0] || "", criado_em: agora(), por: quem() });
  return [id, nome, null];
}
export async function abrirAnexo(id, col = "anexos") {
  const d = await banco.obter(col, id);
  if (!d) throw new Error("Anexo não encontrado.");
  let b64 = d.b64;
  for (let i = 1; i < d.n_partes; i++) b64 += (await banco.obter(col, `${id}~${i}`)).b64;
  const bytes = Uint8Array.from(atob(b64), (c) => c.charCodeAt(0));
  const url = URL.createObjectURL(new Blob([bytes], { type: d.tipo }));
  const a = document.createElement("a");
  a.href = url; a.target = "_blank"; a.rel = "noopener";
  if (!/^(image\/|application\/pdf)/.test(d.tipo)) a.download = d.nome;
  document.body.appendChild(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 60_000);
}

// ------------------------------------------------------------- auditoria

export async function auditoria(entidade, id = null) {
  const f = [["entidade", "==", entidade]];
  if (id !== null) f.push(["id", "==", String(id)]);
  try { return (await banco.listar("auditoria", f)).sort((a, b) => (a.em < b.em ? 1 : -1)); } catch { return []; }
}

// ------------------------------------------------------------- vales funcionário (do Fechamento de Caixa)

export const SOCIO = "socio", FUNCIONARIO = "funcionario", DESCONHECIDO = "desconhecido";
export async function valesVinculos() {
  try { return Object.fromEntries((await banco.listar("vales_vinculos")).map((v) => [v._id, v.funcionario_id])); } catch { return {}; }
}
export async function vincularVale(codigo, nomeCliente, funcionarioId) {
  const antes = await banco.obter("vales_vinculos", codigo);
  await banco.gravar("vales_vinculos", codigo, { nome_cliente: nomeCliente, funcionario_id: funcionarioId, atualizado_em: agora() });
  await sessao.auditar("vinculo_vale", funcionarioId, antes ? "editar" : "criar",
    { antes: antes ? { cliente: codigo, funcionario_id: antes.funcionario_id } : null, depois: { cliente: codigo, nome: nomeCliente, funcionario_id: funcionarioId } });
}
/** Classifica vales: sócio (pelo nome completo ou nomes do banco), funcionário (vínculo/código ou nome único) ou desconhecido. */
export async function classificarVales(vales) {
  let socios = [];
  try { socios = ((await banco.obter("socios_nomes", "lista")) || {}).socios || []; } catch { /* sem permissão */ }
  const porNomeSocio = {};
  for (const s of socios) for (const n of [s.nome_completo, ...linhasPy(s.nomes_banco)]) if (n && n.trim()) porNomeSocio[normaliza(n)] ||= s;
  let funcs = [];
  try { funcs = await todos(); } catch { /* o caixa pode não ter o módulo Funcionários: só reconhece os sócios */ }
  const porId = Object.fromEntries(funcs.map((f) => [f.id, f]));
  const porNome = {};
  for (const f of funcs) (porNome[normaliza(f.nome)] ||= []).push(f);
  const vinculos = { ...Object.fromEntries(funcs.filter((f) => f.codigo_siscomsoft).map((f) => [f.codigo_siscomsoft, f.id])), ...(await valesVinculos()) };
  return vales.map((v) => {
    const nome = v.cliente.chave_nome;
    const item = { ...v, chave: chaveVale(v), tipo: DESCONHECIDO, socio: "", socio_id: null, funcionario: "", funcionario_id: null };
    if (porNomeSocio[nome]) { const s = porNomeSocio[nome]; Object.assign(item, { tipo: SOCIO, socio: s.nome, socio_id: s.id }); }
    else if (vinculos[v.cliente.codigo] !== undefined && porId[vinculos[v.cliente.codigo]]) {
      const f = porId[vinculos[v.cliente.codigo]]; Object.assign(item, { tipo: FUNCIONARIO, funcionario: f.nome, funcionario_id: f.id });
    } else if ((porNome[nome] || []).length === 1) { const f = porNome[nome][0]; Object.assign(item, { tipo: FUNCIONARIO, funcionario: f.nome, funcionario_id: f.id }); }
    return item;
  });
}
/** Vales de todos os relatórios ATUAIS do Fechamento de Caixa no período (sem repetir), classificados. */
export async function valesDoPeriodo(inicio, fim) {
  const cx = await import("../caixa/dados.js");
  const cfg = await cfgRH();
  let versoes = [];
  try { versoes = await cx.datasAtuais(); } catch { return []; }
  const vistos = new Set(), vales = [];
  for (const v of versoes.filter((x) => x.data >= inicio && x.data <= fim && !x.teste)) {
    let vendas;
    try { vendas = await cx.vendasDe(v.data, v.hash); } catch { continue; }
    for (const x of valesDoDia(vendas.pagamentos, v.data, null, cfg.tiposVale)) {
      const k = `${x.data}|${x.documento}`;
      if (!vistos.has(k)) { vistos.add(k); vales.push({ ...x, relatorio: vendas.nome }); }
    }
  }
  vales.sort((a, b) => (a.data + a.hora + a.documento < b.data + b.hora + b.documento ? -1 : 1));
  return classificarVales(vales);
}

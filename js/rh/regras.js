// Regras das ocorrências — porta fiel de rh/regras.py e rh/config.py (tipos de ocorrência).
// Datas em texto AAAA-MM-DD. Funcionário/ocorrência = objetos simples como no banco antigo.
import { somaDias, diaDaSemana, fmtData } from "../util.js";

export const NOMES_MES = ["janeiro", "fevereiro", "março", "abril", "maio", "junho", "julho", "agosto", "setembro",
  "outubro", "novembro", "dezembro"];
export const SIGLA_DIA = ["seg", "ter", "qua", "qui", "sex", "sáb", "dom"];
export const TOTAIS_DIAS = ["falta_injustificada", "falta_justificada", "atestado", "suspensao"];
export const TOTAIS_MINUTOS = ["atraso", "saida_antecipada", "hora_extra"];
export const TOTAIS_QTD = ["advertencia"];
export const MEDIDAS = ["dia", "periodo", "horas"], NATUREZAS = ["ausencia", "presenca", "neutro"];

/** Segunda = 0 … domingo = 6 (como o weekday() do Python). */
export const diaSemanaPy = (iso) => (diaDaSemana(iso) + 6) % 7;
const z = (n) => String(n).padStart(2, "0");

// ------------------------------------------------------------- tipos de ocorrência (config)

export function corTexto(cor) {
  const [r, g, b] = [1, 3, 5].map((i) => parseInt(cor.slice(i, i + 2), 16));
  return 0.299 * r + 0.587 * g + 0.114 * b > 150 ? "#000" : "#fff";
}
/** cfg.tipos_ocorrencia → {chave: {chave, nome, cor, icone, medida, natureza, cor_texto}} (linha inválida fica de fora, com erro). */
export function montarTipos(lista) {
  const tipos = {}, erros = [];
  for (const [chave, v] of Object.entries(lista || {})) {
    const [nome, cor, icone, medida, natureza] = (v || []).map((x) => String(x ?? "").trim());
    if ((v || []).length !== 5 || !/^#[0-9a-fA-F]{6}$/.test(cor) || !MEDIDAS.includes(medida) || !NATUREZAS.includes(natureza) || !/^[a-z0-9_]+$/.test(chave)) {
      erros.push(`[tipos_ocorrencia] linha inválida: ${chave}`);
      continue;
    }
    tipos[chave] = { chave, nome, cor: cor.toLowerCase(), icone, medida, natureza, cor_texto: corTexto(cor) };
  }
  return { tipos, erros };
}
export function tipoDe(tipos, chave) {
  return tipos[chave] || { chave, nome: `${chave} (removido do config)`, cor: "#bdbdbd", icone: "?", medida: "dia", natureza: "neutro", cor_texto: "#000" };
}

// ------------------------------------------------------------- datas

export function limitesMes(ano, mes) {
  const ult = new Date(Date.UTC(ano, mes, 0)).getUTCDate();
  return [`${ano}-${z(mes)}-01`, `${ano}-${z(mes)}-${z(ult)}`];
}
export function mesVizinho(ano, mes, delta) {
  const n = ano * 12 + (mes - 1) + delta;
  return [Math.floor(n / 12), (n % 12) + 1];
}
export const nomeMes = (ano, mes) => `${NOMES_MES[mes - 1]} de ${ano}`;
export function dias(inicio, fim) {
  const r = [];
  for (let d = inicio; d <= fim; d = somaDias(d, 1)) r.push(d);
  return r;
}
/** Meses (AAAA-MM) que o intervalo toca — usado para buscar ocorrências por mês na nuvem. */
export function mesesDoIntervalo(inicio, fim) {
  const r = [];
  let [a, m] = [Number(inicio.slice(0, 4)), Number(inicio.slice(5, 7))];
  const [af, mf] = [Number(fim.slice(0, 4)), Number(fim.slice(5, 7))];
  while (a * 12 + m <= af * 12 + mf) { r.push(`${a}-${z(m)}`); [a, m] = mesVizinho(a, m, 1); }
  return r;
}
export function diasDaOcorrencia(oc, recorte = null) {
  let ini = oc.inicio.slice(0, 10), fim = oc.fim.slice(0, 10);
  if (recorte) { ini = ini > recorte[0] ? ini : recorte[0]; fim = fim < recorte[1] ? fim : recorte[1]; }
  return dias(ini, fim);
}
export function fmtMinutos(m) {
  if (!m) return "0h00";
  return `${Math.floor(m / 60)}h${z(m % 60)}`;
}

// ------------------------------------------------------------- conflitos

export function conflitos(nova, existentes, tipos) {
  const tNovo = tipoDe(tipos, nova.tipo);
  const diasNovos = new Set(diasDaOcorrencia(nova));
  const avisos = [];
  for (const ex of existentes) {
    if ((ex.id ?? null) === (nova.id ?? null)) continue;          // como o Python: None == None também pula
    if (ex.funcionario_id !== nova.funcionario_id) continue;
    const comuns = diasDaOcorrencia(ex).filter((d) => diasNovos.has(d)).sort();
    if (!comuns.length) continue;
    const tEx = tipoDe(tipos, ex.tipo);
    const nat = new Set([tNovo.natureza, tEx.natureza]);
    const soAus = nat.size === 1 && nat.has("ausencia");
    const ausPres = nat.size === 2 && nat.has("ausencia") && nat.has("presenca");
    if (tEx.chave === tNovo.chave || soAus || ausPres) {
      const quando = fmtData(comuns[0]) + (comuns.length > 1 ? ` (e mais ${comuns.length - 1} dia(s))` : "");
      avisos.push(`Em ${quando} já existe “${tEx.nome}” — conflita com “${tNovo.nome}”.`);
    }
  }
  return avisos;
}

// ------------------------------------------------------------- mapa e totais

/** {funcionario_id: {dia: [ocorrências]}} */
export function mapaDoMes(ocorrencias, ano, mes) {
  const recorte = limitesMes(ano, mes), m = {};
  for (const oc of ocorrencias) {
    for (const d of diasDaOcorrencia(oc, recorte)) ((m[oc.funcionario_id] ||= {})[d] ||= []).push(oc);
  }
  return m;
}
export function semanasDsr(ocorrencias, ano, mes) {
  const recorte = limitesMes(ano, mes), semanas = new Map();
  for (const oc of ocorrencias) {
    if (oc.tipo !== "falta_injustificada") continue;
    for (const d of diasDaOcorrencia(oc, recorte)) {
      const seg = somaDias(d, -diaSemanaPy(d));
      semanas.set(seg, [seg, somaDias(seg, 6)]);
    }
  }
  return [...semanas.values()].sort((a, b) => (a[0] < b[0] ? -1 : 1));
}
export function totais(ocorrencias, inicio, fim) {
  const t = {};
  for (const k of [...TOTAIS_DIAS, ...TOTAIS_MINUTOS, ...TOTAIS_QTD]) t[k] = 0;
  for (const k of TOTAIS_MINUTOS) t[`qtd_${k}`] = 0;
  const porTipo = {};
  for (const oc of ocorrencias) {
    const ds = diasDaOcorrencia(oc, [inicio, fim]);
    if (!ds.length) continue;
    porTipo[oc.tipo] = (porTipo[oc.tipo] || 0) + 1;
    if (TOTAIS_DIAS.includes(oc.tipo)) t[oc.tipo] += ds.length;
    else if (TOTAIS_MINUTOS.includes(oc.tipo)) { t[oc.tipo] += oc.minutos || 0; t[`qtd_${oc.tipo}`] += 1; }
    else if (TOTAIS_QTD.includes(oc.tipo)) t[oc.tipo] += 1;
  }
  t.por_tipo = porTipo;
  t.total_ocorrencias = Object.values(porTipo).reduce((s, n) => s + n, 0);
  return t;
}
export function relatorioMes(funcionarios, ocorrencias, ano, mes) {
  const [ini, fim] = limitesMes(ano, mes);
  const porFunc = {};
  for (const oc of ocorrencias) (porFunc[oc.funcionario_id] ||= []).push(oc);
  const linhas = funcionarios.map((f) => {
    const ocs = porFunc[f.id] || [];
    return { func: f, totais: totais(ocs, ini, fim), semanas_dsr: semanasDsr(ocs, ano, mes),
      ocorrencias: [...ocs].sort((a, b) => (a.inicio < b.inicio ? -1 : a.inicio > b.inicio ? 1 : a.id - b.id)) };
  });
  const soma = {};
  for (const k of [...TOTAIS_DIAS, ...TOTAIS_MINUTOS, ...TOTAIS_QTD, ...TOTAIS_MINUTOS.map((x) => `qtd_${x}`)]) {
    soma[k] = linhas.reduce((s, l) => s + l.totais[k], 0);
  }
  soma.semanas_dsr = linhas.reduce((s, l) => s + l.semanas_dsr.length, 0);
  soma.com_ocorrencia = linhas.filter((l) => l.totais.total_ocorrencias).length;
  return { linhas, soma };
}
export const fmtSemana = ([a, b]) => `${a.slice(8, 10)}/${a.slice(5, 7)}–${b.slice(8, 10)}/${b.slice(5, 7)}`;

export function ativoNoDia(func, d) {
  if (func.admissao && d < func.admissao.slice(0, 10)) return false;
  if (func.desligamento && d > func.desligamento.slice(0, 10)) return false;
  return true;
}
export function naEscalaNoDia(func, d) {
  if (func.encostado_desde && d >= func.encostado_desde.slice(0, 10)) return false;
  return ativoNoDia(func, d);
}

/** Filtro de funcionarios() do banco antigo. ativosEm=[ini, fim]. */
export function filtrarFuncionarios(todos, { ativosEm = null, empresa = "", setor = "", incluirDesligados = true, semEncostados = false, hoje = null } = {}) {
  let r = todos.filter((f) => !f.excluido);
  if (ativosEm) {
    const [ini, fim] = ativosEm;
    r = r.filter((f) => (!f.admissao || f.admissao <= fim) && (!f.desligamento || f.desligamento >= ini));
  } else if (!incluirDesligados) r = r.filter((f) => !f.desligamento);
  if (semEncostados) {
    const ref = ativosEm ? ativosEm[0] : hoje;
    r = r.filter((f) => !f.encostado_desde || f.encostado_desde > ref);
  }
  if (empresa) r = r.filter((f) => f.empresa === empresa);
  if (setor) r = r.filter((f) => f.setor === setor);
  return r.sort(porNome);
}
// ORDER BY nome COLLATE NOCASE do SQLite: só A–Z sem diferença de maiúscula; o resto pelo código da letra
const nocase = (s) => String(s || "").replace(/[A-Z]/g, (c) => c.toLowerCase());
export const porNome = (a, b) => { const x = nocase(a.nome), y = nocase(b.nome); return x < y ? -1 : x > y ? 1 : a.id - b.id; };

// Escala mensal — porta fiel de rh/escala.py. Uma escala é um Map "fid|AAAA-MM-DD" → código do turno (D, N, I, F…).
import { normaliza, somaDias, fmtData } from "../util.js";
import { diaSemanaPy, corTexto } from "./regras.js";

export const AVISO_FIXO = "Avisos baseados em regras gerais — confirmar com o contador/convenção coletiva.";
export const SIGLA = ["SEG", "TER", "QUA", "QUI", "SEX", "SÁB", "DOM"];
export const k = (fid, d) => `${fid}|${d}`;
const ddmm = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}`;
const diasEntre = (a, b) => Math.round((Date.parse(b + "T00:00:00Z") - Date.parse(a + "T00:00:00Z")) / 86400000);

/** cfg (montarConfig) → configuração da escala. */
export function configEscala(cfg) {
  const erros = [], turnos = {};
  for (const [codBruto, v] of Object.entries(cfg.escala_turnos || {})) {
    const p = [...(v || []).map((x) => String(x ?? "").trim()), "", "", "", "", "", ""];
    const cod = codBruto.trim().toUpperCase();
    if (!/^[A-Z]$/.test(cod) || !/^#[0-9a-fA-F]{6}$/.test(p[1]) || !["trabalho", "folga", ""].includes(p[5])) { erros.push(`[escala_turnos] linha inválida: ${cod}`); continue; }
    for (const h of [p[2], p[3]]) if (h && !/^\d{1,2}:\d{2}$/.test(h)) erros.push(`[escala_turnos] horário inválido em ${cod}: “${h}” (use HH:MM)`);
    turnos[cod] = turno(cod, p[0], p[1].toUpperCase(), p[2], p[3], p[4], p[5] || "trabalho");
  }
  if (!Object.keys(turnos).length) {
    Object.assign(turnos, { D: turno("D", "DIA", "#00B050"), N: turno("N", "NOITE", "#00B0F0"), I: turno("I", "INTERMEDIÁRIO", "#FF0000"), F: turno("F", "FOLGA", "#FFFF00", "", "", "", "folga") });
  }
  const s = cfg.escala || {};
  const ce = { turnos, erros, cor_cabecalho: String(s.cor_cabecalho || "#ED7D31").trim().toUpperCase(),
    cor_sabado: "#7030A0", cor_domingo: "#E6007E", cor_feriado: "#E6007E", max_dias_seguidos: 6, max_domingos_sem_folga: 2,
    interjornada_minima_horas: 11, ocorrencias_na_escala: ["ferias", "atestado", "afastamento"],
    ocorrencias_em_folga: ["falta_injustificada", "falta_justificada", "atraso"] };
  for (const ch of ["cor_sabado", "cor_domingo", "cor_feriado"]) {
    if (s[ch] === undefined) continue;
    const v = String(s[ch]).trim().toUpperCase();
    if (/^#[0-9A-F]{6}$/.test(v)) ce[ch] = v; else erros.push(`[escala] ${ch} inválida: “${s[ch]}” (use #RRGGBB) — usando ${ce[ch]}`);
  }
  for (const ch of ["max_dias_seguidos", "max_domingos_sem_folga"]) if (s[ch] !== undefined) { const n = parseInt(s[ch], 10); if (isNaN(n)) erros.push(`[escala] ${ch} inválido`); else ce[ch] = n; }
  if (s.interjornada_minima_horas !== undefined) { const n = Number(String(s.interjornada_minima_horas).replace(",", ".")); if (isNaN(n)) erros.push("[escala] interjornada_minima_horas inválido"); else ce.interjornada_minima_horas = n; }
  for (const ch of ["ocorrencias_na_escala", "ocorrencias_em_folga"]) if (Array.isArray(s[ch])) ce[ch] = s[ch].map((x) => String(x).trim()).filter(Boolean);
  ce.trabalho = new Set(Object.values(turnos).filter((t) => t.trabalho).map((t) => t.codigo));
  ce.folga = new Set(Object.values(turnos).filter((t) => !t.trabalho).map((t) => t.codigo));
  const trab = Object.values(turnos).filter((t) => t.trabalho);
  ce.horarios_preenchidos = trab.length > 0 && trab.every((t) => t.tem_horario);
  return ce;
}
function turno(codigo, nome, cor, inicio = "", fim = "", carga = "", tipo = "trabalho") {
  return { codigo, nome, cor, inicio, fim, carga, tipo, trabalho: tipo === "trabalho", tem_horario: !!(inicio && fim), cor_texto: corTexto(cor) };
}

// ------------------------------------------------------------- períodos

export function tipoDia(d, feriados) {
  if (feriados[d] !== undefined) return "feriado";
  return { 5: "sabado", 6: "domingo" }[diaSemanaPy(d)] || "";
}
export const corDia = (tipo, ce) => ({ sabado: ce.cor_sabado, domingo: ce.cor_domingo, feriado: ce.cor_feriado }[tipo] || "");
export function dias(ini, fim) { const r = []; for (let d = ini; d <= fim; d = somaDias(d, 1)) r.push(d); return r; }
export function semanaDe(d) { const seg = somaDias(d, -diaSemanaPy(d)); return [seg, somaDias(seg, 6)]; }
export const rotuloDia = (d) => `${SIGLA[diaSemanaPy(d)]} ${ddmm(d)}`;

// ------------------------------------------------------------- resumos

export function resumoFuncionario(escala, fid, ini, fim, ce) {
  const ds = dias(ini, fim), cods = ds.map((d) => escala.get(k(fid, d)) || "");
  const r = { trabalhados: cods.filter((c) => ce.trabalho.has(c)).length, folgas: cods.filter((c) => ce.folga.has(c)).length,
    sem_escala: cods.filter((c) => c === "").length,
    domingos_folga: ds.filter((d) => diaSemanaPy(d) === 6 && ce.folga.has(escala.get(k(fid, d)))).length };
  for (const c of Object.keys(ce.turnos)) r[`qtd_${c}`] = cods.filter((x) => x === c).length;
  return r;
}
export function resumoDia(escala, fids, d, ce) {
  const cods = fids.map((f) => escala.get(k(f, d)) || "");
  const r = {};
  for (const c of Object.keys(ce.turnos)) r[c] = cods.filter((x) => x === c).length;
  r.trabalhando = cods.filter((c) => ce.trabalho.has(c)).length;
  r.sem_escala = cods.filter((c) => c === "").length;
  return r;
}

// ------------------------------------------------------------- avisos

const minutosHM = (t) => { const [h, m] = t.split(":"); return Number(h) * 60 + Number(m); };
/** Intervalo do turno em minutos contados a partir de 01/01/1970 (vira a noite se o fim for antes do início). */
function intervalo(d, t) {
  const base = Date.parse(d + "T00:00:00Z") / 60000;
  const ini = base + minutosHM(t.inicio);
  let fim = base + minutosHM(t.fim);
  if (fim <= ini) fim += 1440;
  return [ini, fim];
}
/** Como o f"{x:.0f}" do Python (empate vai para o par). */
function fmt0(x) {
  const r = Math.round(x);
  const v = Math.abs(x % 1) === 0.5 ? 2 * Math.round(x / 2) : r;
  return v === 0 && x < 0 ? "-0" : String(v === 0 ? 0 : v);
}
const fmtG = (x) => String(Number(x));

/** escala: Map com os dias de antes e depois do período. funcs: [{id, nome_escala}]. */
export function avisos(escala, funcs, ini, fim, ce, ocorrencias = [], tiposNome = {}, checarDiaVazio = true) {
  const trab = ce.trabalho, saida = [];
  const datas = [...escala.keys()].map((x) => x.split("|")[1]);
  let limIni = ini, limFim = fim;
  for (const d of datas) { if (d < limIni) limIni = d; if (d > limFim) limFim = d; }
  const add = (tipo, f, a, b, texto) => saida.push({ tipo, funcionario_id: f ? f.id : null, nome: f ? f.nome_escala : "", ini: a, fim: b, texto });
  const todosDias = dias(limIni, limFim);
  const domingos = todosDias.filter((d) => diaSemanaPy(d) === 6);
  for (const f of funcs) {
    let seqIni = null;
    for (const d of [...todosDias, somaDias(limFim, 1)]) {
      if (trab.has(escala.get(k(f.id, d)))) { seqIni = seqIni || d; continue; }
      if (seqIni) {
        const n = diasEntre(seqIni, d), ult = somaDias(d, -1);
        if (n > ce.max_dias_seguidos && ult >= ini && seqIni <= fim) add("dias_seguidos", f, seqIni, ult, `${n} dias seguidos sem folga (${ddmm(seqIni)} a ${ddmm(ult)}) — máximo ${ce.max_dias_seguidos}`);
      }
      seqIni = null;
    }
    let seq = [];
    for (const d of [...domingos, null]) {
      if (d !== null && trab.has(escala.get(k(f.id, d)))) { seq.push(d); continue; }
      if (seq.length > ce.max_domingos_sem_folga && seq[seq.length - 1] >= ini && seq[0] <= fim) {
        add("domingos", f, seq[0], seq[seq.length - 1], `${seq.length} domingos seguidos sem folga (${seq.map(ddmm).join(", ")}) — máximo ${ce.max_domingos_sem_folga}`);
      }
      seq = [];
    }
    if (ce.horarios_preenchidos) {
      for (const d of dias(somaDias(ini, -1), fim)) {
        const amanha = somaDias(d, 1);
        const a = escala.get(k(f.id, d)), b = escala.get(k(f.id, amanha));
        if (trab.has(a) && trab.has(b)) {
          const [, fimA] = intervalo(d, ce.turnos[a]);
          const [iniB] = intervalo(amanha, ce.turnos[b]);
          const horas = (iniB - fimA) / 60;
          if (horas < ce.interjornada_minima_horas && amanha >= ini) {
            add("interjornada", f, d, amanha, `${ce.turnos[a].nome} em ${ddmm(d)} seguido de ${ce.turnos[b].nome} em ${ddmm(amanha)}: descanso de ${fmt0(horas)}h (mínimo ${fmtG(ce.interjornada_minima_horas)}h)`);
          }
        }
      }
    }
  }
  const porId = Object.fromEntries(funcs.map((f) => [f.id, f]));
  for (const oc of ocorrencias) {
    const f = porId[oc.funcionario_id];
    if (!f) continue;
    const a = oc.inicio > ini ? oc.inicio : ini, b = oc.fim < fim ? oc.fim : fim;
    for (const d of dias(a, b)) {
      const cod = escala.get(k(f.id, d));
      const nomeOc = tiposNome[oc.tipo] ?? oc.tipo;
      if (ce.ocorrencias_em_folga.includes(oc.tipo) && ce.folga.has(cod)) add("ocorrencia", f, d, d, `${nomeOc} lançado(a) em ${ddmm(d)}, dia de FOLGA na escala`);
      else if (ce.ocorrencias_na_escala.includes(oc.tipo) && trab.has(cod)) add("ocorrencia", f, d, d, `${nomeOc} em ${ddmm(d)}, mas está escalado(a) para ${ce.turnos[cod].nome}`);
    }
  }
  if (checarDiaVazio) {
    for (const d of dias(ini, fim)) if (funcs.length && !funcs.some((f) => trab.has(escala.get(k(f.id, d))))) add("dia_vazio", null, d, d, `${rotuloDia(d)}: ninguém escalado para trabalhar`);
  }
  const ordem = { dia_vazio: 0, ocorrencia: 1, interjornada: 2, dias_seguidos: 3, domingos: 4 };
  return saida.map((a, i) => [a, i]).sort(([a, i], [b, j]) => ordem[a.tipo] - ordem[b.tipo] || (a.nome < b.nome ? -1 : a.nome > b.nome ? 1 : 0) || (a.ini < b.ini ? -1 : a.ini > b.ini ? 1 : 0) || i - j).map(([a]) => a);
}

// ------------------------------------------------------------- padrões

export function padrao12x36(ini, fim, primeiroTrabalho, turnoCod, folga = "F") {
  const r = {};
  for (const d of dias(ini, fim)) r[d] = ((diasEntre(primeiroTrabalho, d) % 2) + 2) % 2 === 0 ? turnoCod : folga;
  return r;
}
export function padrao6x1(ini, fim, diaFolga, turnoCod, folga = "F") {
  const r = {};
  for (const d of dias(ini, fim)) r[d] = diaSemanaPy(d) === diaFolga ? folga : turnoCod;
  return r;
}
/** Copia pelo número do dia (dia 31 só se existir nos dois meses). anterior: {iso: código}. */
export function copiarMes(anterior, ano, mes, ultimoDia) {
  const porDia = {};
  for (const [d, c] of Object.entries(anterior)) porDia[Number(d.slice(8, 10))] = c;
  const r = {};
  for (let n = 1; n <= ultimoDia; n++) if (porDia[n] !== undefined) r[`${ano}-${String(mes).padStart(2, "0")}-${String(n).padStart(2, "0")}`] = porDia[n];
  return r;
}

// ------------------------------------------------------------- importação da grade

const reDia = /^\s*\d{1,2}\s/;
/** → [nomes, Map("col|AAAA-MM-DD" → código), erros] */
export function lerGrade(texto, codigos, ano, mes, ultimoDia) {
  const linhas = texto.replace(/\r/g, "").split("\n").map((l) => l.replace(/\s+$/, "")).filter((l) => l.trim());
  const erros = [], nomes = [], grade = new Map();
  let i = 0;
  while (i < linhas.length && !reDia.test(linhas[i])) {
    nomes.push(...linhas[i].trim().split(/\t|;|\s{2,}/).map((p) => p.trim()).filter(Boolean));
    i++;
  }
  if (!nomes.length) return [[], new Map(), ["Faltam os nomes dos funcionários antes da grade (uma linha com os nomes, ou um nome por linha)."]];
  const vistos = new Set();
  const z2 = (n) => String(n).padStart(2, "0");
  for (const linha of linhas.slice(i)) {
    const partes = linha.split(/\s+/).filter(Boolean);
    if (!/^[+-]?\d+$/.test(partes[0] || "")) { erros.push(`Linha não reconhecida: “${linha}”`); continue; }
    const dia = parseInt(partes[0], 10);
    if (!(dia >= 1 && dia <= ultimoDia)) { erros.push(`Dia ${dia} não existe neste mês.`); continue; }
    if (vistos.has(dia)) erros.push(`Dia ${z2(dia)} aparece duas vezes.`);
    vistos.add(dia);
    const cods = partes.slice(1);
    if (cods.length !== nomes.length) { erros.push(`Dia ${z2(dia)}: ${cods.length} código(s) para ${nomes.length} funcionário(s).`); continue; }
    cods.forEach((c0, col) => {
      const c = c0.toUpperCase();
      if (["-", "—", "."].includes(c)) return;
      if (!codigos.has(c)) { erros.push(`Dia ${z2(dia)}, ${nomes[col]}: código “${c}” desconhecido (use ${[...codigos].sort().join(", ")} ou -)`); return; }
      grade.set(`${col}|${ano}-${z2(mes)}-${z2(dia)}`, c);
    });
  }
  const faltando = [];
  for (let d = 1; d <= ultimoDia; d++) if (!vistos.has(d)) faltando.push(d);
  if (faltando.length && !erros.length) erros.push("Faltam os dias: " + faltando.map(z2).join(", "));
  return [nomes, grade, erros];
}

export function sugerirFuncionario(nomeColuna, funcionarios) {
  const tira = (s) => normaliza(s || "").replace(/\.+$/, "");
  const alvo = tira(nomeColuna);
  for (const f of funcionarios) if (alvo === tira(f.apelido) || alvo === tira(f.nome)) return f;
  const primeiro = alvo ? alvo.split(/\s+/)[0] : "";
  const pri = (s) => (normaliza(s || "").split(/\s+/).filter(Boolean)[0] ?? null);
  const cands = funcionarios.filter((f) => pri(f.nome) === primeiro || pri(f.apelido) === primeiro);
  return cands.length === 1 ? cands[0] : null;
}

/** Linhas da planilha (planilha.js) → texto da grade. */
export function textoDeLinhas(linhas) {
  const txt = (v) => (v === null || v === undefined ? "" : typeof v === "object" ? "" : String(v).trim());
  const dia = (v) => {
    if (v && typeof v === "object" && v.tipo === "dt") return Number(v.data.slice(8, 10));
    const m = /^(\d{1,2})(?:\/\d{1,2}(?:\/\d{2,4})?)?$/.exec(txt(v));
    return m ? Number(m[1]) : null;
  };
  linhas = linhas.filter((l) => l.some((c) => !(c === null || c === undefined || c === "" || (typeof c === "string" && !c.trim()))));
  let nomes = [];
  const saida = [];
  for (const l of linhas) {
    const d = l.length ? dia(l[0]) : null;
    if (!nomes.length) {
      if (d !== null) continue;
      const cel = l.map(txt);
      const colIni = cel.length && ["", "DIA", "DATA", "DIA DO MES"].includes(normaliza(cel[0])) ? 1 : 0;
      nomes = cel.slice(colIni).filter(Boolean);
      continue;
    }
    if (d === null) continue;
    const cods = l.slice(1, 1 + nomes.length).map((c) => txt(c).toUpperCase() || "-");
    while (cods.length < nomes.length) cods.push("-");
    saida.push(`${String(d).padStart(2, "0")} ` + cods.join(" "));
  }
  if (!nomes.length) return "";
  return nomes.join(";") + "\n" + saida.join("\n");
}
export { fmtData };

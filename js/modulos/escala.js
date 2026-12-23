// Escala mensal — dados na nuvem + telas (porta de web/escala.py, web/escala_ods.py, templates/funcionarios/escala*.html e static/escala.js).
// Nuvem: escala/{AAAA-MM} = {celulas: {"fid_DD": "D"}}; escala_config/ordem = {ids: [...]}.
import { rota, ir } from "../main.js";
import { banco, agora } from "../banco.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $, $$ } from "../ui.js";
import * as sessao from "../sessao.js";
import { fmtData, hojeIso, somaDias, normaliza } from "../util.js";
import * as rg from "../rh/regras.js";
import * as esc from "../rh/escala.js";
import * as fd from "./funcionarios/dados.js";
import { lerPlanilha } from "../planilha.js";
import { Planilha, baixar, data as dataOdsDe } from "../ods.js";

const z2 = (n) => String(n).padStart(2, "0");
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)).toString();
const quem = () => (sessao.usuario ? sessao.usuario.email || sessao.usuario.nome : "");
const nomeEscala = (f) => (f.apelido || f.nome).toUpperCase();
export const SUGESTAO_SISCOMSOFT = { RAINY: "rainyb", SUNAMITA: "sunamitaa", STEFANY: "stefany", CARLOS: "carlosadriano" };

// ------------------------------------------------------------- dados

export async function lerEscala(ini, fim) {
  const m = new Map();
  for (const mes of rg.mesesDoIntervalo(ini, fim)) {
    const doc = await banco.obter("escala", mes);
    for (const [ch, t] of Object.entries((doc && doc.celulas) || {})) {
      const [fid, dd] = ch.split("_");
      const d = `${mes}-${dd}`;
      if (d >= ini && d <= fim) m.set(esc.k(Number(fid), d), t);
    }
  }
  return m;
}
/** mudancas: [[fid, "AAAA-MM-DD", turno|""]]. Uma auditoria por funcionário (antes/depois das células que mudaram). */
export async function definirEscala(mudancas, motivo = "editar") {
  const porMes = {};
  for (const [fid, d, t] of mudancas) (porMes[d.slice(0, 7)] ||= []).push([fid, d, t]);
  const porFunc = {};
  let total = 0;
  for (const [mes, lista] of Object.entries(porMes)) {
    // a nuvem pode repetir a transação se outra pessoa gravou junto: as diferenças só valem da última tentativa
    const dif = await banco.transacao(async (t) => {
      const doc = (await t.obter("escala", mes)) || { celulas: {} };
      const cel = { ...(doc.celulas || {}) }, mud = [];
      for (const [fid, d, turno] of lista) {
        const ch = `${fid}_${d.slice(8, 10)}`, antes = cel[ch] || null, novo = turno || null;
        if (antes === novo) continue;
        if (novo) cel[ch] = novo; else delete cel[ch];
        mud.push([fid, d, antes, novo]);
      }
      if (mud.length) t.gravar("escala", mes, { celulas: cel, atualizado_em: agora(), atualizado_por: quem() });
      return mud;
    });
    for (const [fid, d, antes, novo] of dif) { const [a, b] = (porFunc[fid] ||= [{}, {}]); a[d] = antes; b[d] = novo; total++; }
  }
  for (const [fid, [a, b]] of Object.entries(porFunc)) await sessao.auditar("escala", fid, motivo, { antes: a, depois: b });
  return total;
}
export async function ordemEscala() {
  const d = await banco.obter("escala_config", "ordem");
  return Object.fromEntries(((d && d.ids) || []).map((id, i) => [id, i]));
}
export async function salvarOrdem(ids) {
  const atual = await ordemEscala();
  const resto = Object.entries(atual).sort((a, b) => a[1] - b[1]).map(([id]) => Number(id)).filter((id) => !ids.includes(id));
  await banco.gravar("escala_config", "ordem", { ids: [...ids, ...resto], atualizado_em: agora() });
}

async function cfgs() {
  const cr = await fd.cfgRH();
  return { cr, ce: esc.configEscala(cr) };
}

function periodo(q) {
  const hoje = hojeIso();
  const modo = q.modo === "semana" ? "semana" : "mes";
  let ano = parseInt(q.ano, 10), mes = parseInt(q.mes, 10);
  if (!(ano >= 2000 && ano <= 2100 && mes >= 1 && mes <= 12)) { ano = Number(hoje.slice(0, 4)); mes = Number(hoje.slice(5, 7)); }
  if (modo === "semana") {
    let ref = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : null;
    if (!ref) ref = `${ano}-${z2(mes)}` !== hoje.slice(0, 7) ? `${ano}-${z2(mes)}-01` : hoje;
    const [ini, fim] = esc.semanaDe(ref);
    return { modo, ini, fim, ano: Number(ref.slice(0, 4)), mes: Number(ref.slice(5, 7)), ref };
  }
  const [ini, fim] = rg.limitesMes(ano, mes);
  return { modo, ini, fim, ano, mes, ref: ini };
}
async function funcionariosDaEscala(ini, fim, q) {
  let funcs = await fd.funcionarios({ ativosEm: [ini, fim], empresa: q.empresa || "", setor: q.setor || "", semEncostados: true });
  if (q.func) funcs = funcs.filter((f) => String(f.id) === q.func);
  const ordem = await ordemEscala();
  funcs.sort((a, b) => (ordem[a.id] ?? 10000) - (ordem[b.id] ?? 10000) || (a.nome.toLowerCase() < b.nome.toLowerCase() ? -1 : a.nome.toLowerCase() > b.nome.toLowerCase() ? 1 : 0));
  return funcs.map((f) => ({ ...f, nome_escala: nomeEscala(f) }));
}

/** Tudo o que a grade, a impressão e o .ods precisam. */
export async function montar(ini, fim, q) {
  const { ce, cr } = await cfgs();
  const funcs = await funcionariosDaEscala(ini, fim, q);
  const fids = new Set(funcs.map((f) => f.id));
  const escala = await lerEscala(somaDias(ini, -60), somaDias(fim, 60));
  const ocs = (await fd.ocorrencias(ini, fim)).filter((o) => fids.has(o.funcionario_id));
  const sobrepor = new Map();
  for (const o of ocs) if (ce.ocorrencias_na_escala.includes(o.tipo)) for (const d of rg.diasDaOcorrencia(o, [ini, fim])) sobrepor.set(esc.k(o.funcionario_id, d), cr.tipo(o.tipo));
  const linhas = esc.dias(ini, fim).map((d) => {
    const celulas = funcs.map((f) => {
      const cod = escala.get(esc.k(f.id, d)) || "", oc = sobrepor.get(esc.k(f.id, d)), t = ce.turnos[cod];
      return { fid: f.id, cod, fora: !rg.naEscalaNoDia(f, d), texto: oc ? oc.nome.toUpperCase() : t ? t.nome : "",
        cor: oc ? oc.cor : t ? t.cor : "", cor_texto: oc ? oc.cor_texto : t ? t.cor_texto : "", ocorrencia: !!oc };
    });
    const tipo = esc.tipoDia(d, cr.feriadosNome);
    return { data: d, sigla: esc.SIGLA[rg.diaSemanaPy(d)] + (tipo === "feriado" ? " FER" : ""), domingo: rg.diaSemanaPy(d) === 6, sabado: rg.diaSemanaPy(d) === 5,
      feriado: cr.feriadosNome[d] || "", tipo_dia: tipo, cor_dia: esc.corDia(tipo, ce), celulas, resumo: esc.resumoDia(escala, [...fids], d, ce) };
  });
  linhas.forEach((l, i) => { l.borda_topo = !!l.tipo_dia && !(i && linhas[i - 1].tipo_dia); l.borda_baixo = !!l.tipo_dia; });
  const resumos = Object.fromEntries(funcs.map((f) => [f.id, esc.resumoFuncionario(escala, f.id, ini, fim, ce)]));
  const soDaTela = new Map([...escala].filter(([ch]) => fids.has(Number(ch.split("|")[0]))));
  const avisos = esc.avisos(soDaTela, funcs, ini, fim, ce, ocs, Object.fromEntries(Object.entries(cr.tipos).map(([kk, t]) => [kk, t.nome])), !q.func);
  const minimo = linhas.length ? Math.min(...linhas.map((l) => l.resumo.trabalhando)) : 0;
  return { ce, cr, funcs, linhas, resumos, avisos, minimo, ini, fim };
}
function navegacao(p) {
  if (p.modo === "semana") {
    return { ant: { modo: "semana", data: somaDias(p.ini, -7) }, prox: { modo: "semana", data: somaDias(p.ini, 7) },
      titulo: `Semana de ${fmtData(p.ini).slice(0, 5)} a ${fmtData(somaDias(p.ini, 6))}` };
  }
  const a = rg.mesVizinho(p.ano, p.mes, -1), b = rg.mesVizinho(p.ano, p.mes, 1);
  const t = rg.nomeMes(p.ano, p.mes);
  return { ant: { ano: a[0], mes: a[1] }, prox: { ano: b[0], mes: b[1] }, titulo: t.charAt(0).toUpperCase() + t.slice(1) };
}

// ------------------------------------------------------------- tela

function painel(m) {
  const { ce, funcs, resumos, avisos } = m;
  const trab = Object.values(ce.turnos).filter((t) => t.trabalho);
  return html`<div class="painel-escala"><section><h2>Resumo por funcionário</h2><div class="rolagem"><table class="tabela resumo-escala">
    <thead><tr><th>Funcionário</th><th>Trabalhados</th>${trab.map((t) => cru(html`<th>${t.nome}</th>`))}<th>Folgas</th><th>Domingos de folga</th><th>Sem escala</th></tr></thead><tbody>
    ${funcs.map((f) => { const r = resumos[f.id]; return cru(html`<tr data-fid="${f.id}"><td><b>${f.nome_escala}</b></td><td class="num"><b>${r.trabalhados}</b></td>
      ${trab.map((t) => cru(html`<td class="num">${r["qtd_" + t.codigo]}</td>`))}<td class="num">${r.folgas}</td><td class="num">${r.domingos_folga}</td><td class="num">${r.sem_escala || ""}</td></tr>`); })}
    </tbody></table></div></section>
    <section><h2>Avisos <span class="contador ${avisos.length ? "revisar" : ""}">${avisos.length}</span></h2>
      <p class="faixa amarela aviso-fixo">⚖ ${esc.AVISO_FIXO}</p>
      ${ce.horarios_preenchidos ? "" : cru(html`<p class="nota" style="text-align:left">Interjornada (descanso mínimo de ${Math.round(ce.interjornada_minima_horas)}h) só é verificada depois de preencher os horários dos turnos nas configurações.</p>`)}
      <ul class="avisos-escala">${avisos.length ? avisos.map((a) => cru(html`<li class="av-${a.tipo}">${a.nome ? cru(html`<b>${a.nome}</b> — `) : ""}${a.texto}</li>`)) : cru('<li class="nota">Nenhum aviso. ✓</li>')}</ul></section></div>`;
}

rota("escala", "Escala", "escala", async (tela, _p, q) => {
  const p = periodo(q);
  const m = await montar(p.ini, p.fim, q);
  const { ce, cr, funcs, linhas, minimo } = m;
  const filtros = { empresa: q.empresa || "", setor: q.setor || "", func: q.func || "" };
  const nav = navegacao(p);
  const pe = sessao.podeEditar();
  const setores = [...new Set([...(await fd.funcionarios()).map((f) => f.setor).filter(Boolean), ...cr.setores])].sort();
  const todos = (await fd.funcionarios({ incluirDesligados: false, semEncostados: true }));
  const teste = !!((await banco.obter("escala_config", `teste_${p.ano}-${z2(p.mes)}`).catch(() => null)) || {}).teste;   // marcado em Administração › Dados de teste
  const base = { modo: p.modo === "semana" ? "semana" : "", ano: p.ano, mes: p.mes, data: p.modo === "semana" ? p.ref : "", ...filtros };
  const turnos = Object.values(ce.turnos);
  tela.innerHTML = html`${teste ? cru('<div class="faixa-teste">DADOS DE TREINAMENTO/TESTE — mês da escala marcado pelo administrador</div>') : ""}
    <div class="barra-mes">
      <a class="botao-pequeno" href="#/escala?${qs({ ...nav.ant, ...filtros })}" title="Anterior">‹</a>
      <h1 class="titulo-mes">${nav.titulo}</h1>
      <a class="botao-pequeno" href="#/escala?${qs({ ...nav.prox, ...filtros })}" title="Próximo">›</a>
      <a class="botao-pequeno ${p.modo === "mes" ? "destaque" : ""}" href="#/escala?${qs({ ano: Number(p.ref.slice(0, 4)), mes: Number(p.ref.slice(5, 7)), ...filtros })}">Mês</a>
      <a class="botao-pequeno ${p.modo === "semana" ? "destaque" : ""}" href="#/escala?${qs({ modo: "semana", data: p.modo === "semana" ? p.ref : p.ini, ...filtros })}">Semana</a>
      <form class="filtros em-linha" id="f-filtros">
        <label>Empresa <select name="empresa"><option value="">todas</option>${cr.empresas.map((e) => cru(html`<option ${cru(e === filtros.empresa ? "selected" : "")}>${e}</option>`))}</select></label>
        <label>Setor <select name="setor"><option value="">todos</option>${setores.map((s) => cru(html`<option ${cru(s === filtros.setor ? "selected" : "")}>${s}</option>`))}</select></label>
        <label>Funcionário <select name="func"><option value="">todos</option>${todos.map((f) => cru(html`<option value="${f.id}" ${cru(String(f.id) === filtros.func ? "selected" : "")}>${nomeEscala(f)}</option>`))}</select></label>
      </form></div>
    <div class="botoes-linha nao-imprimir">
      <button class="botao-pequeno" type="button" id="imprimir">🖨 Imprimir / PDF</button>
      <button class="botao-pequeno" type="button" id="ods">⬇ .ods</button>
      ${pe ? cru('<a class="botao-pequeno" href="#/escala/importar">📥 Importar escala</a>') : ""}
      ${ce.horarios_preenchidos ? "" : cru('<span class="selo revisar">Horários dos turnos não preenchidos nas configurações — aviso de interjornada desligado</span>')}</div>
    ${funcs.length ? cru(html`<div class="rolagem escala-rolagem"><table class="escala ${pe ? "editavel" : ""}" id="escala" style="--cab: ${ce.cor_cabecalho}">
      <thead><tr><th class="col-dia">DIA DA SEMANA</th><th class="col-data">DATA</th>
        ${funcs.map((f) => cru(html`<th class="col-func" data-fid="${f.id}" ${cru(pe ? 'draggable="true"' : "")} title="${f.nome} · ${f.setor}">${f.nome_escala}</th>`))}
        <th class="col-res" title="Trabalhando no dia">Trab.</th>${turnos.map((t) => cru(html`<th class="col-res" style="background:${t.cor};color:${t.cor_texto}" title="${t.nome}">${t.codigo}</th>`))}</tr></thead>
      <tbody>${linhas.map((l) => cru(html`<tr class="${l.domingo ? "domingo" : ""} ${l.sabado ? "sabado" : ""} ${l.feriado ? "feriado" : ""} ${l.borda_topo ? "borda-topo" : ""} ${l.borda_baixo ? "borda-baixo" : ""}">
        <th class="col-dia" ${cru(l.cor_dia ? `style="background:${l.cor_dia};color:#fff"` : "")} title="${l.feriado}">${l.sigla}</th>
        <th class="col-data" ${cru(l.cor_dia ? `style="background:${l.cor_dia};color:#fff"` : "")} title="${l.feriado}">${fmtData(l.data).slice(0, 5)}</th>
        ${l.celulas.map((c) => cru(html`<td class="cel ${c.fora ? "fora" : ""} ${!c.texto && !c.fora ? "vazia" : ""} ${c.ocorrencia ? "com-oc" : ""}" data-f="${c.fid}" data-d="${l.data}" data-t="${c.cod}" tabindex="-1"
          ${cru(c.texto && !c.fora ? `style="background:${c.cor};color:${c.cor_texto}"` : "")}>${c.fora ? "" : c.texto}</td>`))}
        <td class="col-res ${l.resumo.trabalhando === minimo ? "pouca-gente" : ""}">${l.resumo.trabalhando}</td>${turnos.map((t) => cru(html`<td class="col-res">${l.resumo[t.codigo] || ""}</td>`))}</tr>`))}</tbody></table></div>
      <p class="legenda-escala"><b>Legenda:</b> ${turnos.map((t) => cru(html`<span style="background:${t.cor};color:${t.cor_texto}">${t.nome}</span>`))}
        <span style="background:#e6e6e6">SEM ESCALA</span> <span class="dia-cor" style="background:${ce.cor_sabado}">SÁBADO</span> <span class="dia-cor" style="background:${ce.cor_domingo}">DOMINGO/FERIADO</span>
        ${ce.cor_feriado !== ce.cor_domingo ? cru(html`<span class="dia-cor" style="background:${ce.cor_feriado}">FERIADO</span>`) : ""}</p>
      ${pe ? cru(html`<p class="atalhos nao-imprimir">Clique numa célula e tecle ${turnos.map((t, i) => cru(html`<kbd>${t.codigo}</kbd> ${t.nome}${i < turnos.length - 1 ? " · " : ""}`))}
        · <kbd>Delete</kbd> limpa · <kbd>←↑↓→</kbd> navega · <kbd>Shift</kbd>+clique ou arrastar seleciona várias células.
        Arraste o nome no cabeçalho para mudar a ordem das colunas. Tudo é salvo na hora. <span id="escala-status" class="nota"></span></p>`) : ""}
      <div id="escala-painel">${cru(painel(m))}</div>
      ${pe ? cru(html`<h2 class="nao-imprimir">Ferramentas do mês</h2><div class="ferramentas nao-imprimir">
        <form class="ferramenta" data-acao="copiar"><b>Copiar mês anterior</b> <small>(pelo número do dia)</small>
          <label><select name="alvo"><option value="">todos os da tela</option>${funcs.map((f) => cru(html`<option value="${f.id}">${f.nome_escala}</option>`))}</select></label>
          <label class="em-linha"><input type="checkbox" name="sobrescrever" value="1"> sobrescrever o que já tem</label> <button class="botao-pequeno">Copiar</button></form>
        <form class="ferramenta" data-acao="padrao"><b>Aplicar padrão</b>
          <label><select name="alvo" required><option value="">— funcionário —</option>${funcs.map((f) => cru(html`<option value="${f.id}">${f.nome_escala}</option>`))}</select></label>
          <label><select name="turno">${turnos.filter((t) => t.trabalho).map((t) => cru(html`<option value="${t.codigo}">${t.nome}</option>`))}</select></label>
          <label><select name="padrao"><option value="12x36">12x36 (alternado trabalho/folga)</option><option value="6x1">6x1 (folga fixa no dia da semana)</option></select></label>
          <label>1º dia de trabalho (12x36) <input type="date" name="primeiro" value="${p.ini}" class="campo-curto"></label>
          <label>Folga (6x1) <select name="dia_folga">${esc.SIGLA.map((s, i) => cru(html`<option value="${i}" ${cru(i === 6 ? "selected" : "")}>${s}</option>`))}</select></label>
          <button class="botao-pequeno">Aplicar no mês</button></form>
        <form class="ferramenta" data-acao="limpar"><b>Limpar funcionário/mês</b>
          <label><select name="alvo" required><option value="">— funcionário —</option>${funcs.map((f) => cru(html`<option value="${f.id}">${f.nome_escala}</option>`))}</select></label>
          <button class="botao-pequeno perigo">Limpar</button></form></div>`) : ""}`)
    : cru(html`<p class="nota">Nenhum funcionário ativo neste período${filtros.empresa || filtros.setor || filtros.func ? " com esse filtro" : ""}.
      ${pe ? cru('<a href="#/escala/importar">Importe uma escala</a> ou cadastre funcionários.') : ""}</p>`)}`;

  const ff = $("#f-filtros", tela);
  $$("select", ff).forEach((s) => { s.onchange = () => ir(`escala?${qs({ ...base, [s.name]: s.value })}`); });
  $("#imprimir", tela).onclick = () => imprimir(m, nav.titulo, p.modo);
  $("#ods", tela).onclick = () => baixar(escalaOds(m, nav.titulo), p.modo === "semana" ? `escala_${p.ini}_semana.ods` : `escala_${p.ano}-${z2(p.mes)}.ods`);
  $$(".ferramenta", tela).forEach((f) => { f.onsubmit = (ev) => { ev.preventDefault(); acao($("button", f), () => ferramenta(f, p, q, funcs, ce)); }; });
  if (!pe || !funcs.length) return;
  return ligarGrade(tela, ce, async () => {
    const m2 = await montar(p.ini, p.fim, q);
    const alvo = $("#escala-painel", tela);
    if (alvo) alvo.innerHTML = painel(m2);
  });
});

async function ferramenta(form, p, q, funcsTela, ce) {
  const [ini, fim] = rg.limitesMes(p.ano, p.mes);               // ferramentas valem para o mês inteiro
  const ac = form.dataset.acao, alvo = form.alvo.value;
  let funcs = await funcionariosDaEscala(ini, fim, q);
  if (alvo) funcs = funcs.filter((f) => String(f.id) === alvo);
  if (!funcs.length) { avisar("Nenhum funcionário para aplicar.", "erro"); return; }
  let mud = [], motivo;
  if (ac === "copiar") {
    const [pa, pm] = rg.mesVizinho(p.ano, p.mes, -1);
    const [pini, pfim] = rg.limitesMes(pa, pm);
    const anterior = await lerEscala(pini, pfim), atual = await lerEscala(ini, fim);
    const sobrescrever = form.sobrescrever.checked;
    for (const f of funcs) {
      const dele = {};
      for (const [ch, c] of anterior) { const [fid, d] = ch.split("|"); if (Number(fid) === f.id) dele[d] = c; }
      const copia = esc.copiarMes(dele, p.ano, p.mes, Number(fim.slice(8)));
      for (const [d, c] of Object.entries(copia)) if (rg.naEscalaNoDia(f, d) && (sobrescrever || !atual.has(esc.k(f.id, d)))) mud.push([f.id, d, c]);
    }
    motivo = "copiar_mes";
  } else if (ac === "padrao") {
    const turno = form.turno.value.toUpperCase();
    if (!ce.turnos[turno]) { avisar("Turno inválido.", "erro"); return; }
    const tipo = form.padrao.value;
    let gerado;
    if (tipo === "12x36" && /^\d{4}-\d{2}-\d{2}$/.test(form.primeiro.value)) gerado = esc.padrao12x36(ini, fim, form.primeiro.value, turno);
    else if (tipo === "6x1" && form.dia_folga.value !== "") gerado = esc.padrao6x1(ini, fim, Number(form.dia_folga.value), turno);
    else { avisar("Preencha o padrão: para 12x36 o primeiro dia de trabalho; para 6x1 o dia da folga.", "erro"); return; }
    mud = funcs.flatMap((f) => Object.entries(gerado).filter(([d]) => rg.naEscalaNoDia(f, d)).map(([d, c]) => [f.id, d, c]));
    motivo = `padrao_${tipo}`;
  } else {
    if (!(await confirmar("Limpar a escala do mês inteiro para o(s) funcionário(s) escolhido(s)? (fica na auditoria)", "Limpar"))) return;
    mud = funcs.flatMap((f) => esc.dias(ini, fim).map((d) => [f.id, d, ""]));
    motivo = "limpar";
  }
  const n = await definirEscala(mud, motivo);
  avisarDepois(`${n} célula(s) alterada(s).`);
  ir(location.hash.replace(/^#\/?/, ""));
}

/** Edição rápida (porta de static/escala.js). Devolve a limpeza dos atalhos. */
function ligarGrade(tela, ce, recarregarPainel) {
  const tabela = $("#escala", tela), status = $("#escala-status", tela);
  const turnos = ce.turnos;
  const sel = new Set();
  let ancora = null, cursor = null, arrastando = false, timer = null;
  const mostrar = (t, c = "") => { if (status) { status.textContent = t; status.className = "nota " + c; } };
  const pos = (td) => ({ l: td.parentNode.rowIndex, c: td.cellIndex });
  const em = (l, c) => { const tr = tabela.rows[l], td = tr && tr.cells[c]; return td && td.classList.contains("cel") ? td : null; };
  const limpar = () => { sel.forEach((td) => td.classList.remove("sel")); sel.clear(); };
  const selecionar = (td, manter) => { if (!manter) limpar(); if (td.classList.contains("fora")) return; sel.add(td); td.classList.add("sel"); };
  const ret = (a, b) => { limpar(); const pa = pos(a), pb = pos(b);
    for (let l = Math.min(pa.l, pb.l); l <= Math.max(pa.l, pb.l); l++) for (let c = Math.min(pa.c, pb.c); c <= Math.max(pa.c, pb.c); c++) { const td = em(l, c); if (td) selecionar(td, true); } };
  const pintar = (td, cod) => {
    const t = turnos[cod];
    td.dataset.t = cod || "";
    if (td.classList.contains("com-oc")) return;
    td.textContent = t ? t.nome : ""; td.style.background = t ? t.cor : ""; td.style.color = t ? t.cor_texto : "";
    td.classList.toggle("vazia", !t);
  };
  const atualizarLinha = (tr) => {
    const cont = {};
    $$("td.cel", tr).forEach((td) => { const c = td.dataset.t; if (c) cont[c] = (cont[c] || 0) + 1; });
    const trab = Object.keys(turnos).filter((c) => turnos[c].trabalho).reduce((s, c) => s + (cont[c] || 0), 0);
    const res = $$("td.col-res", tr);
    if (res.length) { res[0].textContent = trab; Object.keys(turnos).forEach((c, i) => { if (res[i + 1]) res[i + 1].textContent = cont[c] || ""; }); }
  };
  const aplicar = (cod) => {
    const lista = [...sel].filter((td) => !td.classList.contains("fora") && (td.dataset.t || "") !== cod).map((td) => ({ td, antes: td.dataset.t || "" }));
    if (!lista.length) return;
    lista.forEach((x) => pintar(x.td, cod));
    const linhas = new Set(lista.map((x) => x.td.parentNode));
    linhas.forEach(atualizarLinha);
    mostrar("Salvando…");
    definirEscala(lista.map((x) => [Number(x.td.dataset.f), x.td.dataset.d, cod])).then(() => {
      mostrar("✓ Salvo", "ok");
      clearTimeout(timer); timer = setTimeout(() => recarregarPainel().catch(() => {}), 400);
    }).catch((e) => { lista.forEach((x) => pintar(x.td, x.antes)); linhas.forEach(atualizarLinha); mostrar("NÃO SALVO: " + e.message, "erro"); });
  };
  tabela.addEventListener("mousedown", (ev) => {
    const td = ev.target.closest("td.cel");
    if (!td) return;
    ev.preventDefault();
    if (ev.shiftKey && ancora) { cursor = td; ret(ancora, td); return; }
    if (ev.ctrlKey || ev.metaKey) { if (sel.has(td)) { sel.delete(td); td.classList.remove("sel"); } else selecionar(td, true); ancora = cursor = td; return; }
    ancora = cursor = td; selecionar(td); arrastando = true;
  });
  tabela.addEventListener("mouseover", (ev) => { const td = ev.target.closest("td.cel"); if (arrastando && td && ancora) { cursor = td; ret(ancora, td); } });
  const soltar = () => { arrastando = false; };
  const tecla = (ev) => {
    if (!sel.size || ev.ctrlKey || ev.altKey || ev.metaKey) return;
    if (ev.target.matches && ev.target.matches("input, select, textarea")) return;
    const kk = ev.key.toUpperCase();
    if (turnos[kk]) { ev.preventDefault(); aplicar(kk); return; }
    if (ev.key === "Delete" || ev.key === "Backspace") { ev.preventDefault(); aplicar(""); return; }
    const mov = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }[ev.key];
    if (mov && cursor) {
      ev.preventDefault();
      const p = pos(cursor), alvo = em(p.l + mov[0], p.c + mov[1]);
      if (!alvo) return;
      cursor = alvo;
      if (ev.shiftKey) ret(ancora, alvo); else { ancora = alvo; selecionar(alvo); }
      alvo.scrollIntoView({ block: "nearest", inline: "nearest" });
    }
    if (ev.key === "Escape") limpar();
  };
  document.addEventListener("mouseup", soltar);
  document.addEventListener("keydown", tecla);
  let origem = null;
  $$("th.col-func", tabela).forEach((th) => {
    th.addEventListener("dragstart", (ev) => { origem = th; ev.dataTransfer.effectAllowed = "move"; th.classList.add("arrastada"); });
    th.addEventListener("dragend", () => th.classList.remove("arrastada"));
    th.addEventListener("dragover", (ev) => { ev.preventDefault(); th.classList.add("alvo"); });
    th.addEventListener("dragleave", () => th.classList.remove("alvo"));
    th.addEventListener("drop", (ev) => {
      ev.preventDefault(); th.classList.remove("alvo");
      if (!origem || origem === th) return;
      const de = origem.cellIndex, para = th.cellIndex;
      [...tabela.rows].forEach((tr) => { const a = tr.cells[de], b = tr.cells[para]; if (!a || !b) return; if (de < para) b.after(a); else b.before(a); });
      const ids = $$("th.col-func", tabela).map((x) => Number(x.dataset.fid));
      salvarOrdem(ids).then(() => mostrar("✓ Ordem das colunas salva", "ok")).catch(() => mostrar("NÃO SALVO (ordem)", "erro"));
    });
  });
  return () => { document.removeEventListener("mouseup", soltar); document.removeEventListener("keydown", tecla); };
}

// ------------------------------------------------------------- impressão e .ods

function imprimir(m, titulo, modo) {
  const { ce, funcs, linhas } = m;
  const n = Math.max(funcs.length, 1);
  const fonte = modo === "semana" ? 15 : Math.max(5.5, Math.min(9.0, 9.0 - Math.max(0, n - 12) * 0.25));
  const logo = new URL("img/logo-opa.png", location.href).href;
  const corpo = html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>Escala — ${titulo}</title><style>
    @page { size: A4 landscape; margin: 7mm; } * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Calibri, "Segoe UI", Arial, sans-serif; font-size: ${fonte}pt; color: #000; }
    .folha { width: 283mm; height: 194mm; display: flex; flex-direction: column; page-break-inside: avoid; }
    .cab { display: flex; align-items: center; gap: 4mm; margin-bottom: 2mm; } .cab img { height: ${modo === "semana" ? 16 : 11}mm; }
    .cab h1 { margin: 0; font-size: ${modo === "semana" ? 22 : 15}pt; flex: 1; text-align: center; letter-spacing: .5px; }
    table { border-collapse: collapse; width: 100%; table-layout: fixed; }
    th, td { border: 0.6pt solid #000; text-align: center; padding: 0 1px; overflow: hidden; white-space: nowrap; font-weight: 700; }
    thead th { background: ${ce.cor_cabecalho}; font-size: ${fonte * (modo === "semana" ? 0.7 : 0.95)}pt; white-space: normal; line-height: 1.05; padding: 1mm 1px; overflow-wrap: anywhere; }
    th.dia, th.data { width: ${modo === "semana" ? 26 : 17}mm; background: #fff; } thead th.dia, thead th.data { background: ${ce.cor_cabecalho}; }
    tbody tr { height: calc((194mm - ${modo === "semana" ? 62 : 42}mm) / ${linhas.length}); }
    td.fora { background: #3a3a3a; } td.vazia { background: #bfbfbf; } tr.fim-semana th { color: #fff; font-weight: 800; }
    tr.borda-topo > * { border-top: 2pt solid #000; } tr.borda-baixo > * { border-bottom: 2pt solid #000; }
    .rodape { display: flex; justify-content: space-between; align-items: center; margin-top: 2mm; font-size: ${fonte * 0.9}pt; }
    .legenda span { display: inline-block; padding: .5mm 3mm; border: 0.6pt solid #000; margin-right: 1.5mm; font-weight: 700; }
    .assinatura { color: #a0a0a0; font-size: 7pt; text-align: center; margin-top: 1mm; }
    .barra { display: flex; justify-content: flex-end; gap: 8px; align-items: center; margin: 6px 6px 4px; }
    .lembrete { background: #fff8e1; border: 1px solid #c79a00; color: #4e3b00; padding: 4px 10px; border-radius: 6px; font-size: 12px; font-weight: 400; }
    @media print { .barra { display: none; } }</style></head><body>
    <div class="barra"><span class="lembrete">Se as cores não saírem, marque “Gráficos de plano de fundo” na janela de impressão</span>
      <button onclick="window.print()" style="font-size:14px;padding:6px 14px">🖨 Imprimir / salvar PDF</button></div>
    <div class="folha"><div class="cab"><img src="${logo}" alt="OPA"><h1>ESCALA — ${titulo.toUpperCase()}</h1><img src="${logo}" alt="" style="visibility:hidden"></div>
      <table><thead><tr><th class="dia">DIA DA SEMANA</th><th class="data">DATA</th>${funcs.map((f) => cru(html`<th>${f.nome_escala}</th>`))}</tr></thead><tbody>
      ${linhas.map((l) => cru(html`<tr class="${l.tipo_dia ? "fim-semana" : ""} ${l.borda_topo ? "borda-topo" : ""} ${l.borda_baixo ? "borda-baixo" : ""}">
        <th class="dia" ${cru(l.cor_dia ? `style="background:${l.cor_dia}"` : "")}>${l.sigla}</th><th class="data" ${cru(l.cor_dia ? `style="background:${l.cor_dia}"` : "")}>${fmtData(l.data).slice(0, 5)}</th>
        ${l.celulas.map((c) => (c.fora ? cru('<td class="fora"></td>') : !c.texto ? cru('<td class="vazia"></td>') : cru(html`<td style="background:${c.cor};color:${c.cor_texto}">${c.texto}</td>`)))}</tr>`))}
      </tbody></table>
      <div class="rodape"><div class="legenda"><b>LEGENDA:</b> ${Object.values(ce.turnos).map((t) => cru(html`<span style="background:${t.cor};color:${t.cor_texto}">${t.nome}</span>`))}
        <span style="background:#bfbfbf">SEM ESCALA</span><span style="background:${ce.cor_sabado};color:#fff">SÁBADO</span><span style="background:${ce.cor_domingo};color:#fff">DOMINGO/FERIADO</span>
        ${ce.cor_feriado !== ce.cor_domingo ? cru(html`<span style="background:${ce.cor_feriado};color:#fff">FERIADO</span>`) : ""}</div></div>
      <div class="assinatura">Desenvolvido por Guilherme Silva</div></div></body></html>`;
  const w = window.open("", "_blank");
  if (!w) { avisar("O navegador bloqueou a janela de impressão. Permita janelas (pop-ups) para este site.", "erro"); return; }
  w.document.open(); w.document.write(corpo); w.document.close();
}

export function escalaOds(m, titulo) {
  const { ce, funcs, linhas } = m;
  const PRETO = "#3a3a3a", CINZA = "#bfbfbf";
  const pl = new Planilha({ umaPagina: true });
  const t = pl.novaAba("Escala", [2.6, 2.2, ...funcs.map(() => 2.9)]);
  pl.linha(t, [{ v: `ESCALA — ${titulo.toUpperCase()}`, negrito: true, tamanho: "14pt", centro: true, span: 2 + funcs.length }]);
  const cab = ce.cor_cabecalho;
  pl.linha(t, [{ v: "DIA DA SEMANA", fundo: cab, negrito: true, centro: true, quebra: true }, { v: "DATA", fundo: cab, negrito: true, centro: true },
    ...funcs.map((f) => ({ v: f.nome_escala, fundo: cab, negrito: true, centro: true, quebra: true }))]);
  for (const l of linhas) {
    const borda = l.borda_topo && l.borda_baixo ? "ambas" : l.borda_topo ? "topo" : l.borda_baixo ? "baixo" : "";
    const dia = l.cor_dia ? { fundo: l.cor_dia, corTexto: "#FFFFFF" } : {};
    const cel = [{ v: l.sigla, negrito: true, centro: true, ...dia }, { v: dataOdsDe(l.data), centro: true, negrito: !!l.cor_dia, ...dia }];
    for (const c of l.celulas) {
      if (c.fora) cel.push({ v: "", fundo: PRETO });
      else if (!c.texto) cel.push({ v: "", fundo: CINZA });
      else cel.push({ v: c.texto, fundo: c.cor, corTexto: c.cor_texto, negrito: true, centro: true });
    }
    if (borda) cel.forEach((x) => { x.bordaGrossa = borda; });
    pl.linha(t, cel);
  }
  pl.linha(t, []);
  const leg = [{ v: "LEGENDA:", negrito: true }, ...Object.values(ce.turnos).map((tt) => ({ v: tt.nome, fundo: tt.cor, corTexto: tt.cor_texto, negrito: true, centro: true })),
    { v: "sem escala", fundo: CINZA, centro: true }, { v: "SÁBADO", fundo: ce.cor_sabado, corTexto: "#FFFFFF", negrito: true, centro: true },
    { v: "DOMINGO/FERIADO", fundo: ce.cor_domingo, corTexto: "#FFFFFF", negrito: true, centro: true }];
  if (ce.cor_feriado !== ce.cor_domingo) leg.push({ v: "FERIADO", fundo: ce.cor_feriado, corTexto: "#FFFFFF", negrito: true, centro: true });
  pl.linha(t, leg);
  pl.congelar(t, 2, 2);
  return pl.gerar();
}

// ------------------------------------------------------------- importar a grade

rota("escala/importar", "Importar escala", "escala", async (tela, _p, q) => {
  if (!sessao.podeEditar()) { tela.innerHTML = "<h1>Sem acesso</h1><p>Seu perfil (CONSULTA) só permite consultar.</p>"; return; }
  const { ce, cr } = await cfgs();
  const hoje = hojeIso();
  const ano0 = Number(q.ano) || Number(hoje.slice(0, 4)), mes0 = Number(q.mes) || Number(hoje.slice(5, 7));
  const cods = Object.keys(ce.turnos);
  tela.innerHTML = html`<h1>Importar escala</h1>
    <p>Cole a escala: na <b>1ª linha os nomes</b> (separados por <code>;</code> ou TAB), depois <b>uma linha por dia</b>: número do dia e um código por funcionário —
      ${cods.map((c, i) => cru(html`<code>${c}</code>${i < cods.length - 1 ? ", " : ""}`))} ou <code>-</code> (sem escala). Nada é gravado antes de você conferir e confirmar.</p>
    <div id="erros-grade"></div>
    <form class="form-ocorrencia" id="f-grade">
      <div class="linha-campos"><label class="campo">Mês <select name="mes" class="campo-texto">${Array.from({ length: 12 }, (_, i) => cru(html`<option value="${i + 1}" ${cru(i + 1 === mes0 ? "selected" : "")}>${z2(i + 1)}</option>`))}</select></label>
        <label class="campo">Ano <input type="number" name="ano" value="${ano0}" class="campo-texto" min="2020" max="2100"></label></div>
      <label class="campo">Ou envie a planilha da escala (.ods, .xlsx) <input type="file" name="arquivo" accept=".ods,.xlsx,.csv,.txt" class="campo-texto">
        <span class="nota" style="text-align:left">1ª linha: DIA e os nomes; depois uma linha por dia. Ao clicar em Conferir, a grade abaixo é preenchida com a planilha.</span></label>
      <label class="campo">Grade <textarea name="grade" rows="14" class="campo-texto grade-texto" spellcheck="false" placeholder="EMILLY V.;ISABELLE;RAINY&#10;01 F F D&#10;02 D D F&#10;..."></textarea></label>
      <div id="previa-grade"></div>
      <div class="botoes-linha" id="botoes-grade"><button class="botao-pequeno destaque" type="submit">Conferir</button></div>
    </form>`;
  const form = $("#f-grade", tela);
  let estado = null;
  const conferir = async () => {
    $("#erros-grade", tela).innerHTML = "";
    const ano = Number(form.ano.value), mes = Number(form.mes.value);
    const arq = form.arquivo.files[0];
    if (arq) {
      const ext = (arq.name.match(/\.[^.]+$/) || [""])[0].toLowerCase();
      if (![".ods", ".xlsx", ".csv", ".txt"].includes(ext)) { mostrarErros(["Envie a grade em .ods, .xlsx, .csv ou .txt."]); return; }
      let texto;
      try { texto = [".csv", ".txt"].includes(ext) ? (await arq.text()).replace(/^\uFEFF/, "") : esc.textoDeLinhas(lerPlanilha(window.XLSX, await arq.arrayBuffer())[0].linhas); }
      catch { mostrarErros([`Não consegui ler “${arq.name}”. Confira se é a planilha da escala.`]); return; }
      if (!texto.trim()) { mostrarErros([`“${arq.name}” não tem a linha com os nomes e a grade dos dias.`]); return; }
      form.grade.value = texto; form.arquivo.value = "";
    }
    const [ini, fim] = rg.limitesMes(ano, mes);
    const [nomes, grade, erros] = esc.lerGrade(form.grade.value, new Set(cods), ano, mes, Number(fim.slice(8)));
    if (erros.length) { mostrarErros(erros); estado = null; $("#previa-grade", tela).innerHTML = ""; return; }
    const funcionarios = await fd.funcionarios();
    const previa = nomes.map((nome, col) => {
      const sug = esc.sugerirFuncionario(nome, funcionarios);
      const cs = esc.dias(ini, fim).map((d) => grade.get(`${col}|${d}`) || "");
      return { col, nome, sugerido: sug ? sug.id : "novo", siscomsoft: SUGESTAO_SISCOMSOFT[normaliza(nome).replace(/\.+$/, "")] || "",
        trabalhados: cs.filter((c) => ce.trabalho.has(c)).length, folgas: cs.filter((c) => ce.folga.has(c)).length, sem: cs.filter((c) => !c).length };
    });
    estado = { ano, mes, ini, fim, nomes, grade, texto: form.grade.value };
    $("#previa-grade", tela).innerHTML = html`<h2>Confira quem é quem</h2>
      <p class="nota" style="text-align:left">Para cada coluna: escolha o funcionário já cadastrado ou “criar novo”. Os novos entram na empresa abaixo (complete o cadastro depois). O vínculo com o usuário do Siscomsoft só é gravado se você marcar.</p>
      <div class="linha-campos"><label class="campo">Empresa dos novos <select name="empresa" class="campo-texto">${cr.empresas.map((e) => cru(html`<option>${e}</option>`))}</select></label>
        <label class="campo">Setor dos novos <input name="setor" class="campo-texto" list="lista-setores-imp" placeholder="(opcional)"><datalist id="lista-setores-imp">${cr.setores.map((s) => cru(html`<option value="${s}">`))}</datalist></label></div>
      <div class="rolagem"><table class="tabela"><thead><tr><th>Coluna</th><th>Funcionário</th><th>Trabalhados</th><th>Folgas</th><th>Sem escala</th><th>Usuário no Siscomsoft (sugestão)</th></tr></thead><tbody>
      ${previa.map((pv) => cru(html`<tr><td><b>${pv.nome}</b></td><td><select name="col_${pv.col}"><option value="novo" ${cru(pv.sugerido === "novo" ? "selected" : "")}>➕ criar novo “${pv.nome}”</option>
        ${funcionarios.map((f) => cru(html`<option value="${f.id}" ${cru(pv.sugerido === f.id ? "selected" : "")}>${f.nome}${f.apelido ? ` (${f.apelido})` : ""}</option>`))}</select></td>
        <td class="num">${pv.trabalhados}</td><td class="num">${pv.folgas}</td><td class="num">${pv.sem || ""}</td>
        <td>${pv.siscomsoft ? cru(html`<label class="em-linha"><input type="checkbox" name="confirma_siscomsoft_${pv.col}" value="1"> confirmar vínculo com <input class="campo-curto" name="siscomsoft_${pv.col}" value="${pv.siscomsoft}"></label>`) : cru('<span class="nota">—</span>')}</td></tr>`))}
      </tbody></table></div>`;
    $("#botoes-grade", tela).innerHTML = '<button class="botao-pequeno destaque" type="button" id="gravar-grade">Confirmar e gravar a escala</button> <button class="botao-pequeno" type="submit">Conferir de novo</button>';
    $("#gravar-grade", tela).onclick = (e) => acao(e.currentTarget, gravar);
  };
  const mostrarErros = (erros) => { $("#erros-grade", tela).innerHTML = html`<div class="caixa-erro"><b>Corrija a grade:</b><ul>${erros.map((e) => cru(html`<li>${e}</li>`))}</ul></div>`; };
  const gravar = async () => {
    if (!estado || estado.texto !== form.grade.value) { await conferir(); avisar("A grade mudou: confira de novo antes de gravar.", "aviso"); return; }
    const { ano, mes, ini, fim, nomes, grade } = estado;
    const empresa = cr.empresas.includes(form.empresa.value) ? form.empresa.value : cr.empresas[0];
    const idsCol = {};
    let criados = 0, vinculados = 0;
    for (const [col, nome] of nomes.entries()) {
      const escolha = form[`col_${col}`].value;
      let fid;
      if (escolha === "novo") {
        fid = await fd.criarFuncionario({ nome, apelido: nome, funcao: "", turno: "", empresa, setor: form.setor.value.trim(), admissao: null, desligamento: null, usuario_siscomsoft: "" });
        criados++;
      } else {
        fid = Number(escolha);
        if (!(await fd.funcionario(fid))) throw new Error("Funcionário escolhido não existe mais.");
      }
      idsCol[col] = fid;
      const login = form[`siscomsoft_${col}`] ? form[`siscomsoft_${col}`].value.trim() : "";
      if (login && form[`confirma_siscomsoft_${col}`] && form[`confirma_siscomsoft_${col}`].checked) {
        await fd.alterarFuncionario(fid, { usuario_siscomsoft: login.toLowerCase() }); vinculados++;
      }
    }
    const mud = [];
    for (const [col, fid] of Object.entries(idsCol)) for (const d of esc.dias(ini, fim)) mud.push([fid, d, grade.get(`${col}|${d}`) || ""]);
    const n = await definirEscala(mud, "importar");
    await salvarOrdem(Object.keys(idsCol).sort((a, b) => a - b).map((c) => idsCol[c]));
    avisarDepois(`Escala de ${rg.nomeMes(ano, mes)} importada: ${n} célula(s), ${criados} funcionário(s) criado(s), ${vinculados} vínculo(s) com o Siscomsoft confirmado(s).`);
    ir(`escala?ano=${ano}&mes=${mes}`);
  };
  form.onsubmit = (ev) => { ev.preventDefault(); acao($('button[type="submit"]', form), conferir); };
});

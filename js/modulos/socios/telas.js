// Gestão Financeira dos Sócios — telas (porta de web/socios.py, templates/socios/* e static/socios.js).
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import { fmtData, hojeIso, somaDias } from "../../util.js";
import * as rg from "../../rh/regras.js";
import * as r from "../../socios/regras.js";
import * as d from "./dados.js";
import { Planilha, data as dataOds, dinheiro, AZUL, baixar } from "../../ods.js";

const { ENTRADA, SAIDA } = r;
const R = r.reais;
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)).toString();
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const voltarAtual = () => location.hash.replace(/^#\/?/, "");
const voltarSeguro = (u) => (u && u.startsWith("socios") && !u.includes("//") ? u : null);
const anoMes = (q) => {
  const h = hojeIso();
  let ano = parseInt(q.ano, 10), mes = parseInt(q.mes, 10);
  if (!(ano >= 2000 && ano <= 2100 && mes >= 1 && mes <= 12)) { ano = Number(h.slice(0, 4)); mes = Number(h.slice(5, 7)); }
  return [ano, mes];
};
const cls = (v) => (v > 0 ? "pos" : v < 0 ? "neg" : "");
const agoraTxt = () => { const x = new Date(), z = (n) => String(n).padStart(2, "0"); return `${z(x.getDate())}/${z(x.getMonth() + 1)}/${x.getFullYear()} ${z(x.getHours())}:${z(x.getMinutes())}`; };

// ------------------------------------------------------------- submenu, faixas e atalho N

function submenu(ativo, nPendentes = 0) {
  const it = (cam, rot, chave, extra = "") => cru(html`<a href="#/${cam}" class="${ativo === chave ? "ativo" : ""}">${rot}${cru(extra)}</a>`);
  const dinheiroNota = ["mapa", "dia", "ficha", "relatorio", "celula"].includes(ativo);
  return cru(html`<nav class="submenu nao-imprimir">
    ${it("socios", "📅 Mapa do mês", "mapa")}${it("socios/dia", "📌 Dia", "dia")}${it("socios/saldos", "⚖ Saldos e acerto", "saldos")}
    ${it("socios/relatorio", "📊 Relatório do mês", "relatorio")}${it("socios/vales", "🛒 Vales na loja", "vales")}
    ${it("socios/extrato", "🏦 Pendentes do extrato", "pendentes", nPendentes ? `<span class="contador problema">${nPendentes}</span>` : "")}
    ${it("socios/cadastro", "👤 Sócios", "cadastro")}${it("socios/auditoria", "🕑 Auditoria", "auditoria")}
    <a class="botao-lancar" href="#/socios/mov/nova?${qs({ voltar: voltarAtual() })}" id="atalho-lancar" title="Atalho: tecla N">+ Lançar movimentação <kbd>N</kbd></a>
  </nav>
  <p class="nota-contador">ℹ ${r.NOTA_CONTADOR}</p>
  ${dinheiroNota ? cru(html`<p class="faixa-dinheiro">💵 ${r.NOTA_DINHEIRO} <a class="nao-imprimir" href="#/socios/vales">Ver vales na loja ›</a></p>`) : ""}`);
}
/** Tecla N: nova movimentação (fora de campos de texto). Devolve a limpeza. */
function atalhoN() {
  const f = (ev) => {
    const digitando = ev.target.matches && ev.target.matches("input, textarea, select, [contenteditable]");
    if ((ev.key === "n" || ev.key === "N") && !digitando && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !document.querySelector("dialog[open]")) {
      ev.preventDefault();
      ir(`socios/mov/nova?${qs({ voltar: voltarAtual() })}`);
    }
  };
  document.addEventListener("keydown", f);
  return () => document.removeEventListener("keydown", f);
}

// ------------------------------------------------------------- lista de movimentações (_lista_movs)

function listaMovs(movs, cfg, porId, comSaldo = false) {
  if (!movs.length) return cru('<div class="lista-ocs"><p class="nota">Nenhuma movimentação.</p></div>');
  return cru(html`<div class="lista-ocs">${movs.map((m) => {
    const t = cfg.tipo(m.tipo), entra = m.direcao === ENTRADA, so = porId[m.socio_id];
    return cru(html`<div class="oc-cartao mov-${entra ? "entrada" : "saida"}">
      <div class="oc-cab"><span class="mov-valor">${entra ? "+" : "−"} R$ ${R(m.valor)}</span>
        <span class="tipo-chip ${entra ? "chip-entrada" : "chip-saida"}">${entra ? "⬇ Entrada" : "⬆ Saída"} · ${t.nome}</span>
        ${so ? cru(html`<a class="oc-func" href="#/socios/ficha/${so.id}">${so.nome}</a>`) : ""}
        <span class="oc-quando">${fmtData(m.data)}${comSaldo ? cru(html` · saldo <b class="${m.saldo >= 0 ? "pos" : "neg"}">${R(m.saldo)}</b>`) : ""}</span></div>
      <div class="oc-motivo">${m.motivo}</div>
      <div class="oc-rodape"><span class="nota">${m.forma} · ${m.empresa} · ${m.conta} · registrado por ${m.registrado_por} em ${fmtData((m.criado_em || "").slice(0, 10))}
        ${m.extrato_desc ? cru(html`<br>🏦 vinculado ao extrato: ${m.extrato_desc}`) : ""}</span>
        ${m.comprovante ? cru(html`<button type="button" class="botao-pequeno" data-comp="${m.comprovante}">📎 ${m.comprovante_nome || "comprovante"}</button>`) : ""}
        <a class="botao-pequeno" href="#/socios/mov/${m.id}?${qs({ voltar: voltarAtual() })}">Editar</a>
        <button type="button" class="botao-pequeno perigo" data-excluir-mov="${m.id}">Excluir</button></div></div>`);
  })}</div>`);
}
function ligarLista(tela) {
  $$("[data-comp]", tela).forEach((b) => { b.onclick = () => acao(b, () => d.abrirComprovante(b.dataset.comp)); });
  $$("[data-excluir-mov]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    if (!(await confirmar("Excluir esta movimentação? (fica registrada na auditoria)", "Excluir"))) return;
    const m = await d.movimentacao(Number(b.dataset.excluirMov));
    if (!m || !(await d.excluirMov(m.id))) { avisar("Movimentação não encontrada.", "erro"); return; }
    avisarDepois("Movimentação excluída (continua na auditoria)." + (m.extrato_chave ? " O lançamento do extrato voltou para os pendentes." : ""));
    ir(voltarAtual());
  }); });
}

// ------------------------------------------------------------- mapa do mês

rota("socios", "Sócios — mapa do mês", "socios", async (tela, _p, q) => {
  const [ano, mes] = anoMes(q);
  const [ini, fim] = rg.limitesMes(ano, mes);
  const cfg = await d.cfgS();
  const movs = await d.movsDinheiro({ ini, fim });
  const m = r.mapaDoMes(movs);
  const socios = (await d.socios()).filter((s) => s.ativo || m[s.id]);
  const hoje = hojeIso();
  const dias = rg.dias(ini, fim).map((x) => ({ data: x, dia: Number(x.slice(8)), sigla: rg.SIGLA_DIA[rg.diaSemanaPy(x)], domingo: rg.diaSemanaPy(x) === 6, hoje: x === hoje }));
  const porDia = Object.fromEntries(dias.map((x) => [x.data, movs.filter((mv) => mv.data === x.data).reduce((a, mv) => a + r.sinal(mv), 0)]));
  const tot = r.totaisPorSocio(movs, socios);
  const ent = Object.values(tot).reduce((a, t) => a + t.entradas, 0), sai = Object.values(tot).reduce((a, t) => a + t.saidas, 0);
  const [ant, prox] = [rg.mesVizinho(ano, mes, -1), rg.mesVizinho(ano, mes, 1)];
  tela.innerHTML = html`${submenu("mapa")}
    <div class="barra-mes">
      <a class="botao-pequeno" href="#/socios?${qs({ ano: ant[0], mes: ant[1] })}" title="Mês anterior">‹</a>
      <h1 class="titulo-mes">${cap(rg.nomeMes(ano, mes))}</h1>
      <a class="botao-pequeno" href="#/socios?${qs({ ano: prox[0], mes: prox[1] })}" title="Próximo mês">›</a>
      <a class="botao-pequeno" href="#/socios">Mês atual</a>
      <span class="resumo-mes"><span class="pos">⬇ entradas R$ ${R(ent)}</span> · <span class="neg">⬆ saídas R$ ${R(sai)}</span>
        · líquido <b class="${ent - sai >= 0 ? "pos" : "neg"}">R$ ${R(ent - sai)}</b></span></div>
    <div class="rolagem mapa-rolagem"><table class="mapa mapa-socios"><thead><tr><th class="col-nome">Sócio</th>
      ${dias.map((x) => cru(html`<th class="${x.domingo ? "domingo" : ""} ${x.hoje ? "hoje" : ""}"><span class="dia-num">${x.dia}</span><span class="dia-sigla">${x.sigla}</span></th>`))}
      <th class="col-total">Líquido do mês</th></tr></thead><tbody>
      ${socios.map((s) => { const linha = m[s.id] || {}, t = tot[s.id];
        return cru(html`<tr><th class="col-nome"><a href="#/socios/ficha/${s.id}?${qs({ ano, mes })}">${s.nome}</a><small>${r.pct(s.participacao)}${s.ativo ? "" : " · inativo"}</small></th>
          ${dias.map((x) => { const cel = linha[x.data];
            const tit = cel ? `${fmtData(x.data)} — ${s.nome}` + cel.movs.map((mv) => `\n${mv.direcao === ENTRADA ? "⬇ Entrada" : "⬆ Saída"} R$ ${R(mv.valor)} · ${cfg.tipo(mv.tipo).nome}: ${mv.motivo} — por ${mv.registrado_por}`).join("") : "";
            return cru(html`<td class="${cel ? "com-mov" : "vazio"} ${x.domingo ? "domingo" : ""} ${x.hoje ? "hoje" : ""}" ${cel ? cru(html`title="${tit}"`) : ""}>
              <a href="#/socios/celula?${qs({ socio: s.id, data: x.data })}" ${cel ? "" : cru(html`title="Lançar em ${fmtData(x.data)}"`)}>
              ${cel && cel.entradas ? cru(html`<span class="cel-ent">+${r.reaisCompacto(cel.entradas)}</span>`) : ""}${cel && cel.saidas ? cru(html`<span class="cel-sai">−${r.reaisCompacto(cel.saidas)}</span>`) : ""}</a></td>`); })}
          <td class="col-total ${cls(t.liquido)}">${t.qtd ? R(t.liquido) : ""}</td></tr>`); })}
      </tbody><tfoot><tr><th class="col-nome">Saldo do dia</th>
        ${dias.map((x) => { const v = porDia[x.data]; return cru(html`<td class="tot-dia ${cls(v)}">${v ? cru(html`<a href="#/socios/dia?${qs({ data: x.data })}">${v > 0 ? "+" : "−"}${r.reaisCompacto(v)}</a>`) : ""}</td>`); })}
        <td class="col-total ${cls(ent - sai)}">${R(ent - sai)}</td></tr></tfoot></table></div>
    <p class="nota">Verde = sócio colocou dinheiro na empresa (entrada). Vermelho = tirou (saída). Passe o mouse para ver o motivo; clique para ver ou lançar.
      “Líquido” = entradas − saídas (negativo: tirou mais do que colocou).</p>`;
  return atalhoN();
});

rota("socios/celula", "Sócios — célula", "socios", async (tela, _p, q) => {
  const s = await d.socio(parseInt(q.socio, 10) || 0);
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : null;
  if (!s || !dia) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  const movs = await d.movsDinheiro({ ini: dia, fim: dia, socio_id: s.id });
  const [ano, mes] = [Number(dia.slice(0, 4)), Number(dia.slice(5, 7))];
  if (!movs.length) { ir(`socios/mov/nova?${qs({ socio: s.id, data: dia, voltar: `socios?${qs({ ano, mes })}` })}`); return; }
  const cfg = await d.cfgS();
  tela.innerHTML = html`${submenu("celula")}<a class="botao-pequeno" href="#/socios?${qs({ ano, mes })}">← Mapa de ${mes}/${ano}</a>
    <h1>${s.nome} — ${fmtData(dia)}</h1>${listaMovs(movs, cfg, { [s.id]: s })}
    <p><a class="botao-pequeno destaque" href="#/socios/mov/nova?${qs({ socio: s.id, data: dia, voltar: voltarAtual() })}">+ Lançar outra neste dia</a></p>`;
  ligarLista(tela);
  return atalhoN();
});

// ------------------------------------------------------------- dia

rota("socios/dia", "Sócios — dia", "socios", async (tela, _p, q) => {
  const hoje = hojeIso();
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : hoje;
  const cfg = await d.cfgS();
  const movs = await d.movsDinheiro({ ini: dia, fim: dia });
  const socios = await d.socios();
  const tot = r.totaisPorSocio(movs, socios);
  const grupos = socios.filter((s) => tot[s.id].qtd).map((s) => ({ socio: s, movs: movs.filter((m) => m.socio_id === s.id), tot: tot[s.id] }));
  const ent = Object.values(tot).reduce((a, t) => a + t.entradas, 0), sai = Object.values(tot).reduce((a, t) => a + t.saidas, 0), saldo = ent - sai;
  const porId = Object.fromEntries(socios.map((s) => [s.id, s]));
  tela.innerHTML = html`${submenu("dia")}
    <div class="barra-mes">
      <a class="botao-pequeno" href="#/socios/dia?${qs({ data: somaDias(dia, -1) })}" title="Dia anterior">‹</a>
      <h1 class="titulo-mes">${rg.SIGLA_DIA[rg.diaSemanaPy(dia)]}, ${fmtData(dia)}${dia === hoje ? cru(" <small>(hoje)</small>") : ""}</h1>
      <a class="botao-pequeno" href="#/socios/dia?${qs({ data: somaDias(dia, 1) })}" title="Próximo dia">›</a>
      ${dia !== hoje ? cru('<a class="botao-pequeno" href="#/socios/dia">Hoje</a>') : ""}
      <input class="campo-curto" type="date" id="ir-dia" value="${dia}"></div>
    <div class="totais-ficha totais-dia">
      <div class="tot tot-ent"><b>R$ ${R(ent)}</b><span>entraram (sócios → empresa)</span></div>
      <div class="tot tot-sai"><b>R$ ${R(sai)}</b><span>saíram (empresa → sócios)</span></div>
      <div class="tot ${saldo >= 0 ? "tot-ent" : "tot-sai"}"><b>${saldo > 0 ? "+" : saldo < 0 ? "−" : ""} R$ ${R(Math.abs(saldo))}</b><span>saldo do dia (entradas − saídas)</span></div></div>
    ${grupos.length ? grupos.map((g) => cru(html`<section class="grupo-socio"><h2><a href="#/socios/ficha/${g.socio.id}?${qs({ ano: dia.slice(0, 4), mes: Number(dia.slice(5, 7)) })}">${g.socio.nome}</a>
      <small>${g.tot.entradas ? cru(html`<span class="pos">+${R(g.tot.entradas)}</span>`) : ""} ${g.tot.saidas ? cru(html`<span class="neg">−${R(g.tot.saidas)}</span>`) : ""}
        · líquido <b class="${g.tot.liquido >= 0 ? "pos" : "neg"}">${R(g.tot.liquido)}</b></small></h2>${listaMovs(g.movs, cfg, porId)}</section>`))
      : cru('<p class="nota">Nenhuma movimentação de sócio neste dia.</p>')}
    <p><a class="botao-pequeno destaque" href="#/socios/mov/nova?${qs({ data: dia, voltar: voltarAtual() })}">+ Lançar movimentação neste dia</a></p>`;
  $("#ir-dia", tela).onchange = (e) => { if (e.target.value) ir(`socios/dia?${qs({ data: e.target.value })}`); };
  ligarLista(tela);
  return atalhoN();
});

// ------------------------------------------------------------- ficha do sócio

rota("socios/ficha/:id", "Ficha do sócio", "socios", async (tela, p, q) => {
  const s = await d.socio(Number(p.id));
  if (!s) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  const cfg = await d.cfgS();
  const [ano, mes] = anoMes(q);
  let periodo = q.periodo || "mes", ini = null, fim = null;
  if (periodo === "tudo") { /* desde o início */ } else if (periodo === "ano") [ini, fim] = [`${ano}-01-01`, `${ano}-12-31`];
  else { periodo = "mes"; [ini, fim] = rg.limitesMes(ano, mes); }
  const todas = await d.movsDinheiro({ socio_id: s.id });
  const linhas = r.extratoDoSocio(todas);
  const noPeriodo = linhas.filter((l) => (ini === null || l.data >= ini) && (fim === null || l.data <= fim));
  const anteriores = linhas.filter((l) => ini !== null && l.data < ini);
  const saldoAnterior = anteriores.length ? anteriores[anteriores.length - 1].saldo : 0;
  const tot = r.totaisPorSocio(noPeriodo, [s])[s.id], geral = r.totaisPorSocio(todas, [s])[s.id];
  const saldoFinal = noPeriodo.length ? noPeriodo[noPeriodo.length - 1].saldo : saldoAnterior;
  let ant = null, prox = null, titulo = "Desde o início";
  if (periodo === "ano") [ant, prox, titulo] = [[ano - 1, mes], [ano + 1, mes], String(ano)];
  else if (periodo === "mes") [ant, prox, titulo] = [rg.mesVizinho(ano, mes, -1), rg.mesVizinho(ano, mes, 1), rg.nomeMes(ano, mes)];
  const link = (a, m, per) => `#/socios/ficha/${s.id}?${qs({ ano: a, mes: m, periodo: per })}`;
  tela.innerHTML = html`${submenu("ficha")}
    <div class="ficha-cab"><div><h1>${s.nome} <small>${s.nome_completo}</small></h1>
      <p class="ficha-dados">Participação ${r.pct(s.participacao)}${s.participacao_provisoria ? cru(' <span class="selo revisar">PROVISÓRIO</span>') : ""}
        ${s.ativo ? "" : cru(' · <span class="selo falta">inativo</span>')}
        · desde o início: <span class="pos">+${R(geral.entradas)}</span> <span class="neg">−${R(geral.saidas)}</span>
        = <b class="${geral.liquido >= 0 ? "pos" : "neg"}">${R(geral.liquido)}</b></p></div>
      <div class="nao-imprimir"><a class="botao-pequeno destaque" href="#/socios/mov/nova?${qs({ socio: s.id, voltar: voltarAtual() })}">+ Movimentação</a>
        <button class="botao-pequeno" type="button" onclick="window.print()">🖨 Imprimir</button></div></div>
    <div class="barra-mes nao-imprimir">
      ${ant ? cru(html`<a class="botao-pequeno" href="${link(ant[0], ant[1], periodo)}">‹</a>`) : ""}
      <h2 class="titulo-mes">${cap(titulo)}</h2>
      ${prox ? cru(html`<a class="botao-pequeno" href="${link(prox[0], prox[1], periodo)}">›</a>`) : ""}
      ${[["mes", "Mês"], ["ano", "Ano"], ["tudo", "Desde o início"]].map(([pp, rot]) => cru(html`<a class="botao-pequeno ${periodo === pp ? "destaque" : ""}" href="${link(ano, mes, pp)}">${rot}</a>`))}</div>
    <div class="totais-ficha">
      <div class="tot"><b>${R(saldoAnterior)}</b><span>saldo antes do período</span></div>
      <div class="tot tot-ent"><b>+${R(tot.entradas)}</b><span>entradas no período</span></div>
      <div class="tot tot-sai"><b>−${R(tot.saidas)}</b><span>saídas no período</span></div>
      <div class="tot ${saldoFinal >= 0 ? "tot-ent" : "tot-sai"}"><b>${R(saldoFinal)}</b><span>saldo acumulado no fim do período</span></div></div>
    <p class="nota">Saldo = tudo que o sócio colocou na empresa − tudo que tirou, desde o primeiro lançamento. Negativo: tirou mais do que colocou.</p>
    <h2>Extrato do sócio <small class="nota">(mais recente primeiro, com o saldo acumulado após cada lançamento)</small></h2>
    ${listaMovs([...noPeriodo].reverse(), cfg, { [s.id]: s }, true)}`;
  ligarLista(tela);
  return atalhoN();
});

// ------------------------------------------------------------- pendentes do extrato

const MESES_PADRAO = 12;   // para não gastar a cota grátis, olha o último ano (com botão para ver tudo)
rota("socios/extrato", "Pendentes do extrato", "socios", async (tela, _p, q) => {
  const tudo = q.tudo === "1";
  const h = hojeIso();
  const [aD, mD] = rg.mesVizinho(Number(h.slice(0, 4)), Number(h.slice(5, 7)), -(MESES_PADRAO - 1));
  const desde = `${aD}-${String(mD).padStart(2, "0")}`;
  const cfg = await d.cfgS();
  const socios = await d.socios();
  const porId = Object.fromEntries(socios.map((s) => [s.id, s]));
  const desc = await d.descartes();
  const a = r.analisar(socios, await d.chavesVinculadas(), new Set(desc.map((x) => x.extrato_chave)), await d.extratoGuardado(tudo ? null : desde), cfg);
  const vales = await d.valesPendentes();
  const nPend = a.pendentes.length + vales.length;
  const formDescarte = (chave, ph, rot) => cru(html`<form class="em-linha descartar" data-descartar="${chave}">
    <input class="campo-curto" name="justificativa" placeholder="${ph}" required minlength="3" maxlength="200"><button class="botao-pequeno">${rot}</button></form>`);
  const lancar = (p, rot = "Lançar") => cru(html`<a class="botao-pequeno destaque" href="#/socios/mov/nova?${qs({ extrato: p.chave, dia: p.origem === "vale" ? "" : p.data, voltar: "socios/extrato" })}">${rot}</a>`);
  tela.innerHTML = html`${submenu("pendentes", nPend)}<h1>Pendentes do extrato</h1>
    <p class="nota" style="text-align:left">Extratos lidos (os mesmos da conciliação): ${a.arquivos.length} arquivo(s)${a.dias.length ? `, dias de ${fmtData(a.dias[0])} a ${fmtData(a.dias[a.dias.length - 1])}` : ""}.
      A busca procura os “nomes no banco” de cada sócio no histórico e no detalhe de cada lançamento (sem acento e sem maiúsculas).
      ${tudo ? cru(html` <a href="#/socios/extrato">Ver só os últimos ${MESES_PADRAO} meses</a>`) : cru(html` Mostrando desde ${desde.slice(5)}/${desde.slice(0, 4)} — <a href="#/socios/extrato?tudo=1">ver todos os meses</a>.`)}</p>
    <form class="filtros nao-imprimir" id="f-extrato"><label>Ler extrato do Sicoob (.pdf) <input type="file" name="pdfs" accept=".pdf" multiple></label>
      <button class="botao-pequeno" type="submit">Ler e guardar</button>
      <small class="nota">O extrato enviado na Conciliação Bancária já entra aqui sozinho. Dia já lido não é lido de novo.</small></form>
    ${!a.arquivos.length ? cru('<p class="faixa amarela">Nenhum extrato encontrado. Importe os extratos do Sicoob pela Conciliação Bancária (ou aqui em cima).</p>') : ""}
    ${a.sem_nome.map((s) => cru(html`<p class="faixa amarela">⚠ <b>${s.nome}</b> não tem “nome no banco” cadastrado — os lançamentos dele não serão encontrados. <a href="#/socios/cadastro/${s.id}">Cadastrar</a></p>`))}

    <h2>Lançamentos com nome de sócio <span class="contador ${a.pendentes.length ? "problema" : ""}">${a.pendentes.length}</span></h2>
    ${a.pendentes.length ? cru(html`<div class="rolagem"><table class="tabela pendentes"><thead><tr><th>Data</th><th>Histórico</th><th>Detalhe</th><th>Valor</th><th>Sócio provável</th><th>Ação</th></tr></thead><tbody>
      ${a.pendentes.map((p) => cru(html`<tr><td class="nowrap">${fmtData(p.data)}</td><td><b>${p.historico}</b></td><td><small>${p.detalhe}</small></td>
        <td class="num ${p.direcao === ENTRADA ? "pos" : "neg"}">${p.direcao === ENTRADA ? "+" : "−"} ${R(p.valor)}<br><small>${p.direcao === ENTRADA ? "ENTRADA na empresa" : "SAÍDA da empresa"}</small></td>
        <td>${cru(p.socios.map((s) => html`<b>${s.nome}</b>`).join(" ou "))}</td>
        <td class="acoes-pendente">${lancar(p)}${formDescarte(p.chave, "por que não é do sócio?", "Não é do sócio")}</td></tr>`))}</tbody></table></div>`)
      : cru('<p class="nota" style="text-align:left">Nada pendente. ✓</p>')}

    <h2>Vales de sócio (Fechamento de Caixa) <span class="contador ${vales.length ? "problema" : ""}">${vales.length}</span></h2>
    <p class="nota" style="text-align:left">Compras feitas por sócio como “Vale Funcionário” no caixa. Os vales novos entram sozinhos como
      “Consumo na loja (vale)”; aqui ficam só os antigos e os segurados como <b>A CONFERIR</b>.</p>
    ${vales.length ? cru(html`<div class="rolagem"><table class="tabela pendentes"><thead><tr><th>Data</th><th>Sócio</th><th>Como veio no caixa</th><th>Documento</th><th>Valor</th><th>Ação</th></tr></thead><tbody>
      ${vales.map((v) => cru(html`<tr><td class="nowrap">${fmtData(v.data)}</td><td><b>${porId[v.socio_id] ? porId[v.socio_id].nome : "?"}</b></td>
        <td>${v.cliente_nome}<br><small class="nota">caixa ${v.operadora}</small></td><td>${v.documento}</td>
        <td class="num neg">− ${R(v.valor)}${v.a_conferir ? cru(html`<br><span class="selo revisar">A CONFERIR</span><br><small class="nota">${v.a_conferir}</small>`) : ""}</td>
        <td class="acoes-pendente">${lancar({ ...v, origem: "vale" })}${formDescarte(v.chave, "por que não é do sócio?", "Não é do sócio")}
          ${v.a_conferir ? cru(html`<button class="botao-pequeno" type="button" data-liberar="${v.chave}" title="Volta a ser um vale pendente comum">Tirar “a conferir”</button>`)
            : cru(html`<form class="em-linha" data-a-conferir="${v.chave}"><input class="campo-curto" name="nota" placeholder="o que conferir?" required minlength="3" maxlength="200"><button class="botao-pequeno">A conferir</button></form>`)}</td></tr>`))}
      </tbody></table></div>`) : cru('<p class="nota" style="text-align:left">Nenhum.</p>')}

    <h2>Saques sem identificação <span class="contador ${a.saques.length ? "revisar" : ""}">${a.saques.length}</span></h2>
    <p class="nota" style="text-align:left">Saques em espécie sem nome no extrato. Se foi um sócio que sacou, clique em “Vincular a um sócio”.</p>
    ${a.saques.length ? cru(html`<div class="rolagem"><table class="tabela pendentes"><thead><tr><th>Data</th><th>Histórico</th><th>Detalhe</th><th>Valor</th><th>Ação</th></tr></thead><tbody>
      ${a.saques.map((p) => cru(html`<tr><td class="nowrap">${fmtData(p.data)}</td><td><b>${p.historico}</b></td><td><small>${p.detalhe}</small></td><td class="num neg">− ${R(p.valor)}</td>
        <td class="acoes-pendente">${lancar(p, "Vincular a um sócio")}${formDescarte(p.chave, "para que foi o saque?", "Não é de sócio")}</td></tr>`))}</tbody></table></div>`)
      : cru('<p class="nota" style="text-align:left">Nenhum.</p>')}

    <details><summary>Já lançados a partir do extrato <span class="contador">${a.vinculados.length}</span></summary>
      ${a.vinculados.length ? a.vinculados.map((v) => cru(html`<p>✓ ${v.descricao} → <a href="#/socios/mov/${v.mov_id}">movimentação nº ${v.mov_id}</a></p>`)) : cru('<p class="nota">Nenhum.</p>')}</details>
    <details><summary>Marcados como “não é do sócio” <span class="contador">${desc.length}</span></summary>
      ${desc.length ? desc.map((x) => cru(html`<div class="linha-descarte"><span>${x.extrato_desc} — <i>${x.justificativa}</i> <small class="nota">(${x.registrado_por}, ${fmtData(x.criado_em.slice(0, 10))})</small></span>
        <button class="botao-pequeno" type="button" data-desfazer="${x.id}">Desfazer</button></div>`)) : cru('<p class="nota">Nenhum.</p>')}</details>`;

  const todosItens = { ...Object.fromEntries([...a.pendentes, ...a.saques].map((p) => [p.chave, p])), ...Object.fromEntries(vales.map((v) => [v.chave, r.origemDoVale(v, cfg)])) };
  $$("[data-descartar]", tela).forEach((f) => { f.onsubmit = (ev) => { ev.preventDefault(); acao(ev.submitter, async () => {
    const just = f.justificativa.value.trim(), item = todosItens[f.dataset.descartar];
    if (just.length < 3) { avisar("Para marcar “Não é do sócio”, escreva a justificativa (ex.: “homônimo”, “pagamento a fornecedor”).", "erro"); return; }
    try { await d.descartar(item.chave, item.descricao, just); avisarDepois(`Marcado como “não é do sócio”: ${item.descricao}.`); }
    catch (e) { if (e instanceof d.VinculoDuplicado) avisarDepois("Este lançamento já foi vinculado ou descartado antes.", "erro"); else throw e; }
    ir(voltarAtual());
  }); }; });
  $$("[data-a-conferir]", tela).forEach((f) => { f.onsubmit = (ev) => { ev.preventDefault(); acao(ev.submitter, async () => {
    await d.marcarValeAConferir(f.dataset.aConferir, f.nota.value);
    avisarDepois("Vale marcado “A CONFERIR”: fica pendente e não é lançado sozinho."); ir(voltarAtual());
  }); }; });
  $$("[data-liberar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    await d.marcarValeAConferir(b.dataset.liberar, ""); avisarDepois("Marcação “a conferir” retirada."); ir(voltarAtual());
  }); });
  $$("[data-desfazer]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    if (!(await d.desfazerDescarte(Number(b.dataset.desfazer)))) { avisar("Descarte não encontrado.", "erro"); return; }
    avisarDepois("Descarte desfeito: o lançamento voltou para os pendentes."); ir(voltarAtual());
  }); });
  const fe = $("#f-extrato", tela);
  fe.onsubmit = (ev) => { ev.preventDefault(); acao(ev.submitter, async () => {
    const arqs = [...fe.pdfs.files];
    if (!arqs.length) { avisar("Escolha o(s) PDF(s) do extrato.", "erro"); return; }
    const res = await lerExtratosPdf(arqs);
    if (res.erros.length) { res.erros.forEach((e) => avisar(e, "erro")); return; }
    const g = await d.guardarExtrato(res.lancamentos);
    avisarDepois(`Extrato lido: ${g.novos} dia(s) novo(s) guardado(s)` + (g.ja ? `; ${g.ja} dia(s) já estavam guardados (não duplica).` : "."));
    ir(voltarAtual());
  }); };
  return atalhoN();
});

/** Lê PDFs do extrato com o mesmo leitor da conciliação. */
async function lerExtratosPdf(arquivos) {
  const { extrairTexto, lerExtratos, pareceExtrato } = await import("../../conciliacao/extrato.js");
  const { montarConfig } = await import("../../config.js");
  const { banco } = await import("../../banco.js");
  const erros = [], lidos = [];
  for (const f of [...arquivos].sort((a, b) => (a.name < b.name ? -1 : 1))) {
    if (!f.name.toLowerCase().endsWith(".pdf")) { erros.push(`“${f.name}” não é PDF.`); continue; }
    let texto = null;
    try { texto = await extrairTexto(await f.arrayBuffer()); } catch (e) { console.warn(e); }
    if (texto === null || !pareceExtrato(texto.split("\n").slice(0, 80).join("\n"))) {
      erros.push(`“${f.name}” não foi reconhecido como extrato de conta corrente do Sicoob (outro documento, ou PDF escaneado sem texto).`);
      continue;
    }
    lidos.push({ nome: f.name, texto });
  }
  if (erros.length) return { erros, lancamentos: [] };
  let salva = {};
  try { salva = (await banco.obter("config", "geral")) || {}; } catch { /* padrão */ }
  return { erros, lancamentos: lerExtratos(lidos, montarConfig(salva)).lancamentos };
}

// ------------------------------------------------------------- saldos e acerto

rota("socios/saldos", "Saldos e acerto", "socios", async (tela, _p, q) => {
  const [ano, mes] = anoMes(q);
  const [ini, fim] = rg.limitesMes(ano, mes);
  const base = q.base === "mes" ? "mes" : "acumulado";
  const socios = await d.socios();
  const cfg = await d.cfgS();
  const buscar = cfg.vales_no_acerto ? d.movimentacoes : d.movsDinheiro;
  const doMes = await buscar({ ini, fim }), acum = await buscar({ fim });
  const ac = r.acerto(base === "mes" ? doMes : acum, socios);
  const tm = r.totaisPorSocio(doMes, socios), ta = r.totaisPorSocio(acum, socios);
  const provisoria = socios.some((s) => s.participacao && s.participacao_provisoria);
  const [ant, prox] = [rg.mesVizinho(ano, mes, -1), rg.mesVizinho(ano, mes, 1)];
  const sm = { e: 0, s: 0, ea: 0, sa: 0 };
  for (const s of socios) { sm.e += tm[s.id].entradas; sm.s += tm[s.id].saidas; sm.ea += ta[s.id].entradas; sm.sa += ta[s.id].saidas; }
  tela.innerHTML = html`${submenu("saldos")}
    <div class="barra-mes"><a class="botao-pequeno" href="#/socios/saldos?${qs({ ano: ant[0], mes: ant[1], base })}">‹</a>
      <h1 class="titulo-mes">${cap(rg.nomeMes(ano, mes))}</h1>
      <a class="botao-pequeno" href="#/socios/saldos?${qs({ ano: prox[0], mes: prox[1], base })}">›</a>
      <a class="botao-pequeno" href="#/socios/saldos?${qs({ base })}">Mês atual</a></div>
    <p class="faixa-dinheiro">${cfg.vales_no_acerto ? cru("🛒 Os vales da loja (Consumo na loja) <b>ENTRAM</b> nos saldos e no acerto (configuração: vales no acerto = sim).")
      : cru("💵 Somente movimentações em dinheiro: os vales da loja <b>não entram</b> nos saldos nem no acerto (configuração: vales no acerto = não).")}
      <a href="#/socios/vales?${qs({ ano, mes })}">Ver vales na loja ›</a></p>
    <h2>Saldos por sócio</h2>
    <div class="rolagem"><table class="tabela saldos"><thead>
      <tr><th rowspan="2">Sócio</th><th colspan="3">No mês</th><th colspan="3">Acumulado desde o início (até ${fmtData(fim)})</th></tr>
      <tr><th>Entradas</th><th>Saídas</th><th>Líquido</th><th>Entradas</th><th>Saídas</th><th>Líquido</th></tr></thead><tbody>
      ${socios.map((s) => { const m = tm[s.id], a = ta[s.id];
        return cru(html`<tr class="${s.ativo ? "" : "inativo"}"><td><a href="#/socios/ficha/${s.id}?${qs({ ano, mes })}"><b>${s.nome}</b></a></td>
          <td class="num pos">${R(m.entradas)}</td><td class="num neg">${R(m.saidas)}</td><td class="num ${cls(m.liquido)}"><b>${R(m.liquido)}</b></td>
          <td class="num pos">${R(a.entradas)}</td><td class="num neg">${R(a.saidas)}</td><td class="num ${cls(a.liquido)}"><b>${R(a.liquido)}</b></td></tr>`); })}
      </tbody><tfoot><tr class="linha-total"><td>Total</td><td class="num">${R(sm.e)}</td><td class="num">${R(sm.s)}</td><td class="num">${R(sm.e - sm.s)}</td>
        <td class="num">${R(sm.ea)}</td><td class="num">${R(sm.sa)}</td><td class="num">${R(sm.ea - sm.sa)}</td></tr></tfoot></table></div>
    <p class="nota" style="text-align:left">Líquido = entradas − saídas. Negativo: o sócio tirou mais dinheiro da empresa do que colocou.</p>
    <h2>Acerto entre sócios</h2>
    <div class="barra-mes"><a class="botao-pequeno ${base === "acumulado" ? "destaque" : ""}" href="#/socios/saldos?${qs({ ano, mes, base: "acumulado" })}">Acumulado desde o início</a>
      <a class="botao-pequeno ${base === "mes" ? "destaque" : ""}" href="#/socios/saldos?${qs({ ano, mes, base: "mes" })}">Só este mês</a></div>
    ${provisoria ? cru('<p class="faixa amarela">⚠ Há participação marcada como <b>PROVISÓRIA</b> — o acerto abaixo usa esses percentuais. Confirme no cadastro dos sócios.</p>') : ""}
    ${ac.participacao_ok ? "" : cru(html`<p class="faixa amarela">⚠ A soma das participações é ${r.pct(ac.soma_participacao)} (não 100%). O acerto divide pela proporção entre elas.</p>`)}
    <p>Retirada líquida de todos os sócios ${base === "mes" ? "neste mês" : "desde o início"}: <b class="${ac.retirada_total > 0 ? "neg" : "pos"}">R$ ${R(ac.retirada_total)}</b>
      (saídas − entradas). Pela participação, cada um deveria ter retirado a sua parte desse total.</p>
    <div class="rolagem"><table class="tabela acerto"><thead><tr><th>Sócio</th><th>Participação</th><th>Retirada líquida<br><small>(saídas − entradas)</small></th>
      <th>Parte proporcional</th><th>Diferença</th><th>Situação</th></tr></thead><tbody>
      ${ac.linhas.filter((l) => l.socio.participacao || l.qtd).map((l) => cru(html`<tr><td><b>${l.socio.nome}</b></td>
        <td class="num">${r.pct(l.socio.participacao)}${l.socio.participacao_provisoria ? cru(' <small class="selo revisar">provisório</small>') : ""}</td>
        <td class="num">${R(l.retirada_liquida)}</td><td class="num">${R(l.proporcional)}</td>
        <td class="num ${l.diferenca > 0 ? "neg" : l.diferenca < 0 ? "pos" : ""}"><b>${l.diferenca > 0 ? "+" : ""}${R(l.diferenca)}</b></td>
        <td>${l.diferenca > 0 ? cru(html`<span class="selo problema">retirou R$ ${R(l.diferenca)} ACIMA do proporcional</span>`)
          : l.diferenca < 0 ? cru(html`<span class="selo ok">retirou R$ ${R(-l.diferenca)} ABAIXO — tem a receber</span>`) : cru('<span class="selo falta">em dia</span>')}</td></tr>`))}
      </tbody></table></div>
    <p class="nota" style="text-align:left">Exemplo: se no total os sócios retiraram R$ 2.000 e cada um tem 25%, cada um “deveria” ter retirado R$ 500.
      Quem retirou mais está acima (deve aos demais); quem retirou menos está abaixo (tem a receber). A soma das diferenças é sempre zero. ${r.NOTA_CONTADOR}</p>`;
  return atalhoN();
});

// ------------------------------------------------------------- relatório do mês

async function relatorioDe(q) {
  const [ano, mes] = anoMes(q);
  const [ini, fim] = rg.limitesMes(ano, mes);
  const cfg = await d.cfgS();
  const socios = await d.socios();
  return { ano, mes, titulo_mes: rg.nomeMes(ano, mes), socios, cfg, ...r.relatorioDados(await d.movsDinheiro({ ini, fim }), socios, cfg) };
}
const VERDE_TXT = "#1b5e20", VERMELHO_TXT = "#9c0006";
/** Porta de socios_ods.gerar_relatorio_socios. */
export function relatorioOds(dd) {
  const pl = new Planilha();
  const titulo = `Movimentações dos sócios — ${dd.titulo_mes}`;
  const t = pl.novaAba("Por sócio", [5.5, 7.5, 3.0, 2.0, 3.4]);
  pl.linha(t, [{ v: titulo, negrito: true, tamanho: "14pt", span: 5 }]);
  pl.linha(t, [{ v: `Gerado em ${agoraTxt()}. ${r.NOTA_CONTADOR}`, span: 5 }]);
  pl.linha(t, [{ v: r.NOTA_DINHEIRO, negrito: true, span: 5 }]);
  pl.linha(t, []);
  for (const g of dd.grupos) {
    pl.linha(t, [{ v: g.socio.nome, negrito: true, fundo: AZUL, span: 5 }]);
    pl.linha(t, ["Direção", "Tipo", "", "Qtd", "Valor (R$)"].map((h) => ({ v: h, negrito: true })));
    for (const x of g.tipos) {
      const entra = x.direcao === ENTRADA;
      pl.linha(t, [entra ? "Entrada" : "Saída", x.tipo.nome, "", x.qtd, { v: dinheiro(x.valor), corTexto: entra ? VERDE_TXT : VERMELHO_TXT }]);
    }
    pl.linha(t, ["", "Entradas", "", "", { v: dinheiro(g.tot.entradas), negrito: true, corTexto: VERDE_TXT }]);
    pl.linha(t, ["", "Saídas", "", "", { v: dinheiro(g.tot.saidas), negrito: true, corTexto: VERMELHO_TXT }]);
    pl.linha(t, ["", { v: "Líquido (entradas − saídas)", negrito: true }, "", "", { v: dinheiro(g.tot.liquido), negrito: true }]);
    pl.linha(t, []);
  }
  if (!dd.grupos.length) pl.linha(t, ["Nenhuma movimentação no mês."]);
  pl.linha(t, [{ v: "Total do mês", negrito: true, fundo: AZUL }, { v: "Entradas", fundo: AZUL }, { v: "", fundo: AZUL }, { v: "", fundo: AZUL }, { v: dinheiro(dd.entradas), negrito: true, fundo: AZUL }]);
  pl.linha(t, ["", "Saídas", "", "", { v: dinheiro(dd.saidas), negrito: true }]);
  pl.linha(t, ["", "Líquido", "", "", { v: dinheiro(dd.entradas - dd.saidas), negrito: true }]);

  const socios = dd.socios;
  const t2 = pl.novaAba("Por tipo", [3.0, 7.5, 2.0, ...socios.map(() => 3.4), 3.6]);
  const cab = ["Direção", "Tipo", "Qtd", ...socios.map((s) => s.nome), "Total (R$)"];
  const l2 = dd.por_tipo.map((x) => [x.direcao === ENTRADA ? "Entrada" : "Saída", x.tipo.nome, x.qtd,
    ...socios.map((s) => (s.id in x.por_socio ? dinheiro(x.por_socio[s.id]) : null)), dinheiro(x.valor)]);
  pl.tabelaDados(t2, cab, l2.length ? l2 : [["", "Nenhuma movimentação no mês", ...Array(cab.length - 2).fill("")]]);
  pl.congelar(t2, 1, 2);

  const nomes = Object.fromEntries(socios.map((s) => [s.id, s.nome]));
  const t3 = pl.novaAba("Movimentações", [2.6, 4.0, 2.4, 6.0, 3.2, 3.0, 3.2, 3.6, 14.0, 3.2, 8.0]);
  const cab3 = ["Data", "Sócio", "Direção", "Tipo", "Valor (R$)", "Forma", "Empresa", "Conta", "Motivo", "Registrado por", "Vínculo com extrato"];
  const l3 = dd.movs.map((m) => [dataOds(m.data), nomes[m.socio_id] ?? "?", m.direcao === ENTRADA ? "Entrada" : "Saída", dd.cfg.tipo(m.tipo).nome,
    dinheiro(m.direcao === ENTRADA ? m.valor : -m.valor), m.forma, m.empresa, m.conta, m.motivo, m.registrado_por, m.extrato_desc || ""]);
  pl.tabelaDados(t3, cab3, l3.length ? l3 : [[...Array(8).fill(""), "Nenhuma movimentação no mês", "", ""]]);
  pl.congelar(t3, 1, 2);
  return pl.gerar();
}

rota("socios/relatorio", "Relatório dos sócios", "socios", async (tela, _p, q) => {
  const dd = await relatorioDe(q);
  const { ano, mes } = dd;
  const porId = Object.fromEntries(dd.socios.map((s) => [s.id, s]));
  const [ant, prox] = [rg.mesVizinho(ano, mes, -1), rg.mesVizinho(ano, mes, 1)];
  const dir = (x) => (x.direcao === ENTRADA ? "Entrada" : "Saída");
  const val = (x) => cru(html`<td class="num ${x.direcao === ENTRADA ? "pos" : "neg"}">${x.direcao === ENTRADA ? "+" : "−"} ${R(x.valor)}</td>`);
  tela.innerHTML = html`${submenu("relatorio")}
    <div class="barra-mes nao-imprimir"><a class="botao-pequeno" href="#/socios/relatorio?${qs({ ano: ant[0], mes: ant[1] })}">‹</a>
      <h1 class="titulo-mes">${cap(dd.titulo_mes)}</h1>
      <a class="botao-pequeno" href="#/socios/relatorio?${qs({ ano: prox[0], mes: prox[1] })}">›</a>
      <button class="botao-pequeno destaque" type="button" id="ods">⬇ Exportar .ods</button>
      <button class="botao-pequeno" type="button" onclick="window.print()">🖨 Imprimir / PDF</button></div>
    <h1 class="so-impressao">Movimentações dos sócios — ${dd.titulo_mes}</h1><p class="so-impressao">${r.NOTA_CONTADOR}</p>
    <div class="totais-ficha"><div class="tot tot-ent"><b>R$ ${R(dd.entradas)}</b><span>entradas (sócios → empresa)</span></div>
      <div class="tot tot-sai"><b>R$ ${R(dd.saidas)}</b><span>saídas (empresa → sócios)</span></div>
      <div class="tot ${dd.entradas - dd.saidas >= 0 ? "tot-ent" : "tot-sai"}"><b>R$ ${R(dd.entradas - dd.saidas)}</b><span>líquido do mês</span></div></div>
    <h2>Por sócio</h2>
    ${dd.grupos.length ? dd.grupos.map((g) => cru(html`<div class="rolagem bloco-socio"><table class="tabela"><thead><tr><th colspan="4" class="cab-socio">${g.socio.nome}</th></tr>
      <tr><th>Direção</th><th>Tipo</th><th>Qtd</th><th>Valor</th></tr></thead><tbody>
      ${g.tipos.map((x) => cru(html`<tr><td>${dir(x)}</td><td>${x.tipo.nome}</td><td class="num">${x.qtd}</td>${val(x)}</tr>`))}</tbody>
      <tfoot><tr class="linha-total"><td colspan="3">Entradas ${R(g.tot.entradas)} · Saídas ${R(g.tot.saidas)} · Líquido</td>
        <td class="num ${g.tot.liquido >= 0 ? "pos" : "neg"}">${R(g.tot.liquido)}</td></tr></tfoot></table></div>`))
      : cru('<p class="nota" style="text-align:left">Nenhuma movimentação no mês.</p>')}
    <h2>Por tipo</h2>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Direção</th><th>Tipo</th><th>Qtd</th>${dd.socios.map((s) => cru(html`<th>${s.nome}</th>`))}<th>Total</th></tr></thead><tbody>
      ${dd.por_tipo.length ? dd.por_tipo.map((x) => cru(html`<tr><td>${dir(x)}</td><td>${x.tipo.nome}</td><td class="num">${x.qtd}</td>
        ${dd.socios.map((s) => cru(html`<td class="num">${s.id in x.por_socio ? R(x.por_socio[s.id]) : ""}</td>`))}
        <td class="num ${x.direcao === ENTRADA ? "pos" : "neg"}"><b>${R(x.valor)}</b></td></tr>`))
        : cru(html`<tr><td colspan="${4 + dd.socios.length}" class="nota">Nenhuma movimentação.</td></tr>`)}</tbody></table></div>
    <h2>Movimentações do mês, com o motivo</h2>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Data</th><th>Sócio</th><th>Tipo</th><th>Valor</th><th>Forma</th><th>Motivo</th><th>Registrado por</th></tr></thead><tbody>
      ${dd.movs.length ? dd.movs.map((m) => cru(html`<tr><td class="nowrap">${fmtData(m.data)}</td><td>${porId[m.socio_id] ? porId[m.socio_id].nome : "?"}</td><td>${dd.cfg.tipo(m.tipo).nome}</td>
        ${val(m)}<td>${m.forma}</td><td>${m.motivo}${m.extrato_desc ? cru(html`<br><small class="nota">🏦 ${m.extrato_desc}</small>`) : ""}</td><td>${m.registrado_por}</td></tr>`))
        : cru('<tr><td colspan="7" class="nota">Nenhuma movimentação.</td></tr>')}</tbody></table></div>`;
  $("#ods", tela).onclick = (e) => acao(e.currentTarget, async () => baixar(relatorioOds(dd), `socios_${ano}-${String(mes).padStart(2, "0")}.ods`));
  return atalhoN();
});

// ------------------------------------------------------------- vales na loja

async function valesDe(q) {
  const [ano, mes] = anoMes(q);
  const [ini, fim] = rg.limitesMes(ano, mes);
  const socios = await d.socios();
  let socioId = parseInt(q.socio, 10);
  if (!socios.some((s) => s.id === socioId)) socioId = null;
  const movs = (await d.movimentacoes({ ini, fim, socio_id: socioId })).filter((m) => m.tipo === r.TIPO_VALE);
  const pend = Object.fromEntries((await d.pendenciasVale()).map((p) => [p.chave, p]));
  return { ano, mes, titulo_mes: rg.nomeMes(ano, mes), socios, socio_id: socioId, ...r.valesDados(movs, socios, pend),
    socio_nome: (socios.find((s) => s.id === socioId) || {}).nome || "" };
}
/** Porta de socios_ods.gerar_relatorio_vales. */
export function valesOds(dd) {
  const pl = new Planilha();
  const t = pl.novaAba("Vales na loja", [2.8, 2.0, 4.2, 3.0, 3.2, 12.0]);
  pl.linha(t, [{ v: `Consumo na loja (vales) — ${dd.titulo_mes}` + (dd.socio_nome ? ` — ${dd.socio_nome}` : ""), negrito: true, tamanho: "14pt", span: 6 }]);
  pl.linha(t, [{ v: `Gerado em ${agoraTxt()}. Vale funcionário usado pelo sócio no caixa (não é dinheiro). ${r.NOTA_CONTADOR}`, span: 6 }]);
  pl.linha(t, []);
  for (const g of dd.grupos) {
    pl.linha(t, [{ v: g.socio.nome, negrito: true, fundo: AZUL, span: 6 }]);
    pl.linha(t, ["Data", "Hora", "Caixa / operadora", "Cupom (NFC-e)", "Valor (R$)", "Motivo"].map((h) => ({ v: h, negrito: true })));
    for (const i of g.itens) pl.linha(t, [dataOds(i.data), i.hora, i.operadora, i.cupom, dinheiro(i.valor), i.motivo]);
    pl.linha(t, [{ v: `Total de ${g.socio.nome}`, negrito: true, span: 4 }, { v: dinheiro(g.total), negrito: true }, `${g.itens.length} vale(s)`]);
    pl.linha(t, []);
  }
  if (!dd.grupos.length) pl.linha(t, ["Nenhum vale no mês."]);
  pl.linha(t, [{ v: "Total geral", negrito: true, fundo: AZUL, span: 4 }, { v: dinheiro(dd.total), negrito: true, fundo: AZUL }, { v: `${dd.qtd} vale(s)`, fundo: AZUL }]);
  return pl.gerar();
}

rota("socios/vales", "Vales na loja", "socios", async (tela, _p, q) => {
  const dd = await valesDe(q);
  const cfg = await d.cfgS();
  const { ano, mes } = dd;
  const [ant, prox] = [rg.mesVizinho(ano, mes, -1), rg.mesVizinho(ano, mes, 1)];
  const pl = (n) => (n !== 1 ? "s" : "");
  tela.innerHTML = html`${submenu("vales")}
    <div class="barra-mes nao-imprimir"><a class="botao-pequeno" href="#/socios/vales?${qs({ ano: ant[0], mes: ant[1], socio: dd.socio_id })}">‹</a>
      <h1 class="titulo-mes">${cap(dd.titulo_mes)}</h1>
      <a class="botao-pequeno" href="#/socios/vales?${qs({ ano: prox[0], mes: prox[1], socio: dd.socio_id })}">›</a>
      <select id="f-socio"><option value="">Todos os sócios</option>${dd.socios.map((s) => cru(html`<option value="${s.id}" ${cru(s.id === dd.socio_id ? "selected" : "")}>${s.nome}</option>`))}</select>
      <button class="botao-pequeno destaque" type="button" id="ods">⬇ Exportar .ods</button>
      <button class="botao-pequeno" type="button" onclick="window.print()">🖨 Imprimir / PDF</button></div>
    <h1 class="so-impressao">Consumo na loja (vales) — ${dd.titulo_mes}${dd.socio_nome ? ` — ${dd.socio_nome}` : ""}</h1>
    <p class="nota" style="text-align:left">🛒 Vale funcionário usado pelo sócio no caixa da loja. <b>Não é dinheiro</b>: fica fora do
      mapa, do dia, da ficha e do relatório do mês${cfg.vales_no_acerto ? "" : ", e também dos saldos e do acerto entre sócios"}. Os vales do Fechamento de Caixa entram aqui sozinhos.</p>
    <div class="totais-ficha"><div class="tot tot-sai"><b>R$ ${R(dd.total)}</b><span>consumo na loja no mês (${dd.qtd} vale${pl(dd.qtd)})</span></div></div>
    ${dd.grupos.length ? dd.grupos.map((g) => cru(html`<div class="rolagem bloco-socio"><table class="tabela"><thead><tr><th colspan="6" class="cab-socio">${g.socio.nome}</th></tr>
      <tr><th>Data</th><th>Hora</th><th>Caixa / operadora</th><th>Cupom (NFC-e)</th><th>Valor</th><th class="nao-imprimir">Motivo</th></tr></thead><tbody>
      ${g.itens.map((i) => cru(html`<tr><td class="nowrap">${fmtData(i.data)}</td><td>${i.hora}</td><td>${i.operadora || "—"}</td><td>${i.cupom || "—"}</td>
        <td class="num neg">${R(i.valor)}</td><td class="nao-imprimir"><a href="#/socios/mov/${i.mid}?${qs({ voltar: voltarAtual() })}">${i.motivo}</a></td></tr>`))}</tbody>
      <tfoot><tr class="linha-total"><td colspan="4">Total de ${g.socio.nome} (${g.itens.length} vale${pl(g.itens.length)})</td><td class="num neg"><b>${R(g.total)}</b></td><td class="nao-imprimir"></td></tr></tfoot></table></div>`))
      : cru('<p class="nota" style="text-align:left">Nenhum vale de sócio no mês.</p>')}
    ${dd.grupos.length ? cru(html`<table class="tabela"><tfoot><tr class="linha-total"><td>Total geral — ${dd.qtd} vale${pl(dd.qtd)}</td><td class="num neg"><b>R$ ${R(dd.total)}</b></td></tr></tfoot></table>`) : ""}`;
  $("#f-socio", tela).onchange = (e) => ir(`socios/vales?${qs({ ano, mes, socio: e.target.value })}`);
  $("#ods", tela).onclick = (e) => acao(e.currentTarget, async () => baixar(valesOds(dd), `vales_na_loja_${ano}-${String(mes).padStart(2, "0")}.ods`));
  return atalhoN();
});

// ------------------------------------------------------------- cadastro de sócios

function tabelaAuditoria(itens) {
  const fmtV = (o) => (o ? Object.entries(o).map(([k, v]) => `${k}: ${v === null || v === "" ? "—" : v}`).join("; ") : "—");
  return cru(html`<div class="rolagem"><table class="tabela auditoria"><thead><tr><th>Quando</th><th>Quem</th><th>O quê</th><th>Ação</th><th>Antes</th><th>Depois</th></tr></thead><tbody>
    ${itens.map((a) => cru(html`<tr><td class="nowrap">${fmtData(a.em.slice(0, 10))} ${a.em.slice(11, 16)}</td><td>${a.por}</td><td>${a.entidade} #${a.id}</td>
      <td>${a.acao}</td><td><small>${fmtV(a.detalhe && a.detalhe.antes)}</small></td><td><small>${fmtV(a.detalhe && a.detalhe.depois)}</small></td></tr>`))}</tbody></table></div>`);
}

rota("socios/cadastro", "Sócios", "socios", async (tela) => {
  const socios = await d.socios();
  const soma = socios.filter((s) => s.ativo).reduce((a, s) => a + s.participacao, 0);
  tela.innerHTML = html`${submenu("cadastro")}
    <div class="barra-acoes"><h1>Sócios</h1><a class="botao-pequeno destaque" href="#/socios/cadastro/novo">+ Novo sócio</a></div>
    ${soma !== 10000 ? cru(html`<p class="faixa amarela">⚠ A soma das participações dos sócios ativos é <b>${r.pct(soma)}</b> (deveria ser 100%). O acerto entre sócios usa a proporção entre elas.</p>`) : ""}
    <div class="rolagem"><table class="tabela"><thead><tr><th>Sócio</th><th>Nome completo</th><th>Participação</th><th>Nomes no banco (extrato)</th><th>Situação</th><th></th></tr></thead><tbody>
      ${socios.map((s) => { const nb = r.linhas(s.nomes_banco);
        return cru(html`<tr class="${s.ativo ? "" : "inativo"}" data-sid="${s.id}"><td><a href="#/socios/ficha/${s.id}"><b>${s.nome}</b></a></td><td>${s.nome_completo}</td>
          <td class="num">${r.pct(s.participacao)}${s.participacao_provisoria ? cru(' <span class="selo revisar">PROVISÓRIO</span>') : ""}</td>
          <td>${nb.length ? nb.map((n) => cru(html`<div><code>${n}</code></div>`)) : cru('<span class="selo problema">nenhum — o extrato não acha este sócio</span>')}</td>
          <td>${s.ativo ? "Ativo" : "Inativo"}</td><td class="acoes"><a class="botao-pequeno" href="#/socios/cadastro/${s.id}">Editar</a></td></tr>`); })}
      </tbody></table></div>`;
  return atalhoN();
});

async function formSocio(tela, s, novo) {
  const historico = novo ? [] : await d.auditoria("socio", s.id);
  const pctTxt = s.participacao !== null && s.participacao !== undefined ? String(s.participacao / 100).replace(".", ",") : "";
  tela.innerHTML = html`${submenu("cadastro")}<h1>${novo ? "Novo sócio" : s.nome}</h1>
    <form class="form-grade" id="f-socio">
      <label>Nome (curto, aparece nas telas) * <input class="campo-texto" name="nome" value="${s.nome || ""}" required maxlength="40"></label>
      <label class="largo">Nome completo <input class="campo-texto" name="nome_completo" value="${s.nome_completo || ""}" maxlength="120"></label>
      <label>Participação (%) <input class="campo-texto" name="participacao" value="${pctTxt}" inputmode="decimal" placeholder="25"></label>
      <label class="check"><input type="checkbox" name="participacao_provisoria" value="1" ${cru(s.participacao_provisoria ? "checked" : "")}> Participação PROVISÓRIA (ainda não confirmada)</label>
      <label class="check"><input type="checkbox" name="ativo" value="1" ${cru(s.ativo ? "checked" : "")}> Ativo</label>
      <label class="largo">Nomes no banco <small>(um por linha, exatamente como aparece no extrato — ex.: LEONARDO ALVES DA SILVA. A busca ignora acentos e maiúsculas.)</small>
        <textarea class="campo-texto" name="nomes_banco" rows="3">${s.nomes_banco || ""}</textarea></label>
      <div class="largo botoes-linha"><button class="botao-pequeno destaque" type="submit">Salvar</button><a class="botao-pequeno" href="#/socios/cadastro">Cancelar</a></div>
    </form>
    ${historico.length ? cru(html`<h2>Histórico de alterações</h2>${tabelaAuditoria(historico)}`) : ""}`;
  const form = $("#f-socio", tela);
  form.onsubmit = (ev) => { ev.preventDefault(); acao(ev.submitter, async () => {
    const [dd, erros] = r.validarSocio(Object.fromEntries(new FormData(form)));
    if (erros.length) { erros.forEach((e) => avisar(e, "erro")); return; }
    if (novo) { await d.criarSocio(dd); avisarDepois(`Sócio “${dd.nome}” cadastrado.`); }
    else { await d.alterarSocio(s.id, dd); avisarDepois("Cadastro do sócio atualizado."); }
    ir("socios/cadastro");
  }); };
  return atalhoN();
}
rota("socios/cadastro/novo", "Novo sócio", "socios", async (tela) => formSocio(tela, { ativo: true, participacao: 0, participacao_provisoria: true }, true));
rota("socios/cadastro/:id", "Editar sócio", "socios", async (tela, p) => {
  const s = await d.socio(Number(p.id));
  if (!s) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  return formSocio(tela, s, false);
});

// ------------------------------------------------------------- lançar / editar movimentação

async function formMov(tela, m, extrato, q) {
  const cfg = await d.cfgS();
  const socios = await d.socios();
  const historico = m.id ? await d.auditoria("movimentacao", m.id) : [];
  const travado = !!extrato;
  const voltar = q.voltar || "";
  const opc = (lista, atual) => [...lista.map((x) => cru(html`<option ${cru(x === atual ? "selected" : "")}>${x}</option>`)),
    atual && !lista.includes(atual) ? cru(html`<option selected>${atual}</option>`) : ""];
  tela.innerHTML = html`${submenu("mov")}<h1>${m.id ? "Editar movimentação" : "Lançar movimentação"}</h1>
    ${m.teste ? cru('<p class="faixa amarela">🧪 Movimentação marcada como <b>TESTE</b> pelo ADMIN (fora dos saldos).</p>') : ""}
    ${extrato ? cru(html`<div class="faixa extrato-vinculo">${extrato.origem === "vale" ? cru("🧾 <b>Vale de sócio (Fechamento de Caixa):</b>") : cru("🏦 <b>Do extrato:</b>")} ${fmtData(extrato.data)} · ${extrato.historico} ·
      <b>R$ ${R(extrato.valor)}</b> (${extrato.direcao === ENTRADA ? "crédito" : "débito"})${extrato.contraparte ? ` · ${extrato.contraparte}` : ""}
      <br><small>Data, valor e direção vêm ${extrato.origem === "vale" ? "do caixa" : "do banco"}. Confira o tipo e escreva o motivo.</small></div>`)
      : m.extrato_desc ? cru(html`<div class="faixa extrato-vinculo">🏦 Vinculado ao extrato: ${m.extrato_desc}</div>`) : ""}
    <form class="form-ocorrencia" id="form-mov">
      <fieldset class="direcoes"><legend>Direção *</legend>
        <label class="direcao entrada"><input type="radio" name="direcao" value="${ENTRADA}" ${cru(m.direcao === ENTRADA ? "checked" : "")} ${cru(travado && m.direcao !== ENTRADA ? "disabled" : "")}>
          <span>⬇ ENTRADA na empresa<small>sócio colocou dinheiro</small></span></label>
        <label class="direcao saida"><input type="radio" name="direcao" value="${SAIDA}" ${cru(m.direcao === SAIDA ? "checked" : "")} ${cru(travado && m.direcao !== SAIDA ? "disabled" : "")}>
          <span>⬆ SAÍDA da empresa<small>sócio tirou dinheiro</small></span></label></fieldset>
      <div class="linha-campos">
        <label class="campo">Sócio * <select name="socio_id" class="campo-texto" required><option value="">— escolha —</option>
          ${socios.filter((s) => s.ativo || s.id === m.socio_id).map((s) => cru(html`<option value="${s.id}" ${cru(s.id === m.socio_id ? "selected" : "")}>${s.nome}</option>`))}</select></label>
        <label class="campo">Tipo * <select name="tipo" class="campo-texto" required id="mov-tipo"><option value="">— escolha a direção primeiro —</option>
          ${Object.values(cfg.tipos).map((t) => cru(html`<option value="${t.chave}" data-direcao="${t.direcao}" ${cru(t.chave === m.tipo ? "selected" : "")}>${t.nome}</option>`))}</select></label>
        <label class="campo">Data * <input type="date" name="data" class="campo-texto" value="${m.data || ""}" required ${cru(travado ? "readonly" : "")}></label>
        <label class="campo">Valor (R$) * <input type="text" name="valor" class="campo-texto valor-reais" id="mov-valor" value="${m.valor || ""}" required
          inputmode="decimal" placeholder="ex.: 5.000,00" ${cru(travado ? "readonly" : "")} autocomplete="off"><small id="mov-valor-lido" class="valor-lido"></small></label></div>
      <div class="linha-campos">
        <label class="campo">Forma * <select name="forma" class="campo-texto"><option value="">—</option>${opc(cfg.formas, m.forma)}</select></label>
        <label class="campo">Empresa * <select name="empresa" class="campo-texto" required>${opc(cfg.empresas, m.empresa)}</select></label>
        <label class="campo">Conta * <select name="conta" class="campo-texto">${m.tipo === r.TIPO_VALE ? cru('<option value="">—</option>') : ""}${opc(cfg.contas, m.conta)}</select></label></div>
      <label class="campo">Motivo * <small>(para que foi o dinheiro — ex.: “completar o boleto do fornecedor X”)</small>
        <textarea name="motivo" class="campo-texto" rows="3" required minlength="3" maxlength="1000" ${cru(travado ? "autofocus" : "")}>${m.motivo || ""}</textarea></label>
      <label class="campo">Comprovante <small>(opcional — foto ou PDF, até ${cfg.comprovante_max_mb} MB)</small> <input type="file" name="comprovante" accept=".pdf,.jpg,.jpeg,.png,.webp"></label>
      ${m.comprovante ? cru(html`<p class="nota">Comprovante atual: <button type="button" class="botao-pequeno" data-comp="${m.comprovante}">📎 ${m.comprovante_nome || "comprovante"}</button>
        <label class="em-linha"><input type="checkbox" name="remover_comprovante" value="1"> remover</label></p>`) : ""}
      <div class="botoes-linha"><button class="botao-pequeno destaque" type="submit">Salvar</button>
        <a class="botao-pequeno" href="#/${voltarSeguro(voltar) || "socios"}">Cancelar</a></div>
    </form>
    ${historico.length ? cru(html`<h2>Histórico desta movimentação</h2>${tabelaAuditoria(historico)}`) : ""}`;
  const form = $("#form-mov", tela), tipo = $("#mov-tipo", tela);
  const filtrar = () => {
    const sel = $('input[name="direcao"]:checked', form), dir = sel ? sel.value : "";
    for (const o of tipo.options) {
      if (!o.value) { o.textContent = dir ? "— escolha o tipo —" : "— escolha a direção primeiro —"; continue; }
      o.hidden = o.disabled = dir !== "" && o.dataset.direcao !== dir;
    }
    if (tipo.selectedOptions[0] && tipo.selectedOptions[0].disabled) tipo.value = "";
    form.classList.toggle("dir-entrada", dir === ENTRADA);
    form.classList.toggle("dir-saida", dir === SAIDA);
  };
  $$('input[name="direcao"]', form).forEach((x) => x.addEventListener("change", filtrar));
  filtrar();
  const valor = $("#mov-valor", form), lido = $("#mov-valor-lido", form);
  const mostrar = () => {
    if (!valor.value.trim()) { lido.textContent = ""; return; }
    const c = r.lerReaisOuNada(valor.value);
    lido.textContent = c ? "= R$ " + R(c) : "valor não reconhecido (ex.: 5.000,00 ou 5000)";
    lido.className = "valor-lido " + (c ? "lido-ok" : "lido-erro");
  };
  valor.addEventListener("input", mostrar);
  mostrar();
  $$("[data-comp]", tela).forEach((b) => { b.onclick = () => acao(b, () => d.abrirComprovante(b.dataset.comp)); });
  form.onsubmit = (ev) => { ev.preventDefault(); acao(ev.submitter, async () => {
    const fd = new FormData(form);
    const campos = Object.fromEntries([...fd.entries()].filter(([, v]) => typeof v === "string"));
    const existente = m.id ? await d.movimentacao(m.id) : null;
    const so = await d.socio(parseInt(campos.socio_id, 10) || 0);
    let [dd, erros] = r.validarMov(campos, cfg, so, existente);
    if (!existente && extrato) {         // data, valor e direção vêm do banco/caixa — não dá para mudar
      Object.assign(dd, { data: extrato.data, valor: extrato.valor, direcao: extrato.direcao, extrato_chave: extrato.chave, extrato_desc: extrato.descricao });
      erros = erros.filter((e) => !/^(Data|Informe o valor|Valor|O valor)/.test(e));
      const t = cfg.tipos[dd.tipo];
      if (t && t.direcao !== dd.direcao) erros.push(`O tipo “${t.nome}” não combina com o extrato (${r.ROTULO_DIRECAO[dd.direcao].toLowerCase()}).`);
    }
    if (erros.length) { erros.forEach((e) => avisar(e, "erro")); return; }
    const base = { ...(existente || {}), ...dd };
    const arq = fd.get("comprovante");
    if (arq && arq.size) {
      const [cid, cnome, e] = await d.salvarComprovante(arq);
      if (e) { avisar(e.replace(/^Anexo/, "Comprovante"), "erro"); return; }
      Object.assign(base, { comprovante: cid, comprovante_nome: cnome });
    } else if (existente && fd.get("remover_comprovante")) Object.assign(base, { comprovante: null, comprovante_nome: null });
    try {
      if (existente) { await d.alterarMov(existente.id, base); avisarDepois("Movimentação alterada."); }
      else { await d.criarMov(base); avisarDepois(`${r.ROTULO_DIRECAO[base.direcao]} de R$ ${R(base.valor)} lançada.`); }
    } catch (e) {
      if (e instanceof d.VinculoDuplicado) { avisarDepois(e.message, "erro"); ir("socios/extrato"); return; }
      throw e;
    }
    ir(voltarSeguro(voltar) || `socios?${qs({ ano: Number(base.data.slice(0, 4)), mes: Number(base.data.slice(5, 7)) })}`);
  }); };
  return atalhoN();
}

rota("socios/mov/nova", "Lançar movimentação", "socios", async (tela, _p, q) => {
  const cfg = await d.cfgS();
  const m = { data: q.data || hojeIso(), socio_id: parseInt(q.socio, 10) || null, direcao: q.direcao || "",
    empresa: cfg.empresas[0] || "", conta: cfg.contas[0] || "", forma: "" };
  let extrato = null;
  if (q.extrato) {
    extrato = await d.origemPorChave(q.extrato, q.dia || "");
    if (!extrato) { tela.innerHTML = "<h1>Não encontrado</h1><p>O lançamento do extrato não foi encontrado (o extrato foi removido?).</p>"; return; }
    Object.assign(m, { data: extrato.data, valor: R(extrato.valor), direcao: extrato.direcao, forma: extrato.forma_sugerida,
      socio_id: m.socio_id || extrato.socio_id, extrato_chave: extrato.chave,
      tipo: extrato.tipo_sugerido && cfg.tipos[extrato.tipo_sugerido] ? extrato.tipo_sugerido : "" });
    if (m.tipo === r.TIPO_VALE) m.conta = "";
  }
  return formMov(tela, m, extrato, q);
});
rota("socios/mov/:id", "Editar movimentação", "socios", async (tela, p, q) => {
  const m = await d.movimentacao(Number(p.id));
  if (!m) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  return formMov(tela, { ...m, valor: R(m.valor) }, null, q);
});

// ------------------------------------------------------------- auditoria

rota("socios/auditoria", "Auditoria — Sócios", "socios", async (tela) => {
  const itens = await d.auditoria();
  tela.innerHTML = html`${submenu("auditoria")}<h1>Auditoria</h1>
    <p class="nota">Toda criação, edição e exclusão deste módulo, com quem fez, quando e o valor anterior. Valores em centavos (500000 = R$ 5.000,00). Últimos 1.000 registros.</p>
    ${tabelaAuditoria(itens)}`;
  return atalhoN();
});

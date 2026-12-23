// Gestão de Funcionários — telas (porta de web/funcionarios.py e templates/funcionarios/*).
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import { fmtData, hojeIso, somaDias, brl, normaliza } from "../../util.js";
import * as rg from "../../rh/regras.js";
import * as d from "./dados.js";
import { Planilha, data as dataOds, dinheiro, AZUL, VERMELHO, AMARELO, baixar } from "../../ods.js";

const fm = rg.fmtMinutos;
const qs = (o) => new URLSearchParams(Object.entries(o).filter(([, v]) => v !== "" && v !== null && v !== undefined)).toString();
const anoMes = (q) => {
  const h = hojeIso();
  let ano = parseInt(q.ano, 10), mes = parseInt(q.mes, 10);
  if (!(ano >= 2000 && ano <= 2100 && mes >= 1 && mes <= 12)) { ano = Number(h.slice(0, 4)); mes = Number(h.slice(5, 7)); }
  return [ano, mes];
};
const cap = (s) => s.charAt(0).toUpperCase() + s.slice(1);
const chip = (t, extra = "") => cru(html`<span class="tipo-chip" style="background:${t.cor};color:${t.cor_texto}">${t.icone} ${t.nome}${extra}</span>`);
const voltarAtual = () => location.hash.replace(/^#\/?/, "");

// ------------------------------------------------------------- submenu + lançamento rápido (tecla N)

function submenu(ativo) {
  const it = (cam, rot, chave) => cru(html`<a href="#/${cam}" class="${ativo === chave ? "ativo" : ""}">${rot}</a>`);
  return cru(html`<nav class="submenu nao-imprimir">
    ${it("funcionarios", "📅 Mapa do mês", "mapa")}
    ${sessao.temModulo("escala") ? it("escala", "🗓 Escala", "escala") : ""}
    ${it("funcionarios/dia", "📌 Hoje / dia", "dia")}
    ${it("funcionarios/relatorio", "📊 Relatório do mês", "relatorio")}
    ${it("funcionarios/cadastro", "👥 Funcionários", "cadastro")}
    ${["ADMIN", "GESTOR"].includes(sessao.usuario.perfil) ? it("funcionarios/auditoria", "🕑 Auditoria", "auditoria") : ""}
    ${sessao.podeEditar() ? cru('<button type="button" class="botao-lancar" data-abrir-lancamento title="Atalho: tecla N">+ Lançar ocorrência <kbd>N</kbd></button>') : ""}
  </nav>`);
}

/** Liga o lançamento rápido na tela. Devolve a limpeza (tira o atalho N). */
async function ligarLancamento(tela, aoGravar) {
  if (!sessao.podeEditar()) return () => {};
  const cfg = await d.cfgRH();
  const funcs = (await d.funcionarios({ incluirDesligados: false })).map((f) => ({ id: f.id,
    rotulo: f.nome + (f.apelido ? ` (${f.apelido})` : "") + ` — ${f.setor}`, busca: `${f.nome} ${f.apelido}` }));
  const tipos = Object.values(cfg.tipos);
  tela.insertAdjacentHTML("beforeend", html`<dialog id="lancamento-rapido" class="dialogo-rapido">
    <form id="form-rapido" method="dialog">
      <h2>Lançar ocorrência</h2>
      <label class="campo">Funcionário * <input id="rap-func" class="campo-texto" list="rap-lista" autocomplete="off" placeholder="digite parte do nome"></label>
      <datalist id="rap-lista">${funcs.map((f) => cru(html`<option value="${f.rotulo}">`))}</datalist>
      <label class="campo">Tipo * <select id="rap-tipo" class="campo-texto">${tipos.map((t) => cru(html`<option value="${t.chave}" data-medida="${t.medida}">${t.icone} ${t.nome}</option>`))}</select></label>
      <div class="linha-campos">
        <label class="campo">Data <span class="so-periodo">inicial</span> * <input id="rap-inicio" type="date" class="campo-texto"></label>
        <label class="campo so-periodo">Data final <input id="rap-fim" type="date" class="campo-texto"></label>
        <div class="campo so-horas">Quanto tempo * <div class="horas-min"><input id="rap-horas" type="number" min="0" max="24" class="campo-texto" placeholder="0"> h
          <input id="rap-minutos" type="number" min="0" max="59" class="campo-texto" placeholder="00"> min</div></div>
      </div>
      <p class="faixa amarela so-atestado">🔒 <b>LGPD:</b> não escreva doença nem CID.</p>
      <label class="campo">Motivo * <textarea id="rap-motivo" class="campo-texto" rows="2" maxlength="1000"></textarea></label>
      <p id="rap-msg" class="msg" role="status"></p>
      <div class="botoes-linha"><button class="botao-pequeno destaque" type="submit">Salvar (Enter)</button>
        <button class="botao-pequeno" type="button" data-fechar>Fechar (Esc)</button></div>
    </form></dialog>`);
  const dlg = $("#lancamento-rapido", tela), msg = $("#rap-msg", dlg), tipo = $("#rap-tipo", dlg);
  let confirmarConflito = false, mudou = false;
  const mostrar = (t, c = "") => { msg.textContent = t; msg.className = "msg " + c; };
  const ajustar = () => { const op = tipo.options[tipo.selectedIndex]; ajustarCampos(dlg, op.dataset.medida, op.value); };
  const sem = (s) => normaliza(s).toLowerCase();
  const achar = (texto) => {
    const t = sem(texto.trim());
    if (!t) return null;
    const exato = funcs.filter((f) => sem(f.rotulo) === t);
    if (exato.length) return exato[0];
    const parte = funcs.filter((f) => sem(f.busca).includes(t));
    return parte.length === 1 ? parte[0] : null;
  };
  const abrir = () => {
    if (dlg.open) return;
    if (!$("#rap-inicio", dlg).value) $("#rap-inicio", dlg).value = hojeIso();
    confirmarConflito = false; mostrar(""); ajustar();
    dlg.showModal(); $("#rap-func", dlg).focus();
  };
  $$("[data-abrir-lancamento]", tela).forEach((b) => { b.onclick = abrir; });
  $("[data-fechar]", dlg).onclick = () => dlg.close();
  dlg.addEventListener("close", () => { if (mudou) { mudou = false; aoGravar(); } });
  tipo.onchange = () => { confirmarConflito = false; ajustar(); };
  ["#rap-func", "#rap-inicio", "#rap-fim", "#rap-horas", "#rap-minutos"].forEach((s) => $(s, dlg).addEventListener("input", () => { confirmarConflito = false; }));
  const tecla = (ev) => {
    const digitando = ev.target.matches && ev.target.matches("input, textarea, select, [contenteditable]");
    if ((ev.key === "n" || ev.key === "N") && !digitando && !ev.ctrlKey && !ev.altKey && !ev.metaKey && !document.querySelector("dialog[open]")) { ev.preventDefault(); abrir(); }
  };
  document.addEventListener("keydown", tecla);
  $("#form-rapido", dlg).onsubmit = async (ev) => {
    ev.preventDefault();
    const f = achar($("#rap-func", dlg).value);
    if (!f) { mostrar("Escolha o funcionário na lista (digite parte do nome e selecione).", "erro"); $("#rap-func", dlg).focus(); return; }
    const fonte = { funcionario_id: f.id, tipo: tipo.value, inicio: $("#rap-inicio", dlg).value, fim: $("#rap-fim", dlg).value,
      horas: $("#rap-horas", dlg).value || 0, minutos: $("#rap-minutos", dlg).value || 0, motivo: $("#rap-motivo", dlg).value };
    try {
      const [dd, erros] = await d.validarOcorrencia(fonte, cfg);
      if (erros.length) { mostrar(erros.join(" "), "erro"); return; }
      const conf = await d.conflitosDe(dd, cfg);
      if (conf.length && !confirmarConflito) { confirmarConflito = true; mostrar("⚠ " + conf.join(" ") + " — tecle Enter de novo para salvar mesmo assim.", "aviso"); return; }
      await d.criarOcorrencia({ ...dd, anexo: null, anexo_nome: null });
      mudou = true; confirmarConflito = false;
      mostrar(`✓ Gravado: ${cfg.tipo(dd.tipo).nome} — ${f.rotulo.split(" — ")[0]} em ${fmtData(dd.inicio)}. Pode lançar o próximo (Esc fecha).`, "ok");
      ["#rap-func", "#rap-motivo", "#rap-horas", "#rap-minutos", "#rap-fim"].forEach((s) => { $(s, dlg).value = ""; });
      $("#rap-func", dlg).focus();
    } catch (e) { mostrar("Não foi possível salvar: " + e.message, "erro"); }
  };
  return () => document.removeEventListener("keydown", tecla);
}
function ajustarCampos(raiz, medida, chave) {
  $$(".so-periodo", raiz).forEach((e) => { e.hidden = medida !== "periodo"; });
  $$(".so-horas", raiz).forEach((e) => { e.hidden = medida !== "horas"; });
  $$(".so-atestado", raiz).forEach((e) => { e.hidden = chave !== "atestado"; });
}

// ------------------------------------------------------------- filtros (empresa/setor/tipo)

async function setoresDe(cfg) {
  return [...new Set([...(await d.funcionarios()).map((f) => f.setor).filter(Boolean), ...cfg.setores])].sort();
}
function filtros(cfg, setores, q, { comTipo = false } = {}) {
  return cru(html`<form class="filtros em-linha" data-filtros>
    <label>Empresa <select name="empresa"><option value="">todas</option>${cfg.empresas.map((e) => cru(html`<option ${cru(e === q.empresa ? "selected" : "")}>${e}</option>`))}</select></label>
    <label>Setor <select name="setor"><option value="">todos</option>${setores.map((s) => cru(html`<option ${cru(s === q.setor ? "selected" : "")}>${s}</option>`))}</select></label>
    ${comTipo ? cru(html`<label>Tipo <select name="tipo"><option value="">todos</option>${Object.values(cfg.tipos).map((t) => cru(html`<option value="${t.chave}" ${cru(t.chave === q.tipo ? "selected" : "")}>${t.nome}</option>`))}</select></label>`) : ""}
  </form>`);
}
function ligarFiltros(tela, base, q) {
  const f = $("[data-filtros]", tela);
  if (f) $$("select", f).forEach((s) => { s.onchange = () => ir(`${base}?${qs({ ...q, [s.name]: s.value })}`); });
}

// ------------------------------------------------------------- mapa do mês

rota("funcionarios", "Funcionários — mapa do mês", "funcionarios", async (tela, _p, q) => {
  const cfg = await d.cfgRH();
  const [ano, mes] = anoMes(q);
  const [ini, fim] = rg.limitesMes(ano, mes);
  const empresa = q.empresa || "", setor = q.setor || "", tipo = q.tipo || "";
  let funcs = await d.funcionarios({ ativosEm: [ini, fim], empresa, setor });
  const ocs = await d.ocorrencias(ini, fim, { tipo });
  const m = rg.mapaDoMes(ocs, ano, mes);
  if (tipo) funcs = funcs.filter((f) => m[f.id]);
  const hoje = hojeIso();
  const dias = rg.dias(ini, fim).map((x) => ({ data: x, dia: Number(x.slice(8)), sigla: rg.SIGLA_DIA[rg.diaSemanaPy(x)],
    domingo: rg.diaSemanaPy(x) === 6, feriado: cfg.feriadosNome[x] || "", hoje: x === hoje }));
  const ant = rg.mesVizinho(ano, mes, -1), prox = rg.mesVizinho(ano, mes, 1);
  const base = { empresa, setor, tipo };
  const setores = await setoresDe(cfg);
  const pe = sessao.podeEditar();
  tela.innerHTML = html`${submenu("mapa")}
    <div class="barra-mes">
      <a class="botao-pequeno" href="#/funcionarios?${qs({ ...base, ano: ant[0], mes: ant[1] })}" title="Mês anterior">‹</a>
      <h1 class="titulo-mes">${cap(rg.nomeMes(ano, mes))}</h1>
      <a class="botao-pequeno" href="#/funcionarios?${qs({ ...base, ano: prox[0], mes: prox[1] })}" title="Próximo mês">›</a>
      <a class="botao-pequeno" href="#/funcionarios?${qs(base)}">Mês atual</a>
      ${filtros(cfg, setores, q, { comTipo: true })}
    </div>
    ${funcs.length ? cru(html`<div class="rolagem mapa-rolagem"><table class="mapa"><thead><tr><th class="col-nome">Funcionário</th>
      ${dias.map((x) => cru(html`<th class="${x.domingo ? "domingo" : ""} ${x.feriado ? "feriado" : ""} ${x.hoje ? "hoje" : ""}" title="${x.feriado}"><span class="dia-num">${x.dia}</span><span class="dia-sigla">${x.sigla}</span></th>`))}
      <th class="col-total" title="Ocorrências no mês">Σ</th></tr></thead><tbody>
      ${funcs.map((f) => {
        const linha = m[f.id] || {};
        let total = 0;
        const cels = dias.map((x) => {
          const o = linha[x.data] || [];
          const cl = `${x.domingo ? "domingo" : ""} ${x.feriado ? "feriado" : ""}`;
          const link = `#/funcionarios/celula?${qs({ func: f.id, data: x.data })}`;
          if (!rg.ativoNoDia(f, x.data)) return cru('<td class="fora" title="Fora do período na empresa"></td>');
          if (o.length) {
            const t = cfg.tipo(o[0].tipo);
            total += o.length;
            const tit = `${fmtData(x.data)} — ${f.nome}` + o.map((oc) => `\n${cfg.tipo(oc.tipo).icone} ${cfg.tipo(oc.tipo).nome}${oc.minutos ? ` (${fm(oc.minutos)})` : ""}: ${oc.motivo} — por ${oc.registrado_por}`).join("");
            return cru(html`<td class="com-oc ${cl}" style="background:${t.cor};color:${t.cor_texto}" title="${tit}"><a href="${link}">${t.icone}${o.length > 1 ? cru(html`<sup>${o.length}</sup>`) : ""}</a></td>`);
          }
          return cru(html`<td class="vazio ${cl} ${x.hoje ? "hoje" : ""}">${pe ? cru(html`<a href="${link}" title="Lançar em ${fmtData(x.data)}"></a>`) : ""}</td>`);
        });
        return cru(html`<tr><th class="col-nome"><a href="#/funcionarios/ficha/${f.id}?${qs({ ano, mes })}">${f.apelido || f.nome.split(" ")[0]}</a>
          <small>${f.nome} · ${f.setor}${f.desligamento ? cru(html` · <b>desligado ${fmtData(f.desligamento)}</b>`) : ""}</small></th>${cels}<td class="col-total">${total || ""}</td></tr>`);
      })}</tbody></table></div>
      <p class="nota">${funcs.length} funcionário(s) · ${ocs.length} ocorrência(s) no mês. Passe o mouse numa célula para ver o motivo; clique para ver/editar${pe ? " ou lançar" : ""}. Domingos e feriados em cinza; dias fora do período na empresa, riscados.</p>`)
    : cru(html`<p class="nota">Nenhum funcionário ${empresa || setor || tipo ? "com esse filtro" : "ativo neste mês"}.
        ${pe && !(empresa || setor || tipo) ? cru('<a href="#/funcionarios/cadastro/novo">Cadastre os funcionários</a>.') : ""}</p>`)}
    <div class="legenda-tipos">${Object.values(cfg.tipos).map((t) => cru(html`<a class="tipo-chip" style="background:${t.cor};color:${t.cor_texto}" href="#/funcionarios?${qs({ ano, mes, empresa, setor, tipo: t.chave })}">${t.icone} ${t.nome}</a>`))}</div>`;
  ligarFiltros(tela, "funcionarios", { ano, mes, empresa, setor, tipo });
  return ligarLancamento(tela, () => ir(voltarAtual()));
});

// ------------------------------------------------------------- lista de ocorrências (cartões)

function listaOcs(ocs, cfg, porId = null) {
  if (!ocs.length) return cru('<div class="lista-ocs"><p class="nota">Nenhuma ocorrência.</p></div>');
  const pe = sessao.podeEditar(), volta = encodeURIComponent(voltarAtual());
  return cru(html`<div class="lista-ocs">${ocs.map((o) => {
    const t = cfg.tipo(o.tipo), fu = porId && porId[o.funcionario_id];
    return cru(html`<div class="oc-cartao" style="border-left-color:${t.cor}">
      <div class="oc-cab">${chip(t)}
        ${fu ? cru(html`<a class="oc-func" href="#/funcionarios/ficha/${fu.id}">${fu.nome}</a> <small class="nota">${fu.setor} · ${fu.empresa}</small>`) : ""}
        <span class="oc-quando">${fmtData(o.inicio)}${o.fim !== o.inicio ? " a " + fmtData(o.fim) : ""}${o.minutos ? cru(html` · <b>${fm(o.minutos)}</b>`) : ""}</span></div>
      <div class="oc-motivo">${o.motivo}</div>
      <div class="oc-rodape"><span class="nota">registrado por ${o.registrado_por} em ${fmtData(o.criado_em.slice(0, 10))}${o.atualizado_em !== o.criado_em ? " · alterado em " + fmtData(o.atualizado_em.slice(0, 10)) : ""}</span>
        ${o.anexo ? cru(html`<button class="botao-pequeno" type="button" data-anexo="${o.anexo}">📎 ${o.anexo_nome || "anexo"}</button>`) : ""}
        ${pe ? cru(html`<a class="botao-pequeno" href="#/funcionarios/ocorrencia/${o.id}?voltar=${volta}">Editar</a>
          <button class="botao-pequeno perigo" type="button" data-excluir-oc="${o.id}">Excluir</button>`) : ""}</div>
    </div>`);
  })}</div>`);
}
function ligarLista(tela, recarregar) {
  $$("[data-anexo]", tela).forEach((b) => { b.onclick = () => acao(b, () => d.abrirAnexo(b.dataset.anexo)); });
  $$("[data-excluir-oc]", tela).forEach((b) => {
    b.onclick = async () => {
      if (!(await confirmar("Excluir esta ocorrência? (fica registrada na auditoria)", "Excluir"))) return;
      await acao(b, async () => { await d.excluirOcorrencia(Number(b.dataset.excluirOc)); avisarDepois("Ocorrência excluída (continua na auditoria)."); recarregar(); });
    };
  });
}

// ------------------------------------------------------------- célula do mapa

rota("funcionarios/celula", "Ocorrências do dia", "funcionarios", async (tela, _p, q) => {
  const f = q.func ? await d.funcionario(Number(q.func)) : null;
  if (!f || !/^\d{4}-\d{2}-\d{2}$/.test(q.data || "")) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  const ocs = await d.ocorrencias(q.data, q.data, { funcionario_id: f.id });
  if (!ocs.length && sessao.podeEditar()) { ir(`funcionarios/ocorrencia/nova?${qs({ func: f.id, data: q.data, voltar: `funcionarios?ano=${q.data.slice(0, 4)}&mes=${Number(q.data.slice(5, 7))}` })}`); return; }
  const cfg = await d.cfgRH();
  const fer = cfg.feriadosNome[q.data];
  tela.innerHTML = html`${submenu("mapa")}<h1>${f.nome} — ${rg.SIGLA_DIA[rg.diaSemanaPy(q.data)]}, ${fmtData(q.data)}</h1>
    ${fer ? cru(html`<p class="faixa amarela">Feriado: ${fer}</p>`) : ""}
    ${listaOcs(ocs, cfg)}
    <p>${sessao.podeEditar() ? cru(html`<a class="botao-pequeno destaque" href="#/funcionarios/ocorrencia/nova?${qs({ func: f.id, data: q.data, voltar: voltarAtual() })}">+ Lançar outra ocorrência neste dia</a> `) : ""}
      <a class="botao-pequeno" href="#/funcionarios?${qs({ ano: q.data.slice(0, 4), mes: Number(q.data.slice(5, 7)) })}">Voltar ao mapa</a></p>`;
  ligarLista(tela, () => ir(voltarAtual()));
});

// ------------------------------------------------------------- formulário de ocorrência

async function formOcorrencia(tela, oc, q) {
  const cfg = await d.cfgRH();
  if (!sessao.podeEditar()) { tela.innerHTML = '<h1>Sem acesso</h1><p>Seu perfil (CONSULTA) só permite consultar.</p>'; return; }
  let funcs = await d.funcionarios({ incluirDesligados: false });
  if (oc.funcionario_id && !funcs.some((f) => f.id === oc.funcionario_id)) { const ex = await d.funcionario(oc.funcionario_id); if (ex) funcs.push(ex); }
  const historico = oc.id ? await d.auditoria("ocorrencia", oc.id) : [];
  const voltar = q.voltar || "";
  const destino = (ini) => voltar || `funcionarios?ano=${ini.slice(0, 4)}&mes=${Number(ini.slice(5, 7))}`;
  tela.innerHTML = html`${submenu("")}<h1>${oc.id ? "Editar ocorrência" : "Lançar ocorrência"}</h1>
    ${oc.teste ? cru('<div class="faixa-teste">DADO DE TESTE — marcado pelo administrador</div>') : ""}
    <div id="conflitos"></div>
    <form class="form-ocorrencia" id="form-ocorrencia">
      <label class="campo">Funcionário * <select name="funcionario_id" class="campo-texto" required>
        <option value="">— escolha (digite as primeiras letras) —</option>
        ${funcs.map((f) => cru(html`<option value="${f.id}" ${cru(f.id === oc.funcionario_id ? "selected" : "")}>${f.nome}${f.apelido ? ` (${f.apelido})` : ""} — ${f.setor}</option>`))}</select></label>
      <fieldset class="tipos-escolha"><legend>Tipo *</legend>
        ${Object.values(cfg.tipos).map((t) => cru(html`<label class="tipo-opcao" style="--cor:${t.cor};--cor-texto:${t.cor_texto}">
          <input type="radio" name="tipo" value="${t.chave}" data-medida="${t.medida}" required ${cru(t.chave === oc.tipo ? "checked" : "")}><span>${t.icone} ${t.nome}</span></label>`))}
      </fieldset>
      <div class="linha-campos">
        <label class="campo">Data <span class="so-periodo">inicial</span> * <input type="date" name="inicio" class="campo-texto" value="${oc.inicio || ""}" required></label>
        <label class="campo so-periodo">Data final <input type="date" name="fim" class="campo-texto" value="${oc.fim || ""}"></label>
        <div class="campo so-horas">Quanto tempo * <div class="horas-min">
          <input type="number" name="horas" min="0" max="24" class="campo-texto" value="${oc.minutos ? Math.floor(oc.minutos / 60) : ""}" placeholder="0"> h
          <input type="number" name="minutos" min="0" max="59" class="campo-texto" value="${oc.minutos ? oc.minutos % 60 : ""}" placeholder="00"> min</div></div>
      </div>
      <p class="faixa amarela so-atestado">🔒 <b>LGPD:</b> não escreva doença nem CID. Informe só o período e um motivo genérico
        (ex.: “atestado médico entregue pela funcionária”). Se quiser, anexe a foto/PDF do atestado.</p>
      <label class="campo">Motivo * <small>(o que aconteceu — é isto que explica o ponto no fim do mês)</small>
        <textarea name="motivo" class="campo-texto" rows="3" required minlength="3" maxlength="1000">${oc.motivo || ""}</textarea></label>
      <label class="campo">Anexo <small>(opcional — foto ou PDF, até ${cfg.anexo_max_mb} MB)</small> <input type="file" name="anexo" accept=".pdf,.jpg,.jpeg,.png,.webp"></label>
      ${oc.anexo ? cru(html`<p class="nota">Anexo atual: <button type="button" class="botao-pequeno" data-anexo="${oc.anexo}">📎 ${oc.anexo_nome || "anexo"}</button>
        <label class="em-linha"><input type="checkbox" name="remover_anexo" value="1"> remover</label></p>`) : ""}
      <div class="botoes-linha" id="botoes-oc"><button class="botao-pequeno destaque" type="submit">Salvar</button>
        <a class="botao-pequeno" href="#/${voltar || "funcionarios"}">Cancelar</a></div>
    </form>
    ${historico.length ? cru(html`<h2>Histórico desta ocorrência</h2>${tabelaAuditoria(historico)}`) : ""}`;
  const form = $("#form-ocorrencia", tela);
  const atualizar = () => { const r = $('input[name="tipo"]:checked', form); ajustarCampos(form, r ? r.dataset.medida : "", r ? r.value : ""); };
  $$('input[name="tipo"]', form).forEach((r) => r.addEventListener("change", atualizar));
  atualizar();
  $$("[data-anexo]", tela).forEach((b) => { b.onclick = () => acao(b, () => d.abrirAnexo(b.dataset.anexo)); });
  let anexoPendente = null, confirmarConflito = false;
  form.addEventListener("input", () => { if (confirmarConflito) { confirmarConflito = false; $("#conflitos", tela).innerHTML = ""; } });
  form.onsubmit = (ev) => { ev.preventDefault(); acao($('button[type="submit"]', form), async () => {
    const fd = Object.fromEntries(new FormData(form));
    const [dd, erros] = await d.validarOcorrencia(fd, cfg);
    const arq = form.anexo.files[0];
    if (arq && !anexoPendente) {
      const [id, nome, erro] = await d.salvarAnexo(arq, cfg.anexo_max_mb);
      if (erro) erros.push(erro); else if (id) anexoPendente = [id, nome];
    }
    if (erros.length) { erros.forEach((e) => avisar(e, "erro")); return; }
    const conf = await d.conflitosDe(dd, cfg, oc.id || null);
    if (conf.length && !confirmarConflito) {
      confirmarConflito = true;
      $("#conflitos", tela).innerHTML = html`<div class="caixa-erro conflito" role="alert"><b>⚠ Atenção: conflito no mesmo dia</b>
        <ul>${conf.map((c) => cru(html`<li>${c}</li>`))}</ul>Confira se está certo. Se estiver, clique em <b>“Salvar”</b> de novo para salvar mesmo assim.</div>`;
      window.scrollTo(0, 0);
      return;
    }
    let anexo = oc.anexo || null, anexoNome = oc.anexo_nome || null;
    if (anexoPendente) [anexo, anexoNome] = anexoPendente;
    else if (oc.id && fd.remover_anexo) [anexo, anexoNome] = [null, null];
    const dados = { ...dd, anexo, anexo_nome: anexoNome };
    if (oc.id) { await d.alterarOcorrencia(oc.id, dados); avisarDepois("Ocorrência alterada."); }
    else { await d.criarOcorrencia(dados); avisarDepois(`${cfg.tipo(dd.tipo).nome} lançado(a).`); }
    ir(destino(dd.inicio));
  }); };
}
rota("funcionarios/ocorrencia/nova", "Lançar ocorrência", "funcionarios", async (tela, _p, q) => {
  const inicio = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : hojeIso();
  await formOcorrencia(tela, { funcionario_id: q.func ? Number(q.func) : null, inicio, fim: inicio, tipo: q.tipo || "" }, q);
});
rota("funcionarios/ocorrencia/:id", "Editar ocorrência", "funcionarios", async (tela, p, q) => {
  const oc = await d.ocorrencia(Number(p.id));
  if (!oc) { tela.innerHTML = "<h1>Não encontrado</h1><p>Essa ocorrência não existe ou foi excluída.</p>"; return; }
  await formOcorrencia(tela, oc, q);
});

// ------------------------------------------------------------- dia

rota("funcionarios/dia", "Ocorrências do dia", "funcionarios", async (tela, _p, q) => {
  const cfg = await d.cfgRH();
  const hoje = hojeIso();
  const dia = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : hoje;
  const ocs = await d.ocorrencias(dia, dia);
  const ativos = await d.funcionarios({ ativosEm: [dia, dia] });
  const porId = Object.fromEntries((await d.funcionarios()).map((f) => [f.id, f]));
  const ordem = Object.keys(cfg.tipos);
  ocs.sort((a, b) => ((ordem.indexOf(a.tipo) + 1 || 99) - (ordem.indexOf(b.tipo) + 1 || 99)) || (porId[a.funcionario_id].nome < porId[b.funcionario_id].nome ? -1 : 1));
  const nCom = new Set(ocs.map((o) => o.funcionario_id)).size;
  const fer = cfg.feriadosNome[dia];
  tela.innerHTML = html`${submenu("dia")}
    <div class="barra-mes">
      <a class="botao-pequeno" href="#/funcionarios/dia?data=${somaDias(dia, -1)}" title="Dia anterior">‹</a>
      <h1 class="titulo-mes">${rg.SIGLA_DIA[rg.diaSemanaPy(dia)]}, ${fmtData(dia)}${dia === hoje ? cru(" <small>(hoje)</small>") : ""}</h1>
      <a class="botao-pequeno" href="#/funcionarios/dia?data=${somaDias(dia, 1)}" title="Próximo dia">›</a>
      ${dia !== hoje ? cru('<a class="botao-pequeno" href="#/funcionarios/dia">Hoje</a>') : ""}
      <input class="campo-curto" type="date" id="escolher-dia" value="${dia}">
    </div>
    ${fer ? cru(html`<p class="faixa amarela">Feriado: ${fer}</p>`) : ""}
    <div class="contagem"><span class="selo ${nCom ? "problema" : "ok"}">${nCom} de ${ativos.length} funcionário(s) com ocorrência</span>
      ${Object.values(cfg.tipos).map((t) => { const n = ocs.filter((o) => o.tipo === t.chave).length; return n ? chip(t, `: ${n}`) : ""; })}</div>
    ${listaOcs(ocs, cfg, porId)}
    ${sessao.podeEditar() ? cru(html`<p><a class="botao-pequeno destaque" href="#/funcionarios/ocorrencia/nova?${qs({ data: dia, voltar: voltarAtual() })}">+ Lançar ocorrência neste dia</a></p>`) : ""}`;
  $("#escolher-dia", tela).onchange = (e) => e.target.value && ir(`funcionarios/dia?data=${e.target.value}`);
  ligarLista(tela, () => ir(voltarAtual()));
  return ligarLancamento(tela, () => ir(voltarAtual()));
});

// ------------------------------------------------------------- relatório do mês (+ .ods)

async function dadosRelatorio(q) {
  const cfg = await d.cfgRH();
  const [ano, mes] = anoMes(q);
  const [ini, fim] = rg.limitesMes(ano, mes);
  const empresa = q.empresa || "", setor = q.setor || "";
  const funcs = await d.funcionarios({ ativosEm: [ini, fim], empresa, setor });
  const ids = new Set(funcs.map((f) => f.id));
  const ocs = (await d.ocorrencias(ini, fim)).filter((o) => ids.has(o.funcionario_id));
  const rel = rg.relatorioMes(funcs, ocs, ano, mes);
  const todos = await d.valesDoPeriodo(ini, fim);
  const porFunc = {}, semVinculo = [];
  const filtrado = !!(empresa || setor);
  for (const v of todos) {
    if (v.tipo === d.FUNCIONARIO && ids.has(v.funcionario_id)) {
      const g = (porFunc[v.funcionario_id] ||= { funcionario: v.funcionario, vales: [], total: 0 });
      g.vales.push(v); g.total += v.valor;
    } else if (v.tipo === d.DESCONHECIDO && !filtrado) semVinculo.push(v);
  }
  const grupos = Object.values(porFunc).sort((a, b) => (a.funcionario < b.funcionario ? -1 : 1));
  rel.vales = { grupos, sem_vinculo: semVinculo, total: grupos.reduce((s, g) => s + g.total, 0), de_socio: todos.filter((v) => v.tipo === d.SOCIO).length };
  return { cfg, ano, mes, empresa, setor, rel, ini, fim };
}

rota("funcionarios/relatorio", "Relatório do mês", "funcionarios", async (tela, _p, q) => {
  const { cfg, ano, mes, empresa, setor, rel } = await dadosRelatorio(q);
  const ant = rg.mesVizinho(ano, mes, -1), prox = rg.mesVizinho(ano, mes, 1);
  const s = rel.soma, vl = rel.vales;
  const setores = await setoresDe(cfg);
  const funcsVinculo = await d.funcionarios({ incluirDesligados: false });
  const todas = rel.linhas.flatMap((l) => l.ocorrencias.map((o) => [o, l.func])).sort((a, b) => (a[0].inicio < b[0].inicio ? -1 : a[0].inicio > b[0].inicio ? 1 : 0));
  const n = (v) => v || "";
  tela.innerHTML = html`${submenu("relatorio")}
    <div class="barra-mes nao-imprimir">
      <a class="botao-pequeno" href="#/funcionarios/relatorio?${qs({ ano: ant[0], mes: ant[1], empresa, setor })}">‹</a>
      <h1 class="titulo-mes">${cap(rg.nomeMes(ano, mes))}</h1>
      <a class="botao-pequeno" href="#/funcionarios/relatorio?${qs({ ano: prox[0], mes: prox[1], empresa, setor })}">›</a>
      ${filtros(cfg, setores, q)}
      <button class="botao-pequeno destaque" type="button" id="exportar">⬇ Exportar .ods</button>
      <button class="botao-pequeno" type="button" onclick="window.print()">🖨 Imprimir / PDF</button>
    </div>
    <h1 class="so-impressao">Ocorrências de funcionários — ${rg.nomeMes(ano, mes)}${empresa || setor ? ` (${[empresa, setor].filter(Boolean).join(" · ")})` : ""}</h1>
    <div class="rolagem"><table class="tabela relatorio"><thead>
      <tr><th rowspan="2">Funcionário</th><th colspan="3">Ausências (dias)</th><th colspan="2">Atrasos</th><th colspan="2">Saídas antecipadas</th>
        <th rowspan="2">Horas extras</th><th rowspan="2">Advertências</th><th rowspan="2">Suspensão (dias)</th><th rowspan="2">Semanas que perdem DSR</th></tr>
      <tr><th>Faltas injust.</th><th>Faltas just.</th><th>Atestado</th><th>qtd</th><th>tempo</th><th>qtd</th><th>tempo</th></tr></thead>
      <tbody>${rel.linhas.length ? rel.linhas.map((l) => { const t = l.totais; return cru(html`<tr class="${t.total_ocorrencias ? "" : "inativo"}">
        <td><a href="#/funcionarios/ficha/${l.func.id}?${qs({ ano, mes })}"><b>${l.func.nome}</b></a> <small class="nota">${l.func.setor} · ${l.func.empresa}</small></td>
        <td class="num ${t.falta_injustificada ? "problema" : ""}">${n(t.falta_injustificada)}</td><td class="num">${n(t.falta_justificada)}</td><td class="num">${n(t.atestado)}</td>
        <td class="num">${n(t.qtd_atraso)}</td><td class="num">${t.atraso ? fm(t.atraso) : ""}</td>
        <td class="num">${n(t.qtd_saida_antecipada)}</td><td class="num">${t.saida_antecipada ? fm(t.saida_antecipada) : ""}</td>
        <td class="num">${t.hora_extra ? fm(t.hora_extra) : ""}</td><td class="num ${t.advertencia ? "revisar" : ""}">${n(t.advertencia)}</td>
        <td class="num">${n(t.suspensao)}</td><td class="${l.semanas_dsr.length ? "revisar" : ""}">${l.semanas_dsr.map(rg.fmtSemana).join(", ")}</td></tr>`); })
        : cru(html`<tr><td colspan="12" class="nota">Nenhum funcionário ativo neste mês${empresa || setor ? " com esse filtro" : ""}.</td></tr>`)}</tbody>
      <tfoot><tr class="linha-total"><td>Total (${s.com_ocorrencia} com ocorrência)</td>
        <td class="num">${s.falta_injustificada}</td><td class="num">${s.falta_justificada}</td><td class="num">${s.atestado}</td>
        <td class="num">${s.qtd_atraso}</td><td class="num">${fm(s.atraso)}</td><td class="num">${s.qtd_saida_antecipada}</td><td class="num">${fm(s.saida_antecipada)}</td>
        <td class="num">${fm(s.hora_extra)}</td><td class="num">${s.advertencia}</td><td class="num">${s.suspensao}</td><td>${s.semanas_dsr} semana(s)</td></tr></tfoot>
    </table></div>
    <p class="nota">DSR: semana de segunda a domingo com falta injustificada — o descanso semanal remunerado daquela semana pode ser descontado. Confira com a contabilidade. Tempos em horas e minutos (ex.: 0h55).</p>
    <h2>Vales para desconto em folha</h2>
    <p class="nota" style="text-align:left">Compras “Vale Funcionário” nos caixas do mês (relatórios enviados ao Fechamento de Caixa).
      ${vl.de_socio ? `${vl.de_socio} vale(s) de sócio não entram aqui — vão para a Gestão dos Sócios.` : ""}</p>
    ${vl.grupos.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Funcionário</th><th>Data</th><th>Documento</th><th>Caixa</th><th>Valor</th></tr></thead><tbody>
      ${vl.grupos.map((g) => cru(html`${g.vales.map((v, i) => cru(html`<tr><td>${i === 0 ? cru(html`<b>${g.funcionario}</b>`) : ""}</td><td>${fmtData(v.data)}</td><td>${v.documento}</td><td>${v.operadora}</td><td class="num">${brl(v.valor)}</td></tr>`))}
        <tr class="linha-total"><td colspan="4">Total de ${g.funcionario}</td><td class="num">${brl(g.total)}</td></tr>`))}</tbody>
      <tfoot><tr class="linha-total"><td colspan="4">Total de vales para desconto</td><td class="num">${brl(vl.total)}</td></tr></tfoot></table></div>`)
      : cru('<p class="nota" style="text-align:left">Nenhum vale de funcionário no mês.</p>')}
    ${vl.sem_vinculo.length ? cru(html`<p class="faixa amarela">⚠ ${vl.sem_vinculo.length} vale(s) com nome que não bate com nenhum funcionário cadastrado — vincule abaixo.</p>
      <div class="rolagem"><table class="tabela"><thead><tr><th>Como veio no caixa</th><th>Data</th><th>Documento</th><th>Valor</th><th class="nao-imprimir">Vincular a</th></tr></thead><tbody>
      ${vl.sem_vinculo.map((v) => cru(html`<tr class="vale-socio"><td><b>${v.cliente.exibicao}</b> <small class="nota">cód. ${v.cliente.codigo}</small></td>
        <td>${fmtData(v.data)}</td><td>${v.documento}</td><td class="num">${brl(v.valor)}</td>
        <td class="nao-imprimir">${sessao.podeEditar() ? cru(html`<span class="em-linha"><select data-vincular="${v.cliente.codigo}" data-nome="${v.cliente.exibicao}"><option value="">— funcionário —</option>
          ${funcsVinculo.map((fu) => cru(html`<option value="${fu.id}">${fu.nome}</option>`))}</select> <button class="botao-pequeno" type="button" data-vincular-botao>Vincular</button></span>`) : ""}</td></tr>`))}
      </tbody></table></div>`) : ""}
    <h2>Ocorrências do mês, com o motivo</h2>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Data</th><th>Funcionário</th><th>Tipo</th><th>Tempo</th><th>Motivo</th><th>Registrado por</th></tr></thead><tbody>
      ${todas.length ? todas.map(([o, fu]) => cru(html`<tr><td class="nowrap">${fmtData(o.inicio)}${o.fim !== o.inicio ? " a " + fmtData(o.fim) : ""}</td><td>${fu.nome}</td>
        <td>${chip(cfg.tipo(o.tipo))}</td><td class="num">${o.minutos ? fm(o.minutos) : ""}</td><td>${o.motivo}</td><td>${o.registrado_por}</td></tr>`))
        : cru('<tr><td colspan="6" class="nota">Nenhuma ocorrência no mês.</td></tr>')}</tbody></table></div>`;
  ligarFiltros(tela, "funcionarios/relatorio", { ano, mes, empresa, setor });
  $("#exportar", tela).onclick = (e) => acao(e.currentTarget, async () => {
    const r = await dadosRelatorio(q);
    baixar(relatorioOds(r.rel, r.cfg, r.ano, r.mes, [r.empresa, r.setor].filter(Boolean).join(" · ")), `ocorrencias_${r.ano}-${String(r.mes).padStart(2, "0")}.ods`);
  });
  $$("[data-vincular-botao]", tela).forEach((b) => {
    b.onclick = () => acao(b, async () => {
      const sel = b.parentElement.querySelector("select");
      const f = sel.value ? await d.funcionario(Number(sel.value)) : null;
      if (!f) { avisar("Escolha o funcionário para vincular o vale.", "erro"); return; }
      await d.vincularVale(sel.dataset.vincular, sel.dataset.nome.slice(0, 120), f.id);
      avisarDepois(`Cliente ${sel.dataset.vincular} do Siscomsoft vinculado a ${f.nome} (vale para os próximos meses também).`);
      ir(voltarAtual());
    });
  });
  return ligarLancamento(tela, () => ir(voltarAtual()));
});

/** Porta de web/rh_ods.py. */
export function relatorioOds(rel, cfg, ano, mes, filtro = "") {
  const pl = new Planilha();
  const [ini, fim] = rg.limitesMes(ano, mes);
  const hm = (m) => (m ? fm(m) : "");
  const t = pl.novaAba("Resumo", [6.5, 3.2, 3.2, 2.4, 2.4, 2.4, 2.6, 2.6, 2.6, 2.6, 2.4, 2.4, 2.4, 6.0]);
  pl.linha(t, [{ v: `Ocorrências de funcionários — ${rg.nomeMes(ano, mes)}` + (filtro ? ` (${filtro})` : ""), negrito: true, tamanho: "14pt", span: 10 }]);
  const agoraTxt = new Date().toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", year: "numeric", hour: "2-digit", minute: "2-digit" }).replace(",", "");
  pl.linha(t, [{ v: `Gerado em ${agoraTxt}. Tempos em horas (h) e minutos.`, span: 10 }]);
  pl.linha(t, []);
  const cab = ["Funcionário", "Setor", "Empresa", "Faltas injustif. (dias)", "Faltas justif. (dias)", "Atestado (dias)", "Atrasos (qtd)", "Atrasos (tempo)",
    "Saídas antec. (qtd)", "Saídas antec. (tempo)", "Horas extras", "Advertências", "Suspensão (dias)", "Semanas que perdem DSR"];
  const nz = (v) => v || null;
  pl.tabelaDados(t, cab, rel.linhas.map((l) => { const tt = l.totais; return [l.func.nome, l.func.setor, l.func.empresa, nz(tt.falta_injustificada), nz(tt.falta_justificada),
    nz(tt.atestado), nz(tt.qtd_atraso), hm(tt.atraso), nz(tt.qtd_saida_antecipada), hm(tt.saida_antecipada), hm(tt.hora_extra), nz(tt.advertencia), nz(tt.suspensao),
    l.semanas_dsr.map(rg.fmtSemana).join(", ")]; }), { linhaInicial: 3 });
  const s = rel.soma, az = (v, extra = {}) => ({ v, negrito: true, fundo: AZUL, ...extra });
  pl.linha(t, [az("TOTAL"), az(""), az(""), az(s.falta_injustificada, { fundo: s.falta_injustificada ? VERMELHO : AZUL }), az(s.falta_justificada), az(s.atestado),
    az(s.qtd_atraso), az(hm(s.atraso)), az(s.qtd_saida_antecipada), az(hm(s.saida_antecipada)), az(hm(s.hora_extra)), az(s.advertencia), az(s.suspensao),
    az(`${s.semanas_dsr} semana(s)`, { fundo: s.semanas_dsr ? AMARELO : AZUL })]);
  pl.linha(t, []);
  pl.linha(t, [{ v: "DSR: semana de segunda a domingo com falta injustificada — o descanso semanal remunerado daquela semana pode ser descontado. Confira com a contabilidade.", span: 12 }]);
  pl.congelar(t, 4, 1);
  const t2 = pl.novaAba("Ocorrências", [6.5, 3.2, 4.6, 2.6, 2.6, 2.0, 2.4, 14.0, 3.2, 3.4]);
  const l2 = rel.linhas.flatMap((l) => l.ocorrencias.map((o) => [l.func.nome, l.func.setor, cfg.tipo(o.tipo).nome, o.inicio, o.fim,
    rg.diasDaOcorrencia(o, [ini, fim]).length, hm(o.minutos), o.motivo, o.registrado_por, o.anexo ? "sim" : ""]))
    .sort((a, b) => (a[3] < b[3] ? -1 : a[3] > b[3] ? 1 : a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
    .map((x) => [x[0], x[1], x[2], dataOds(x[3]), dataOds(x[4]), ...x.slice(5)]);
  pl.tabelaDados(t2, ["Funcionário", "Setor", "Tipo", "Início", "Fim", "Dias no mês", "Tempo", "Motivo", "Registrado por", "Anexo"],
    l2.length ? l2 : [["Nenhuma ocorrência no mês", "", "", "", "", "", "", "", "", ""]]);
  pl.congelar(t2, 1, 1);
  const vl = rel.vales || { grupos: [], sem_vinculo: [], total: 0 };
  const t3 = pl.novaAba("Vales (desconto em folha)", [6.5, 2.6, 3.6, 3.2, 3.0]);
  const l3 = [...vl.grupos.flatMap((g) => g.vales.map((v) => [g.funcionario, dataOds(v.data), v.documento, v.operadora, dinheiro(v.valor)])),
    ...vl.sem_vinculo.map((v) => [`(sem vínculo) ${v.cliente.exibicao}`, dataOds(v.data), v.documento, v.operadora, dinheiro(v.valor)])];
  pl.tabelaDados(t3, ["Funcionário", "Data", "Documento", "Caixa", "Valor (R$)"], l3.length ? l3 : [["Nenhum vale no mês", "", "", "", ""]]);
  pl.linha(t3, [{ v: "Total para desconto", negrito: true }, "", "", "", { v: dinheiro(vl.total), negrito: true }]);
  pl.congelar(t3, 1, 1);
  return pl.gerar();
}

// ------------------------------------------------------------- ficha

rota("funcionarios/ficha/:id", "Ficha do funcionário", "funcionarios", async (tela, p, q) => {
  const f = await d.funcionario(Number(p.id));
  if (!f) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  const cfg = await d.cfgRH();
  const [ano, mes] = anoMes(q);
  const visao = q.visao === "ano" ? "ano" : "mes";
  const [ini, fim] = visao === "ano" ? [`${ano}-01-01`, `${ano}-12-31`] : rg.limitesMes(ano, mes);
  const ocs = await d.ocorrencias(ini, fim, { funcionario_id: f.id });
  const t = rg.totais(ocs, ini, fim);
  const dsr = visao === "mes" ? rg.semanasDsr(ocs, ano, mes) : [];
  const pess = await d.dadosPessoais(f.id);
  const ant = visao === "mes" ? rg.mesVizinho(ano, mes, -1) : [ano - 1, mes];
  const prox = visao === "mes" ? rg.mesVizinho(ano, mes, 1) : [ano + 1, mes];
  const titulo = visao === "mes" ? rg.nomeMes(ano, mes) : String(ano);
  const pe = sessao.podeEditar();
  let corpo;
  if (visao === "mes") {
    const m = rg.mapaDoMes(ocs, ano, mes)[f.id] || {};
    const ds = rg.dias(ini, fim);
    corpo = cru(html`<div class="rolagem"><table class="mapa mapa-ficha"><thead><tr>${ds.map((x) => { const dom = rg.diaSemanaPy(x) === 6, fer = cfg.feriadosNome[x] || "";
      return cru(html`<th class="${dom ? "domingo" : ""} ${fer ? "feriado" : ""}" title="${fer}"><span class="dia-num">${Number(x.slice(8))}</span><span class="dia-sigla">${rg.SIGLA_DIA[rg.diaSemanaPy(x)]}</span></th>`); })}</tr></thead>
      <tbody><tr>${ds.map((x) => {
        const o = m[x] || [], dom = rg.diaSemanaPy(x) === 6, fer = cfg.feriadosNome[x];
        if (!rg.ativoNoDia(f, x)) return cru('<td class="fora"></td>');
        if (o.length) { const tp = cfg.tipo(o[0].tipo); return cru(html`<td class="com-oc" style="background:${tp.cor};color:${tp.cor_texto}" title="${o.map((oc) => `${cfg.tipo(oc.tipo).nome}: ${oc.motivo}`).join("\n")}"><a href="#/funcionarios/celula?${qs({ func: f.id, data: x })}">${tp.icone}${o.length > 1 ? cru(html`<sup>${o.length}</sup>`) : ""}</a></td>`); }
        return cru(html`<td class="vazio ${dom ? "domingo" : ""} ${fer ? "feriado" : ""}"></td>`);
      })}</tr></tbody></table></div>`);
  } else {
    corpo = cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Mês</th><th>Faltas injust.</th><th>Faltas just.</th><th>Atestado (dias)</th><th>Atrasos</th><th>Saídas antec.</th>
      <th>Horas extras</th><th>Advertências</th><th>Suspensão</th><th>Semanas sem DSR</th></tr></thead><tbody>
      ${rg.NOMES_MES.map((nome, i) => { const [mi, mf] = rg.limitesMes(ano, i + 1), tm = rg.totais(ocs, mi, mf), ds = rg.semanasDsr(ocs, ano, i + 1);
        return cru(html`<tr class="${tm.total_ocorrencias ? "" : "inativo"}"><td><a href="#/funcionarios/ficha/${f.id}?${qs({ ano, mes: i + 1 })}">${cap(nome)}</a></td>
          <td class="num ${tm.falta_injustificada ? "problema" : ""}">${tm.falta_injustificada || ""}</td><td class="num">${tm.falta_justificada || ""}</td><td class="num">${tm.atestado || ""}</td>
          <td class="num">${tm.atraso ? fm(tm.atraso) : ""}${tm.qtd_atraso ? cru(html` <small>(${tm.qtd_atraso})</small>`) : ""}</td>
          <td class="num">${tm.saida_antecipada ? fm(tm.saida_antecipada) : ""}</td><td class="num">${tm.hora_extra ? fm(tm.hora_extra) : ""}</td>
          <td class="num">${tm.advertencia || ""}</td><td class="num">${tm.suspensao || ""}</td><td>${ds.map(rg.fmtSemana).join(", ")}</td></tr>`); })}
      </tbody></table></div>`);
  }
  const cpf = String(pess.cpf || "");
  tela.innerHTML = html`${submenu("cadastro")}
    <div class="ficha-cab"><div>
      <h1>${f.nome}${f.apelido ? cru(html` <small>(${f.apelido})</small>`) : ""}</h1>
      <p class="ficha-dados">${f.funcao || "função não informada"} · ${f.setor || "sem setor"} · <b>${f.empresa}</b>
        ${f.turno ? ` · turno ${f.turno}` : ""}${f.admissao ? ` · admissão ${fmtData(f.admissao)}` : ""}${f.usuario_siscomsoft ? ` · Siscomsoft: ${f.usuario_siscomsoft}` : ""}
        ${f.usuario_compartilhado ? cru(html` · usa o usuário compartilhado <b>${f.usuario_compartilhado}</b>`) : ""}
        ${f.experiencia_ate ? cru(html` · <span class="selo sugestao">em experiência até ${fmtData(f.experiencia_ate)}</span>`) : ""}
        ${f.admissao_a_confirmar ? cru(' · <span class="selo revisar">admissão a confirmar</span>') : ""}
        ${f.codigo_siscomsoft ? cru(html` · código Siscomsoft (cliente/vale): <b>${f.codigo_siscomsoft}</b>`) : ""}
        ${f.limite_vale !== null && f.limite_vale !== undefined ? ` · limite do vale R$ ${brl(f.limite_vale)}` : ""}
        ${f.socio_id ? cru(' · <span class="selo sugestao">também é sócio</span>') : ""}
        ${f.usuario_sugerido ? cru(html` · <a href="#/funcionarios/sugeridos">usuário sugerido: ${f.usuario_sugerido} (confirmar)</a>`) : ""}
        ${f.desligamento ? cru(html` · <span class="selo falta">desligado em ${fmtData(f.desligamento)}</span>`) : f.encostado_desde ? cru(html` · <span class="selo revisar">encostado desde ${fmtData(f.encostado_desde)}</span>`) : ""}</p>
      ${cpf || pess.celular || pess.endereco || pess.cidade ? cru(html`<p class="ficha-dados dados-pessoais nao-imprimir">🔒
        ${cpf ? `CPF ${cpf.slice(0, 3)}.${cpf.slice(3, 6)}.${cpf.slice(6, 9)}-${cpf.slice(9)}` : ""}${pess.celular ? ` · celular ${pess.celular}` : ""}
        ${pess.endereco || pess.cidade ? ` · ${pess.endereco || ""}${pess.bairro ? ", " + pess.bairro : ""}${pess.cidade ? ` — ${pess.cidade}${pess.uf ? "/" + pess.uf : ""}` : ""}${pess.cep ? ` · CEP ${pess.cep.slice(0, 5)}-${pess.cep.slice(5)}` : ""}` : ""}</p>`) : ""}
    </div><div class="nao-imprimir">
      ${pe ? cru(html`<a class="botao-pequeno" href="#/funcionarios/cadastro/${f.id}">Editar cadastro</a>
        <a class="botao-pequeno destaque" href="#/funcionarios/ocorrencia/nova?${qs({ func: f.id, voltar: voltarAtual() })}">+ Ocorrência</a>`) : ""}
      <button class="botao-pequeno" type="button" onclick="window.print()">🖨 Imprimir</button></div></div>
    <div class="barra-mes nao-imprimir">
      <a class="botao-pequeno" href="#/funcionarios/ficha/${f.id}?${qs({ ano: ant[0], mes: ant[1], visao })}">‹</a>
      <h2 class="titulo-mes">${cap(titulo)}</h2>
      <a class="botao-pequeno" href="#/funcionarios/ficha/${f.id}?${qs({ ano: prox[0], mes: prox[1], visao })}">›</a>
      <a class="botao-pequeno ${visao === "mes" ? "destaque" : ""}" href="#/funcionarios/ficha/${f.id}?${qs({ ano, mes })}">Mês</a>
      <a class="botao-pequeno ${visao === "ano" ? "destaque" : ""}" href="#/funcionarios/ficha/${f.id}?${qs({ ano, mes, visao: "ano" })}">Ano</a></div>
    <div class="totais-ficha">
      <div class="tot ${t.falta_injustificada ? "alerta" : ""}"><b>${t.falta_injustificada}</b><span>falta(s) injustificada(s)</span></div>
      <div class="tot"><b>${t.falta_justificada}</b><span>falta(s) justificada(s)</span></div>
      <div class="tot"><b>${t.atestado}</b><span>dia(s) de atestado</span></div>
      <div class="tot"><b>${fm(t.atraso)}</b><span>em ${t.qtd_atraso} atraso(s)</span></div>
      <div class="tot"><b>${fm(t.saida_antecipada)}</b><span>em ${t.qtd_saida_antecipada} saída(s) antecipada(s)</span></div>
      <div class="tot"><b>${fm(t.hora_extra)}</b><span>hora(s) extra(s) autorizada(s)</span></div>
      <div class="tot ${t.advertencia ? "alerta" : ""}"><b>${t.advertencia}</b><span>advertência(s)</span></div>
      <div class="tot ${t.suspensao ? "alerta" : ""}"><b>${t.suspensao}</b><span>dia(s) de suspensão</span></div></div>
    ${dsr.length ? cru(html`<p class="faixa amarela">⚠ Perde DSR na(s) semana(s): <b>${dsr.map(rg.fmtSemana).join(", ")}</b> (falta injustificada de segunda a domingo).</p>`) : ""}
    ${corpo}
    <h2>Linha do tempo</h2>${listaOcs(ocs, cfg)}`;
  ligarLista(tela, () => ir(voltarAtual()));
  return ligarLancamento(tela, () => ir(voltarAtual()));
});

// ------------------------------------------------------------- cadastro

rota("funcionarios/cadastro", "Funcionários", "funcionarios", async (tela, _p, q) => {
  const mostrar = q.mostrar || "ativos", buscaTxt = (q.busca || "").trim(), busca = buscaTxt.toLowerCase();
  let lista = await d.funcionarios();
  if (mostrar === "ativos") lista = lista.filter((f) => !f.desligamento && !f.encostado_desde);
  else if (mostrar === "encostados") lista = lista.filter((f) => !f.desligamento && f.encostado_desde);
  else if (mostrar === "desligados") lista = lista.filter((f) => f.desligamento);
  if (busca) lista = lista.filter((f) => `${f.nome} ${f.apelido} ${f.setor} ${f.funcao}`.toLowerCase().includes(busca));
  const pe = sessao.podeEditar();
  const op = (v, r) => cru(html`<option value="${v}" ${cru(mostrar === v ? "selected" : "")}>${r}</option>`);
  tela.innerHTML = html`${submenu("cadastro")}
    <div class="barra-acoes"><h1>Funcionários</h1>
      ${pe ? cru(`<div><a class="botao-pequeno" href="#/funcionarios/importar">📥 Importar planilha</a>
        <a class="botao-pequeno" href="#/funcionarios/sugeridos">🔗 Usuários Siscomsoft sugeridos</a>
        <a class="botao-pequeno destaque" href="#/funcionarios/cadastro/novo">+ Novo funcionário</a></div>`) : ""}</div>
    <form class="filtros" id="f-busca"><label>Buscar <input type="search" name="busca" value="${buscaTxt}" placeholder="nome, apelido, setor…"></label>
      <label>Mostrar <select name="mostrar">${op("ativos", "Ativos")}${op("encostados", "Encostados")}${op("desligados", "Desligados")}${op("todos", "Todos")}</select></label>
      <button class="botao-pequeno" type="submit">Filtrar</button></form>
    ${lista.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>Apelido</th><th>Função</th><th>Setor</th><th>Empresa</th><th>Turno</th><th>Admissão</th>
      <th>Siscomsoft</th><th>Situação</th><th></th></tr></thead><tbody>
      ${lista.map((f) => cru(html`<tr class="${f.desligamento ? "inativo" : ""}"><td><b>${f.nome}</b></td><td>${f.apelido}</td><td>${f.funcao}</td><td>${f.setor}</td>
        <td>${f.empresa}</td><td>${f.turno}</td><td>${fmtData(f.admissao)}</td><td>${f.usuario_siscomsoft}${f.usuario_compartilhado ? cru(html`${f.usuario_siscomsoft ? " · " : ""}<small>usa ${f.usuario_compartilhado}</small>`) : ""}</td>
        <td>${f.experiencia_ate && !f.desligamento ? cru(html`<span class="selo sugestao">Experiência até ${fmtData(f.experiencia_ate)}</span> `) : ""}${f.desligamento ? cru(html`<span class="selo falta">Desligado em ${fmtData(f.desligamento)}</span>`) : f.encostado_desde ? cru(html`<span class="selo revisar">Encostado desde ${fmtData(f.encostado_desde)}</span>`) : cru('<span class="selo ok">Ativo</span>')}</td>
        <td class="acoes"><a class="botao-pequeno" href="#/funcionarios/ficha/${f.id}">Ficha</a>${pe ? cru(html` <a class="botao-pequeno" href="#/funcionarios/cadastro/${f.id}">Editar</a>`) : ""}</td></tr>`))}
      </tbody></table></div><p class="nota">${lista.length} funcionário(s).</p>`)
      : cru(html`<p class="nota">Nenhum funcionário ${busca ? "encontrado" : "cadastrado"}.</p>`)}`;
  const fb = $("#f-busca", tela);
  fb.onsubmit = (e) => { e.preventDefault(); ir(`funcionarios/cadastro?${qs({ busca: fb.busca.value.trim(), mostrar: fb.mostrar.value })}`); };
  fb.mostrar.onchange = () => fb.requestSubmit();
  return ligarLancamento(tela, () => ir(voltarAtual()));
});

function tabelaAuditoria(itens, nomes = null) {
  const fmtV = (o) => (o ? Object.entries(o).map(([k, v]) => `${k}: ${v === null || v === "" ? "—" : v}`).join("; ") : "—");
  return cru(html`<div class="rolagem"><table class="tabela auditoria"><thead><tr><th>Quando</th><th>Quem</th>${nomes ? cru("<th>O quê</th>") : ""}<th>Ação</th><th>Antes</th><th>Depois</th></tr></thead><tbody>
    ${itens.map((a) => cru(html`<tr><td class="nowrap">${fmtData(a.em.slice(0, 10))} ${a.em.slice(11, 16)}</td><td>${a.por}</td>
      ${nomes ? cru(html`<td>${a.entidade} ${a.entidade === "funcionario" && nomes[a.id] ? nomes[a.id] : "#" + a.id}</td>`) : ""}
      <td>${a.acao}</td><td><small>${fmtV(a.detalhe && a.detalhe.antes)}</small></td><td><small>${fmtV(a.detalhe && a.detalhe.depois)}</small></td></tr>`))}</tbody></table></div>`);
}

async function formFuncionario(tela, f, novo) {
  if (!sessao.podeEditar()) { tela.innerHTML = '<h1>Sem acesso</h1><p>Seu perfil (CONSULTA) só permite consultar.</p>'; return; }
  const cfg = await d.cfgRH();
  const comp = d.usuariosCompartilhados(cfg);
  const historico = novo ? [] : await d.auditoria("funcionario", f.id);
  const hoje = hojeIso();
  tela.innerHTML = html`${submenu("cadastro")}<h1>${novo ? "Novo funcionário" : f.nome}</h1>
    ${!novo && f.desligamento ? cru(html`<div class="faixa amarela">Desligado(a) em <b>${fmtData(f.desligamento)}</b> — não aparece mais na agenda a partir do mês seguinte; o histórico continua guardado.</div>`)
      : !novo && f.encostado_desde ? cru(html`<div class="faixa amarela">Encostado(a) desde <b>${fmtData(f.encostado_desde)}</b> — fora da escala enquanto estiver encostado(a); o histórico continua guardado.</div>`) : ""}
    <form class="form-grade" id="f-func">
      <label class="largo">Nome completo * <input class="campo-texto" name="nome" value="${f.nome || ""}" required maxlength="100" autofocus></label>
      <label>Apelido <input class="campo-texto" name="apelido" value="${f.apelido || ""}" maxlength="40"></label>
      <label>Função <input class="campo-texto" name="funcao" value="${f.funcao || ""}" maxlength="60" placeholder="ex.: Operadora de caixa"></label>
      <label>Setor <input class="campo-texto" name="setor" value="${f.setor || ""}" list="lista-setores" maxlength="40">
        <datalist id="lista-setores">${cfg.setores.map((s) => cru(html`<option value="${s}">`))}</datalist></label>
      <label>Empresa * <select class="campo-texto" name="empresa" required><option value="">— escolha —</option>
        ${cfg.empresas.map((e, i) => cru(html`<option ${cru(e === f.empresa || (novo && !f.empresa && i === 0) ? "selected" : "")}>${e}</option>`))}</select></label>
      <label>Turno / horário previsto <input class="campo-texto" name="turno" value="${f.turno || ""}" maxlength="60" placeholder="ex.: 07:00–15:20 (seg a sáb)"></label>
      <label>Data de admissão <input class="campo-texto" type="date" name="admissao" value="${f.admissao || ""}"></label>
      <label>Usuário no Siscomsoft <small>(opcional)</small> <input class="campo-texto" name="usuario_siscomsoft" value="${f.usuario_siscomsoft || ""}" maxlength="40" placeholder="ex.: rainyb"></label>
      <label>Em experiência até <small>(opcional)</small> <input class="campo-texto" type="date" name="experiencia_ate" value="${f.experiencia_ate || ""}"></label>
      <label>Usa usuário compartilhado <small>(enquanto não tem login próprio)</small> <select class="campo-texto" name="usuario_compartilhado"><option value="">— não usa —</option>
        ${[...new Set([...comp, ...(f.usuario_compartilhado ? [f.usuario_compartilhado] : [])])].map((u) => cru(html`<option ${cru(u === f.usuario_compartilhado ? "selected" : "")}>${u}</option>`))}</select></label>
      <div class="largo botoes-linha"><button class="botao-pequeno destaque" type="submit">Salvar</button>
        ${novo ? cru('<button class="botao-pequeno" type="submit" data-outro>Salvar e cadastrar outro</button>') : ""}
        <a class="botao-pequeno" href="#/funcionarios/cadastro">Cancelar</a></div>
    </form>
    ${novo ? "" : cru(html`<h2>Situação</h2>
      ${f.desligamento ? cru('<p><button class="botao-pequeno" type="button" data-sit="reativar">Reativar (voltou para a empresa)</button></p>')
        : cru(html`${f.encostado_desde ? cru('<p><button class="botao-pequeno destaque" type="button" data-sit="voltar">Voltou ao trabalho (volta para a escala)</button></p>')
          : cru(html`<p class="em-linha"><label>Encostado desde <input class="campo-texto campo-curto" type="date" id="encostado-desde" value="${hoje}"></label>
            <button class="botao-pequeno" type="button" data-sit="encostar">Marcar como encostado</button></p>`)}
          <p class="em-linha"><label>Data de desligamento <input class="campo-texto campo-curto" type="date" id="data-deslig" value="${hoje}"></label>
            <button class="botao-pequeno perigo" type="button" data-sit="desligar">Marcar como desligado</button></p>`)}
      ${sessao.eAdmin() ? cru('<p><button class="botao-pequeno perigo" type="button" data-sit="excluir">Excluir cadastro (feito por engano)</button></p>') : ""}
      ${historico.length ? cru(html`<h2>Histórico de alterações</h2>${tabelaAuditoria(historico)}`) : ""}`)}`;
  const form = $("#f-func", tela);
  let outro = false;
  const bo = $("[data-outro]", form);
  if (bo) bo.onclick = () => { outro = true; };
  form.onsubmit = (ev) => { ev.preventDefault(); acao(ev.submitter || $('button[type="submit"]', form), async () => {
    const [dd, erros] = d.validarFuncionario(Object.fromEntries(new FormData(form)), cfg);
    if (!erros.length && novo && (await d.funcionarios()).some((x) => x.nome.toLowerCase() === dd.nome.toLowerCase() && x.empresa === dd.empresa)) {
      erros.push(`Já existe “${dd.nome}” em ${dd.empresa}. Se for outra pessoa, diferencie o nome.`);
    }
    if (erros.length) { erros.forEach((e) => avisar(e, "erro")); outro = false; return; }
    if (novo) { await d.criarFuncionario(dd); avisarDepois(`“${dd.nome}” cadastrado(a).`); ir(outro ? "funcionarios/cadastro/novo" : "funcionarios/cadastro"); }
    else { await d.alterarFuncionario(f.id, dd); avisarDepois("Cadastro atualizado."); ir("funcionarios/cadastro"); }
  }); };
  $$("[data-sit]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const s = b.dataset.sit;
    if (s === "desligar" || s === "encostar") {
      const dia = $(s === "desligar" ? "#data-deslig" : "#encostado-desde", tela).value;
      if (!dia) { avisar(s === "desligar" ? "Data de desligamento é obrigatória." : "Encostado desde é obrigatória.", "erro"); return; }
      if (f.admissao && dia < f.admissao) { avisar(s === "desligar" ? "O desligamento não pode ser antes da admissão." : "A data em que encostou não pode ser antes da admissão.", "erro"); return; }
      if (s === "desligar") {
        if (!(await confirmar(`Marcar ${f.nome} como desligado(a) em ${fmtData(dia)}?`, "Desligar"))) return;
        await d.alterarFuncionario(f.id, { desligamento: dia }, "desligar");
        avisarDepois(`“${f.nome}” desligado(a) em ${fmtData(dia)}. Some da agenda a partir do mês seguinte; o histórico continua guardado.`);
      } else {
        await d.alterarFuncionario(f.id, { encostado_desde: dia }, "encostar");
        avisarDepois(`“${f.nome}” encostado(a) desde ${fmtData(dia)}. Sai da escala enquanto estiver encostado(a); o histórico continua guardado.`);
      }
    } else if (s === "reativar") { await d.alterarFuncionario(f.id, { desligamento: null }, "reativar"); avisarDepois("Funcionário reativado."); }
    else if (s === "voltar") { await d.alterarFuncionario(f.id, { encostado_desde: null }, "voltar_ao_trabalho"); avisarDepois("Voltou ao trabalho: aparece de novo na escala."); }
    else if (s === "excluir") {
      if (!(await confirmar(`Excluir o cadastro de ${f.nome}? Use só para cadastro feito por engano. (Fica na auditoria.)`, "Excluir"))) return;
      await d.excluirFuncionario(f.id); avisarDepois(`Cadastro de “${f.nome}” excluído (continua na auditoria).`); ir("funcionarios/cadastro"); return;
    }
    ir(`funcionarios/cadastro/${f.id}`);
  }); });
}
rota("funcionarios/cadastro/novo", "Novo funcionário", "funcionarios", async (tela) => formFuncionario(tela, {}, true));
rota("funcionarios/cadastro/:id", "Editar funcionário", "funcionarios", async (tela, p) => {
  const f = await d.funcionario(Number(p.id));
  if (!f) { tela.innerHTML = "<h1>Não encontrado</h1>"; return; }
  await formFuncionario(tela, f, false);
});

// ------------------------------------------------------------- usuários do Siscomsoft sugeridos

rota("funcionarios/sugeridos", "Usuários do Siscomsoft sugeridos", "funcionarios", async (tela) => {
  const lista = (await d.funcionarios()).filter((f) => f.usuario_sugerido);
  tela.innerHTML = html`${submenu("cadastro")}<h1>Usuários do Siscomsoft sugeridos</h1>
    <p class="nota" style="text-align:left">A importação do cadastro sugeriu o usuário do Siscomsoft de cada funcionário (pelo nome). Confirme ou descarte.</p>
    ${lista.length ? cru(html`<table class="tabela"><thead><tr><th>Funcionário</th><th>Usuário atual</th><th>Sugerido</th><th></th></tr></thead><tbody>
      ${lista.map((f) => cru(html`<tr><td>${f.nome}</td><td>${f.usuario_siscomsoft || "—"}</td><td><b>${f.usuario_sugerido}</b></td>
        <td>${sessao.podeEditar() ? cru(html`<button class="botao-pequeno destaque" data-decidir="${f.id}" data-sim="1">Confirmar</button> <button class="botao-pequeno" data-decidir="${f.id}" data-sim="">Descartar</button>`) : ""}</td></tr>`))}
      </tbody></table>`) : cru('<p class="nota">Nenhuma sugestão pendente.</p>')}`;
  $$("[data-decidir]", tela).forEach((b) => { b.onclick = () => acao(b, async () => { await d.decidirSugestao(Number(b.dataset.decidir), !!b.dataset.sim); ir("funcionarios/sugeridos"); }); });
});

// ------------------------------------------------------------- auditoria

rota("funcionarios/auditoria", "Auditoria — funcionários", "funcionarios", async (tela) => {
  if (!["ADMIN", "GESTOR"].includes(sessao.usuario.perfil)) { tela.innerHTML = "<h1>Sem acesso</h1>"; return; }
  const itens = (await Promise.all(["funcionario", "ocorrencia", "escala", "vinculo_vale"].map((e) => d.auditoria(e)))).flat()
    .sort((a, b) => (a.em < b.em ? 1 : -1)).slice(0, 1000);
  const nomes = Object.fromEntries((await d.funcionarios()).map((f) => [String(f.id), f.nome]));
  tela.innerHTML = html`${submenu("auditoria")}<h1>Auditoria</h1><p class="nota" style="text-align:left">Últimas ${itens.length} alterações em funcionários, ocorrências e escala.</p>${tabelaAuditoria(itens, nomes)}`;
});

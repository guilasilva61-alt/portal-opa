// Gestão de Folha — telas (porta de web/folha.py, web/folha_ods.py, templates/folha/* e admin/empresas).
// Acesso: ADMIN e quem tem o módulo Folha (o menu e as regras do Firestore garantem).
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, pedirTexto, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import { hojeIso } from "../../util.js";
import { reaisPorExtenso } from "../../rh/extenso.js";
import * as fd from "../funcionarios/dados.js";
import * as d from "./dados.js";
import { Planilha, dinheiro, baixar } from "../../ods.js";

const R = d.reais;
const rs = (c) => (c === null || c === undefined ? "—" : R(c));
const LARANJA = "#FDEBD3";
const diaBr = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}` : "");

function compDe(q) {
  try { return d.compValida(q.comp || "", hojeIso()); } catch { avisar("Competência inválida (use AAAA-MM).", "erro"); return hojeIso().slice(0, 7); }
}
function submenu(ativo, comp) {
  const it = (cam, rot, chave) => cru(html`<a href="#/${cam}" class="${ativo === chave ? "ativo" : ""}">${rot}</a>`);
  return cru(html`<nav class="submenu nao-imprimir">${it(`folha?comp=${comp}`, "🧾 Lançamento do mês", "lancamento")}
    ${it(`folha/resumo?comp=${comp}`, "📊 Resumo do mês", "resumo")}${it("folha/cadastro", "👤 Cadastro da folha", "cadastro")}
    ${sessao.eAdmin() ? it("folha/empresas", "🏢 Empresas", "empresas") : ""}</nav>`);
}
/** Funcionários ativos na competência, com salário/empresa pagadora/CPF. */
async function funcsDaCompetencia(comp) {
  const [ini, fim] = d.limites(comp);
  return d.comDadosFolha(await fd.funcionarios({ ativosEm: [ini, fim] }));
}
const empresasPorNome = async () => Object.fromEntries((await d.empresas()).map((e) => [e.nome, e]));
const statusSelo = (l) => cru(html`<span class="selo-status st-${d.STATUS_TXT[l.status]}">${d.STATUS_TXT[l.status]}</span>`);

/** Conta da gratificação na tela (só para conferir; quem vale é o que é salvo). */
function numDigitado(v) {
  v = String(v || "").replace(/\s|R\$/g, "");
  if (!v) return null;
  if (v.includes(",")) v = v.replace(/\./g, "").replace(",", ".");
  const n = Number(v);
  return isNaN(n) ? null : Math.round(n * 100);
}
const fmtSinal = (c) => (c < 0 ? "-" : "") + R(Math.abs(c));

// ------------------------------------------------------------- lançamento do mês (grade)

rota("folha", "Folha — lançamento do mês", "folha", async (tela, _p, q) => {
  const comp = compDe(q);
  const funcs = await funcsDaCompetencia(comp);
  const lancs = Object.fromEntries((await d.lancamentos(comp)).map((l) => [l.funcionario_id, l]));
  const emps = await empresasPorNome();
  const [vales, ocs] = await d.informacoes(comp);
  const linhas = funcs.map((f) => {
    const l = lancs[f.id] || null, emp = emps[f.empresa_pagadora || ""] || null;
    return { f, l, grat: d.gratificacao(l), pend: l ? d.pendencias(l, f, emp) : [], vales: vales[f.id], ocs: ocs[f.id] || {} };
  });
  const tot = { total: linhas.reduce((s, x) => s + (x.l ? x.l.total || 0 : 0), 0), folha: linhas.reduce((s, x) => s + (x.l ? x.l.folha || 0 : 0), 0),
    grat: linhas.reduce((s, x) => s + (x.grat && x.grat > 0 ? x.grat : 0), 0) };
  const nEmitidos = linhas.filter((x) => x.l && x.l.status !== "rascunho").length;
  const ct = d.compTxt(comp);
  tela.innerHTML = html`${submenu("lancamento", comp)}
    <div class="barra-mes"><a class="botao-pequeno" href="#/folha?comp=${d.compVizinha(comp, -1)}" title="Mês anterior">‹</a>
      <h1 class="titulo-mes">Gratificações — ${ct}</h1>
      <a class="botao-pequeno" href="#/folha?comp=${d.compVizinha(comp, 1)}" title="Próximo mês">›</a>
      <label class="em-linha">Competência <input type="month" id="comp" value="${comp}"></label></div>
    <div class="botoes-linha nao-imprimir">
      <button class="botao-pequeno" type="button" id="copiar" title="Copia o total e os motivos; a folha fica em branco">⧉ Copiar mês anterior</button>
      <button class="botao-pequeno destaque" type="button" id="emitir-todos">✔ Emitir todos os prontos</button>
      ${nEmitidos ? cru(html`<button class="botao-pequeno" type="button" id="imprimir-todos">🖨 Imprimir recibos do mês (${nEmitidos})</button>`) : ""}
      <a class="botao-pequeno" href="#/folha/resumo?comp=${comp}">📊 Resumo</a></div>
    <p class="nota" style="text-align:left"><b>Gratificação = valor total a receber − valor pago na folha (líquido).</b>
      O valor da folha muda todo mês (horas extras, faltas, descontos): digite o do mês; o salário em carteira aparece só como referência.
      Vales e ocorrências aparecem só para informação — <b>nada é descontado automaticamente</b>.</p>
    <form id="form-folha"><div class="rolagem"><table class="tabela folha-grade">
      <thead><tr><th>Funcionário</th><th>Salário em carteira<br><small>(referência)</small></th><th>Valor total a receber</th>
        <th>Valor pago na folha<br><small>(líquido do mês)</small></th><th>Gratificação</th><th>Motivos</th><th>Informações do mês</th><th>Situação</th><th></th></tr></thead>
      <tbody>${linhas.length ? linhas.map((x) => {
        const { f, l } = x, editavel = !l || l.status === "rascunho";
        return cru(html`<tr class="${l && l.status !== "rascunho" ? "linha-emitida" : ""}" data-linha>
          <td><b><a href="#/folha/f/${f.id}?comp=${comp}">${f.nome}</a></b><br><small class="nota">${f.empresa_pagadora || "sem empresa pagadora"}</small></td>
          <td class="num nota">${rs(f.salario_carteira)}</td>
          ${editavel ? cru(html`<td><input class="campo-texto campo-curto num" name="total_${f.id}" inputmode="decimal" data-total value="${l && l.total !== null ? R(l.total) : ""}" placeholder="0,00"></td>
            <td><input class="campo-texto campo-curto num" name="folha_${f.id}" inputmode="decimal" data-folha value="${l && l.folha !== null ? R(l.folha) : ""}" placeholder="0,00"></td>`)
            : cru(html`<td class="num">${R(l.total)}</td><td class="num">${R(l.folha)}</td>`)}
          <td class="num"><b data-grat class="${x.grat !== null && x.grat <= 0 ? "classe-problema" : ""}">${x.grat !== null ? R(x.grat) : "—"}</b></td>
          <td>${l && l.motivos.length ? cru(l.motivos.map((m) => html`<small>${m.motivo} ${R(m.valor)}</small>`).join("<br>")) : x.grat && x.grat > 0 ? cru('<small class="nota">Complemento (sem motivo)</small>') : ""}</td>
          <td><small>${x.vales ? cru(html`🧾 ${x.vales.qtd} vale(s) funcionário: R$ ${R(x.vales.valor)}<br>`) : ""}${cru(Object.entries(x.ocs).map(([t, n]) => html`⚠ ${n} ${t}`).join("<br>"))}
            ${!x.vales && !Object.keys(x.ocs).length ? cru('<span class="nota">—</span>') : ""}</small></td>
          <td>${!l ? cru('<span class="nota">sem lançamento</span>') : cru(html`${statusSelo(l)}${l.numero && l.status !== "rascunho" ? cru(html` <small class="nota">nº ${d.numeroTxt(l.numero, l.ano_numero)}</small>`) : ""}
            ${cru(x.pend.map((p) => html`<br><small class="classe-problema">${p}</small>`).join(""))}`)}</td>
          <td class="acoes"><a class="botao-pequeno" href="#/folha/f/${f.id}?comp=${comp}">${editavel ? "Motivos / emitir" : "Abrir"}</a>
            ${l && l.status !== "rascunho" ? cru(html`<button class="botao-pequeno" type="button" data-recibo="${l.id}">🖨 Recibo</button>`) : ""}</td></tr>`);
      }) : cru(html`<tr><td colspan="9" class="nota">Nenhum funcionário ativo em ${ct}.</td></tr>`)}</tbody>
      <tfoot><tr class="total"><td colspan="2"><b>Total</b></td><td class="num">${R(tot.total)}</td><td class="num">${R(tot.folha)}</td>
        <td class="num"><b>${R(tot.grat)}</b></td><td colspan="4"></td></tr></tfoot></table></div>
      <button class="botao-grande" type="submit">Salvar valores</button></form>`;
  $("#comp", tela).onchange = (e) => { if (e.target.value) ir(`folha?comp=${e.target.value}`); };
  $$("tr[data-linha]", tela).forEach((tr) => {
    const t = $("[data-total]", tr), f = $("[data-folha]", tr), g = $("[data-grat]", tr);
    if (!t || !f) return;
    const calc = () => { const a = numDigitado(t.value), b = numDigitado(f.value);
      if (a === null || b === null) { g.textContent = "—"; return; }
      g.textContent = fmtSinal(a - b); g.classList.toggle("classe-problema", a - b <= 0); };
    t.addEventListener("input", calc); f.addEventListener("input", calc);
  });
  const form = $("#form-folha", tela);
  form.onsubmit = (ev) => { ev.preventDefault(); acao($('button[type="submit"]', form), async () => {
    const erros = [];
    let n = 0;
    for (const f of funcs) {
      const tt = form[`total_${f.id}`], ft = form[`folha_${f.id}`];
      if (!tt && !ft) continue;
      const l = await d.doFuncionario(f.id, comp);
      if (l && l.status !== "rascunho") continue;
      const [total, e1] = d.lerDinheiro(tt ? tt.value : "", `${f.nome} — total`);
      const [folha, e2] = d.lerDinheiro(ft ? ft.value : "", `${f.nome} — folha`);
      if (e1 || e2) { erros.push(...[e1, e2].filter(Boolean)); continue; }
      if (!l && total === null && folha === null) continue;
      n++;
      if (l && l.total === total && l.folha === folha) continue;      // nada mudou: não gasta gravação
      await d.salvarValores(f.id, comp, total, folha);
    }
    erros.forEach((e) => avisarDepois(e, "erro"));
    avisarDepois(`Valores salvos (${n} funcionário(s)).`);
    ir(`folha?comp=${comp}`);
  }); };
  $("#copiar", tela).onclick = (e) => acao(e.currentTarget, async () => {
    const ant = d.compVizinha(comp, -1), ativos = new Set(funcs.map((f) => f.id));
    let n = 0;
    for (const l of await d.lancamentos(ant)) {
      if (ativos.has(l.funcionario_id) && !(await d.doFuncionario(l.funcionario_id, comp))) {
        await d.salvarValores(l.funcionario_id, comp, l.total ?? null, null, l.motivos.map((m) => [m.motivo, m.valor]));
        n++;
      }
    }
    avisarDepois(n ? `${n} lançamento(s) copiado(s) de ${d.compTxt(ant)} — digite o valor pago na folha de cada um.` : `Nada para copiar de ${d.compTxt(ant)}.`, n ? "ok" : "aviso");
    ir(`folha?comp=${comp}`);
  });
  $("#emitir-todos", tela).onclick = (e) => acao(e.currentTarget, async () => {
    let ok = 0, falhas = 0;
    const emp = await empresasPorNome();
    const porId = Object.fromEntries((await d.comDadosFolha(await fd.funcionarios())).map((f) => [f.id, f]));
    for (const l of await d.lancamentos(comp)) {
      if (l.status !== "rascunho") continue;
      const f = porId[l.funcionario_id];
      if (!f || d.pendencias(l, f, emp[f.empresa_pagadora || ""]).length) { falhas++; continue; }
      await emitirUm(l, f, emp[f.empresa_pagadora]);
      ok++;
    }
    avisarDepois(`${ok} recibo(s) emitido(s).` + (falhas ? ` ${falhas} com pendência (veja a coluna Situação).` : ""), ok ? "ok" : "aviso");
    ir(`folha?comp=${comp}`);
  });
  const bi = $("#imprimir-todos", tela);
  if (bi) bi.onclick = (e) => acao(e.currentTarget, () => imprimirLote(comp));
  $$("[data-recibo]", tela).forEach((b) => { b.onclick = () => acao(b, () => imprimirUm(Number(b.dataset.recibo))); });
});

/** Emite um rascunho sem pendências (recibo congelado com nome, CPF, empresa, valores e motivos). */
async function emitirUm(l, f, emp) {
  const g = d.gratificacao(l);
  const motivos = l.motivos.length ? l.motivos.map((m) => [m.motivo, m.valor]) : [["Complemento", g]];
  const ano = Number(l.competencia.slice(0, 4));
  const recibo = { funcionario: f.nome, cpf: d.fmtCpf(f.cpf || ""), empresa: emp.nome, razao_social: emp.razao_social, cnpj: emp.cnpj, cidade: emp.cidade || "",
    competencia: l.competencia, competencia_txt: d.compTxt(l.competencia), total: l.total, folha: l.folha, gratificacao: g, extenso: reaisPorExtenso(g),
    motivos: motivos.map(([m, v]) => ({ motivo: m, valor: v })), emitido_em: horaLocal(), emitido_por: sessao.usuario.nome };
  return [await d.emitir(l.id, emp.id, ano, recibo, motivos), ano];
}
/** "AAAA-MM-DDTHH:MM:SS" no horário do computador (como o datetime.now() do portal antigo). */
function horaLocal() {
  const t = new Date(), z = (n) => String(n).padStart(2, "0");
  return `${t.getFullYear()}-${z(t.getMonth() + 1)}-${z(t.getDate())}T${z(t.getHours())}:${z(t.getMinutes())}:${z(t.getSeconds())}`;
}

// ------------------------------------------------------------- um funcionário na competência

rota("folha/f/:fid", "Folha — funcionário", "folha", async (tela, p, q) => {
  const comp = compDe(q), fid = Number(p.fid);
  const f0 = await fd.funcionario(fid);
  if (!f0) { tela.innerHTML = "<h1>Funcionário não encontrado</h1>"; return; }
  const [f] = await d.comDadosFolha([f0]);
  const cfg = await d.cfgFolha();
  const l = await d.doFuncionario(fid, comp);
  const emp = (await empresasPorNome())[f.empresa_pagadora || ""] || null;
  const [vales, ocs] = await d.informacoes(comp);
  const vf = vales[fid], of = ocs[fid] || {};
  const g = d.gratificacao(l), pend = l ? d.pendencias(l, f, emp) : [];
  const historico = l ? await fd.auditoria("lancamento_folha", l.id) : [];
  const ct = d.compTxt(comp);
  const atuais = l ? l.motivos : [];
  tela.innerHTML = html`${submenu("lancamento", comp)}
    <div class="barra-acoes"><div><a class="botao-pequeno" href="#/folha?comp=${comp}">← ${ct}</a>
      <a class="botao-pequeno" href="#/folha/historico/${fid}">Histórico do funcionário</a></div></div>
    <h1>${f.nome} — ${ct}</h1>
    <p class="periodo"><span>Empresa pagadora: <b>${f.empresa_pagadora || "—"}</b>${emp && emp.cnpj ? ` (CNPJ ${emp.cnpj})` : ""}</span>
      <span>Salário em carteira (referência): <b>${rs(f.salario_carteira)}</b></span>
      ${f.cpf ? cru(html`<span class="nao-imprimir">CPF ${d.fmtCpf(f.cpf)}</span>`) : ""}
      ${l ? cru(html`<span>Situação: ${statusSelo(l)}${l.numero && l.status !== "rascunho" ? ` recibo nº ${d.numeroTxt(l.numero, l.ano_numero)}` : ""}</span>`) : ""}</p>
    ${vf || Object.keys(of).length ? cru(html`<p class="faixa amarela">Só para informação (nada é descontado):
      ${vf ? `${vf.qtd} vale(s) funcionário no mês, R$ ${R(vf.valor)}.` : ""}${Object.entries(of).map(([t, n], i, a) => ` ${n} ${t}${i < a.length - 1 ? ";" : "."}`).join("")}</p>`) : ""}
    ${!l || l.status === "rascunho" ? cru(html`<form class="form-grade" id="form-detalhe">
      <label>Valor total a receber <input class="campo-texto num" name="total" inputmode="decimal" data-total required value="${l && l.total !== null ? R(l.total) : ""}" placeholder="0,00"></label>
      <label>Valor pago na folha (líquido deste mês) <input class="campo-texto num" name="folha" inputmode="decimal" data-folha required value="${l && l.folha !== null ? R(l.folha) : ""}" placeholder="0,00"></label>
      <div><b>Gratificação</b><div class="valor-grande" data-grat>${g !== null ? R(g) : "—"}</div></div>
      <div class="largo"><h2>Motivos da gratificação</h2>
        <p class="nota" style="text-align:left">A soma dos motivos tem que ser igual à gratificação. Sem nenhum motivo, o recibo sai com “Complemento” no valor total.</p>
        <table class="tabela motivos-tabela"><thead><tr><th>Motivo</th><th>Valor</th></tr></thead><tbody>
        ${Array.from({ length: 6 }, (_, i) => { const m = atuais[i]; return cru(html`<tr><td><select class="campo-texto" name="motivo_${i}"><option value="">—</option>
          ${cfg.motivos.map((x) => cru(html`<option ${cru(m && m.motivo === x ? "selected" : "")}>${x}</option>`))}</select></td>
          <td><input class="campo-texto campo-curto num" name="valor_${i}" inputmode="decimal" data-motivo value="${m ? R(m.valor) : ""}" placeholder="0,00"></td></tr>`); })}
        </tbody><tfoot><tr><td><b>Soma dos motivos</b></td><td class="num"><b data-soma>—</b> <small data-confere></small></td></tr></tfoot></table></div>
      ${cru(pend.map((x) => html`<p class="largo classe-problema">⚠ ${x}</p>`).join(""))}
      <div class="largo botoes-linha"><button class="botao-pequeno" type="submit">Salvar</button>
        <button class="botao-grande" type="submit" data-emitir>Salvar e emitir recibo</button></div></form>`)
    : cru(html`<div class="dinheiro-box"><p class="dinheiro-conta">Total R$ <b>${R(l.total)}</b> − folha R$ <b>${R(l.folha)}</b> = gratificação R$ <b>${R(g)}</b></p>
        <ul>${l.motivos.map((m) => cru(html`<li>${m.motivo}: R$ ${R(m.valor)}</li>`))}</ul>
        <div class="botoes-linha"><button class="botao-grande baixar" type="button" id="recibo">🖨 Imprimir recibo</button></div></div>
      <h2>Assinatura</h2>
      ${l.status === "assinado" ? cru(html`<p><span class="selo ok">ASSINADO</span> em ${diaBr(l.assinado_em)} por ${l.assinado_por}
        ${l.anexo ? cru(html` · <button type="button" class="botao-pequeno" id="ver-anexo">ver via da loja (${l.anexo_nome})</button>`) : ""}</p>`) : ""}
      <form id="form-assinado" class="em-linha"><label>Foto/PDF da via da loja assinada (opcional) <input type="file" name="anexo" accept=".pdf,.jpg,.jpeg,.png,.webp"></label>
        <button class="botao-pequeno destaque" type="submit">${l.status === "assinado" ? "Trocar anexo" : "Marcar como ASSINADO"}</button></form>
      <p class="nao-imprimir"><button class="botao-pequeno" type="button" id="rascunho">Voltar para rascunho (corrigir valores)</button></p>`)}
    ${l ? cru('<p class="nao-imprimir"><button class="botao-pequeno perigo" type="button" id="excluir">Excluir este lançamento</button></p>') : ""}
    ${historico.length ? cru(html`<h2>Histórico de alterações</h2><ul class="eventos">${historico.map((a) => cru(html`<li>${diaBr(a.em)} ${a.em.slice(11, 16)} — <b>${a.por}</b>: ${a.acao.replace(/_/g, " ")}
      ${a.detalhe && a.detalhe.depois && typeof a.detalhe.depois.motivo === "string" ? ` — ${a.detalhe.depois.motivo}` : ""}</li>`))}</ul>`) : ""}`;
  const voltar = () => ir(`folha/f/${fid}?comp=${comp}`);
  const form = $("#form-detalhe", tela);
  if (form) {
    const calc = () => {
      const a = numDigitado($("[data-total]", form).value), b = numDigitado($("[data-folha]", form).value);
      const gg = a === null || b === null ? null : a - b;
      $("[data-grat]", form).textContent = gg === null ? "—" : fmtSinal(gg);
      let soma = 0, algum = false;
      $$("[data-motivo]", form).forEach((i) => { const v = numDigitado(i.value); if (v !== null) { soma += v; algum = true; } });
      $("[data-soma]", form).textContent = algum ? fmtSinal(soma) : "—";
      const c = $("[data-confere]", form);
      c.textContent = !algum ? "(vai como Complemento)" : gg !== null && soma === gg ? "✓ confere" : "✗ não confere com a gratificação";
      c.className = !algum ? "nota" : gg !== null && soma === gg ? "classe-ok" : "classe-problema";
    };
    form.addEventListener("input", calc); calc();
    form.onsubmit = (ev) => { ev.preventDefault(); const emitirDepois = !!(ev.submitter && ev.submitter.dataset.emitir !== undefined);
      acao(ev.submitter || $('button[type="submit"]', form), async () => {
        const atual = await d.doFuncionario(fid, comp);
        if (atual && atual.status !== "rascunho") { avisarDepois("Recibo já emitido: volte para rascunho para alterar.", "erro"); voltar(); return; }
        const [total, e1] = d.lerDinheiro(form.total.value, "Total");
        const [folha, e2] = d.lerDinheiro(form.folha.value, "Folha");
        const erros = [e1, e2].filter(Boolean), motivos = [];
        for (let i = 0; i < 6; i++) {
          const m = form[`motivo_${i}`].value.trim();
          const [v, e] = d.lerDinheiro(form[`valor_${i}`].value, `Motivo ${i + 1}`);
          if (e) erros.push(e);
          else if (m && v) { if (!cfg.motivos.includes(m)) erros.push(`Motivo inválido: ${m}`); else motivos.push([m, v]); }
        }
        if (erros.length) { erros.forEach((x) => avisar(x, "erro")); return; }
        await d.salvarValores(fid, comp, total, folha, motivos);
        avisarDepois("Salvo.");
        if (emitirDepois) await tentarEmitir(fid, comp);
        voltar();
      }); };
  }
  const br = $("#recibo", tela);
  if (br) br.onclick = (e) => acao(e.currentTarget, () => imprimirUm(l.id));
  const va = $("#ver-anexo", tela);
  if (va) va.onclick = (e) => acao(e.currentTarget, () => fd.abrirAnexo(l.anexo, "folha_anexos"));
  const fa = $("#form-assinado", tela);
  if (fa) fa.onsubmit = (ev) => { ev.preventDefault(); acao($("button", fa), async () => {
    const arq = fa.anexo.files[0];
    let id = null, nome = null;
    if (arq) {
      const [i, n, erro] = await fd.salvarAnexo(arq, (await fd.cfgRH()).anexo_max_mb, "folha_anexos");
      if (erro) { avisar(erro.replace(/^Anexo/, "Via da loja"), "erro"); return; }
      [id, nome] = [i, n];
    }
    await d.marcarAssinado(l.id, id, nome);
    avisarDepois("Recibo marcado como ASSINADO." + (id ? " Via da loja anexada." : ""));
    voltar();
  }); };
  const bv = $("#rascunho", tela);
  if (bv) bv.onclick = (e) => acao(e.currentTarget, async () => {
    const motivo = await pedirTexto("Motivo para voltar a rascunho (o nº do recibo fica guardado para a reemissão):", { rotulo: "Voltar para rascunho" });
    if (!motivo) return;
    await d.voltarRascunho(l.id, motivo.slice(0, 300));
    avisarDepois("Voltou para rascunho (o nº do recibo fica guardado para a reemissão).");
    voltar();
  });
  const bx = $("#excluir", tela);
  if (bx) bx.onclick = (e) => acao(e.currentTarget, async () => {
    const motivo = await pedirTexto("Motivo da exclusão (obrigatório — fica na auditoria):", { rotulo: "Excluir" });
    if (!motivo) return;
    await d.excluir(l.id, motivo.slice(0, 300));
    avisarDepois("Lançamento excluído (fica na auditoria).");
    ir(`folha?comp=${comp}`);
  });
});

async function tentarEmitir(fid, comp) {
  const l = await d.doFuncionario(fid, comp);
  const [f] = await d.comDadosFolha([await fd.funcionario(fid)]);
  const emp = (await empresasPorNome())[f.empresa_pagadora || ""] || null;
  if (l.status !== "rascunho") { avisarDepois("Este recibo já foi emitido.", "aviso"); return; }
  const p = d.pendencias(l, f, emp);
  if (p.length) { p.forEach((x) => avisarDepois(`Não emitido: ${x}`, "erro")); return; }
  const [n, ano] = await emitirUm(l, f, emp);
  avisarDepois(`Recibo nº ${d.numeroTxt(n, ano)} emitido para ${f.nome}.`);
}

// ------------------------------------------------------------- recibos (impressão)

const reciboDe = (l) => ({ ...l.recibo, numero_txt: d.numeroTxt(l.recibo.numero, l.recibo.ano) });
async function imprimirUm(lid) {
  const l = await d.lancamento(lid);
  if (!l || l.status === "rascunho" || !l.recibo) throw new Error("O recibo ainda não foi emitido.");
  const r = reciboDe(l);
  janelaRecibos([r], (await d.cfgFolha()).vias, `Recibo ${r.numero_txt}`);
}
async function imprimirLote(comp, empresa = "") {
  let itens = (await d.lancamentos(comp)).filter((l) => l.status !== "rascunho" && l.recibo).map(reciboDe);
  if (empresa) itens = itens.filter((r) => r.empresa === empresa);
  itens.sort((a, b) => (a.empresa < b.empresa ? -1 : a.empresa > b.empresa ? 1 : a.numero - b.numero));
  if (!itens.length) { avisar("Nenhum recibo emitido nesta competência.", "aviso"); return; }
  janelaRecibos(itens, (await d.cfgFolha()).vias, `Recibos — ${d.compTxt(comp)}`);
}
export function paginasDeRecibos(recibos, vias) {
  if (vias === 2) return recibos.map((r) => [[r, "VIA DO FUNCIONÁRIO"], [r, "VIA DA LOJA"]]);
  const p = [];
  for (let i = 0; i < recibos.length; i += 2) p.push(recibos.slice(i, i + 2).map((r) => [r, "VIA DA LOJA"]));
  return p;
}
export function htmlRecibos(recibos, vias, titulo, logo) {
  const via = (r, qual) => html`<section class="via"><div class="via-cab"><img src="${logo}" alt="OPA">
      <div class="empresa"><b>${r.razao_social}</b><br>CNPJ ${r.cnpj}</div>
      <div class="num-recibo">Recibo nº<b>${r.numero_txt}</b><span class="qual-via">${qual}</span></div></div>
    <h1>RECIBO DE GRATIFICAÇÃO</h1><div class="valor">R$ ${R(r.gratificacao)}</div>
    <p class="texto">Recebi de <b>${r.razao_social}</b>, CNPJ <b>${r.cnpj}</b>, a importância de <b>R$ ${R(r.gratificacao)} (${r.extenso})</b>,
      referente a gratificação da competência <b>${r.competencia_txt.toLowerCase()}</b>.</p>
    <table><thead><tr><th>Motivo</th><th>Valor (R$)</th></tr></thead><tbody>
      ${r.motivos.map((m) => cru(html`<tr><td>${m.motivo}</td><td class="v">${R(m.valor)}</td></tr>`))}
      <tr class="tot"><td>Total da gratificação</td><td class="v">${R(r.gratificacao)}</td></tr></tbody></table>
    <p class="func"><b>Funcionário(a):</b> ${r.funcionario}${r.cpf ? cru(html` — <b>CPF:</b> ${r.cpf}`) : ""}</p>
    <div class="rodape"><p class="func">Data de recebimento: ____/____/________</p>
      <div class="linhas"><div>Assinatura do(a) funcionário(a)</div><div>${r.razao_social}</div></div>
      <div class="local"><span>${r.cidade || "______________________"}, ${diaBr(r.emitido_em)} (emissão)</span></div>
      <div class="assinatura-sistema">Desenvolvido por Guilherme Silva</div></div></section>`;
  const paginas = paginasDeRecibos(recibos, vias);
  return html`<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><title>${titulo}</title><style>
    @page { size: A4 portrait; margin: 8mm; } * { box-sizing: border-box; -webkit-print-color-adjust: exact; print-color-adjust: exact; }
    body { margin: 0; font-family: Calibri, "Segoe UI", Arial, sans-serif; color: #111; background: #fff; font-size: 10.5pt; }
    .pagina { width: 194mm; height: 281mm; margin: 0 auto; display: flex; flex-direction: column; page-break-after: always; break-after: page; }
    .pagina:last-child { page-break-after: auto; break-after: auto; }
    .via { flex: 0 0 136mm; height: 136mm; border: 0.8pt solid #333; border-radius: 3mm; padding: 5mm 7mm; display: flex; flex-direction: column; }
    .via-cab { display: flex; align-items: center; gap: 4mm; border-bottom: 2pt solid #f07c00; padding-bottom: 2mm; } .via-cab img { height: 15mm; }
    .empresa { flex: 1; line-height: 1.3; } .empresa b { font-size: 11.5pt; } .num-recibo { text-align: right; font-size: 9.5pt; } .num-recibo b { font-size: 13pt; display: block; }
    .qual-via { display: inline-block; margin-top: 1mm; padding: .5mm 3mm; border-radius: 2mm; font-weight: 800; font-size: 8.5pt; background: #f07c00; color: #fff; letter-spacing: .4px; }
    h1 { text-align: center; font-size: 15pt; margin: 3mm 0 2mm; letter-spacing: 1px; } .valor { text-align: center; font-size: 14pt; font-weight: 800; margin-bottom: 2mm; }
    .texto { text-align: justify; line-height: 1.5; margin: 0 0 2.5mm; } table { border-collapse: collapse; width: 70%; margin: 0 auto 2mm; }
    th, td { border: 0.5pt solid #888; padding: .8mm 2mm; font-size: 10pt; } th { background: #fdebd3; } td.v { text-align: right; white-space: nowrap; }
    tr.tot td { font-weight: 800; background: #f3f3f3; } .func { margin: 1mm 0 0; } .rodape { margin-top: auto; }
    .linhas { display: flex; gap: 12mm; margin-top: 9mm; } .linhas div { flex: 1; border-top: 0.7pt solid #000; padding-top: 1mm; text-align: center; font-size: 9pt; }
    .local { margin-top: 3mm; font-size: 9.5pt; display: flex; justify-content: space-between; } .assinatura-sistema { color: #a0a0a0; font-size: 6.5pt; text-align: right; margin-top: 1mm; }
    .corte { height: 9mm; display: flex; align-items: center; gap: 2mm; color: #555; font-size: 9pt; } .corte::before, .corte::after { content: ""; flex: 1; border-top: 1pt dashed #555; }
    .barra { background: #222; color: #fff; padding: 8px 12px; display: flex; gap: 10px; align-items: center; font-family: "Segoe UI", Arial, sans-serif; font-size: 14px; }
    .barra button { font-size: 14px; padding: 5px 12px; border-radius: 6px; border: 0; background: #f07c00; color: #fff; font-weight: 700; cursor: pointer; }
    .barra small { color: #ddd; } @media print { .barra { display: none; } }</style></head><body>
    <div class="barra"><button type="button" onclick="window.print()">🖨 Imprimir / Salvar PDF</button>
      <span>${recibos.length} recibo(s) — ${vias === 1 ? "2 por página, via da loja" : "um por página, duas vias"}</span>
      <small>Se as cores não saírem, marque “Gráficos de plano de fundo” na janela de impressão.</small></div>
    ${paginas.map((pg) => cru(html`<div class="pagina">${pg.map(([r, selo], i) => cru((i ? '<div class="corte" aria-label="linha de corte">✂ corte aqui</div>' : "") + via(r, selo)))}</div>`))}
    </body></html>`;
}
function janelaRecibos(recibos, vias, titulo) {
  const w = window.open("", "_blank");
  if (!w) { avisar("O navegador bloqueou a janela do recibo. Permita janelas (pop-ups) para este site.", "erro"); return; }
  w.document.open(); w.document.write(htmlRecibos(recibos, vias, titulo, new URL("img/logo-opa.png", location.href).href)); w.document.close();
}

// ------------------------------------------------------------- cadastro da folha

rota("folha/cadastro", "Folha — cadastro", "folha", async (tela) => {
  const emps = await d.empresas();
  const funcs = await d.comDadosFolha(await fd.funcionarios({ incluirDesligados: false }));
  const comp = hojeIso().slice(0, 7);
  tela.innerHTML = html`${submenu("cadastro", comp)}<h1>Cadastro da folha</h1>
    <p class="nota" style="text-align:left">Dados usados só na Gestão de Folha (não aparecem na tela comum de funcionários).
      O <b>salário em carteira</b> é só referência: o valor pago na folha é digitado todo mês no lançamento. O CPF é opcional e só sai no recibo.</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Funcionário</th><th>Empresa (cadastro)</th><th>Empresa pagadora</th><th>Salário em carteira</th><th>CPF</th><th></th></tr></thead>
    <tbody>${funcs.length ? funcs.map((f) => cru(html`<tr id="f${f.id}" data-fid="${f.id}">
      <td><b>${f.nome}</b>${f.apelido ? cru(html` <small class="nota">(${f.apelido})</small>`) : ""}<br><a class="nota" href="#/folha/historico/${f.id}">histórico</a></td>
      <td>${f.empresa}</td>
      <td><select class="campo-texto" name="empresa_pagadora"><option value="">— escolha —</option>${emps.map((e) => cru(html`<option ${cru(e.nome === (f.empresa_pagadora || "") ? "selected" : "")}>${e.nome}</option>`))}</select></td>
      <td><input class="campo-texto campo-curto" name="salario_carteira" inputmode="decimal" value="${f.salario_carteira !== null ? R(f.salario_carteira) : ""}" placeholder="0,00"></td>
      <td><input class="campo-texto campo-curto" name="cpf" value="${d.fmtCpf(f.cpf)}" maxlength="14" placeholder="opcional"></td>
      <td><button class="botao-pequeno destaque" type="button" data-salvar>Salvar</button></td></tr>`)) : cru('<tr><td colspan="6" class="nota">Nenhum funcionário ativo.</td></tr>')}</tbody></table></div>`;
  $$("[data-salvar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const tr = b.closest("tr"), fid = Number(tr.dataset.fid), f = funcs.find((x) => x.id === fid);
    const [sal, e] = d.lerDinheiro($('[name="salario_carteira"]', tr).value, "Salário em carteira");
    const emp = $('[name="empresa_pagadora"]', tr).value;
    const cpfTxt = $('[name="cpf"]', tr).value, cpf = cpfTxt.replace(/\D/g, "");
    const erros = e ? [e] : [];
    if (emp && !emps.some((x) => x.nome === emp)) erros.push("Empresa pagadora inválida.");
    if (cpf && !d.cpfValido(cpf)) erros.push(`CPF inválido: ${cpfTxt}`);
    if (erros.length) { erros.forEach((x) => avisar(x, "erro")); return; }
    await d.alterarDadosFolha(fid, { salario_carteira: sal, empresa_pagadora: emp, cpf });
    avisar(`Dados da folha de ${f.nome} salvos.`);
  }); });
});

// ------------------------------------------------------------- histórico do funcionário

rota("folha/historico/:fid", "Folha — histórico", "folha", async (tela, p) => {
  const fid = Number(p.fid);
  const f0 = await fd.funcionario(fid);
  if (!f0) { tela.innerHTML = "<h1>Funcionário não encontrado</h1>"; return; }
  const [f] = await d.comDadosFolha([f0]);
  const itens = await d.lancamentosDoFuncionario(fid);
  tela.innerHTML = html`${submenu("cadastro", hojeIso().slice(0, 7))}<h1>Histórico — ${f.nome}</h1>
    <p class="periodo"><span>Empresa pagadora: <b>${f.empresa_pagadora || "—"}</b></span><span>Salário em carteira: <b>${rs(f.salario_carteira)}</b></span>
      ${f.cpf ? cru(html`<span class="nao-imprimir">CPF ${d.fmtCpf(f.cpf)}</span>`) : ""}</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Competência</th><th>Total</th><th>Folha</th><th>Gratificação</th><th>Motivos</th><th>Situação</th><th>Recibo</th><th></th></tr></thead>
    <tbody>${itens.length ? itens.map((l) => { const g = d.gratificacao(l); return cru(html`<tr><td><b>${d.compTxt(l.competencia)}</b></td>
      <td class="num">${rs(l.total)}</td><td class="num">${rs(l.folha)}</td><td class="num"><b>${g !== null ? R(g) : "—"}</b></td>
      <td><small>${l.motivos.map((m) => `${m.motivo} ${R(m.valor)}`).join("; ")}</small></td><td>${d.STATUS_TXT[l.status]}</td>
      <td>${l.numero && l.status !== "rascunho" ? cru(html`<button type="button" class="botao-pequeno" data-recibo="${l.id}">${d.numeroTxt(l.numero, l.ano_numero)}</button>`) : ""}</td>
      <td><a class="botao-pequeno" href="#/folha/f/${fid}?comp=${l.competencia}">Abrir</a></td></tr>`); }) : cru('<tr><td colspan="8" class="nota">Nenhum lançamento.</td></tr>')}</tbody></table></div>`;
  $$("[data-recibo]", tela).forEach((b) => { b.onclick = () => acao(b, () => imprimirUm(Number(b.dataset.recibo))); });
});

// ------------------------------------------------------------- resumo do mês (+ .ods)

async function resumoDe(comp) {
  const porId = Object.fromEntries((await d.comDadosFolha(await fd.todos())).map((f) => [f.id, f]));
  return d.resumoDados(await d.lancamentos(comp), porId);
}
export function resumoOds(dd, titulo) {
  const pl = new Planilha();
  const t = pl.novaAba("Resumo", [7, 4, 3.4, 3.4, 3.4, 9, 2.6, 2.6]);
  const cab = (hs) => pl.linha(t, hs.map((h) => ({ v: h, negrito: true, fundo: LARANJA })));
  pl.linha(t, [{ v: `Gestão de Folha — gratificações de ${titulo}`, negrito: true, tamanho: "13pt", span: 8 }]);
  pl.linha(t, []);
  cab(["Empresa", "Funcionários", "Total", "Folha", "Gratificação"]);
  for (const e of dd.empresas) pl.linha(t, [e.empresa, e.qtd, dinheiro(e.total), dinheiro(e.folha), dinheiro(e.grat)]);
  pl.linha(t, [{ v: "Total", negrito: true }, dd.linhas.length, dinheiro(dd.tot.total), dinheiro(dd.tot.folha), { v: dinheiro(dd.tot.grat), negrito: true }]);
  pl.linha(t, []);
  cab(["Motivo", "Valor"]);
  for (const [m, v] of dd.motivos) pl.linha(t, [m, dinheiro(v)]);
  pl.linha(t, []);
  cab(["Funcionário", "Empresa", "Total", "Folha", "Gratificação", "Motivos", "Situação", "Recibo"]);
  for (const x of dd.linhas) {
    pl.linha(t, [x.nome, x.empresa, dinheiro(x.total), dinheiro(x.folha), dinheiro(x.grat),
      x.motivos.map((m) => `${m.motivo} ${(m.valor / 100).toFixed(2).replace(".", ",")}`).join("; "), x.status.toUpperCase(), x.numero]);
  }
  return pl.gerar();
}

rota("folha/resumo", "Folha — resumo do mês", "folha", async (tela, _p, q) => {
  const comp = compDe(q), ct = d.compTxt(comp);
  const dd = await resumoDe(comp);
  tela.innerHTML = html`${submenu("resumo", comp)}
    <div class="barra-mes"><a class="botao-pequeno" href="#/folha/resumo?comp=${d.compVizinha(comp, -1)}">‹</a><h1 class="titulo-mes">Resumo — ${ct}</h1>
      <a class="botao-pequeno" href="#/folha/resumo?comp=${d.compVizinha(comp, 1)}">›</a>
      <button class="botao-pequeno" type="button" id="ods">⬇ .ods</button><button class="botao-pequeno nao-imprimir" type="button" id="imprimir">🖨 Imprimir</button></div>
    <h2>Por empresa</h2><table class="tabela"><thead><tr><th>Empresa</th><th>Funcionários</th><th>Total a receber</th><th>Pago na folha</th><th>Gratificação</th></tr></thead>
      <tbody>${dd.empresas.map((e) => cru(html`<tr><td><b>${e.empresa}</b></td><td class="num">${e.qtd}</td><td class="num">${R(e.total)}</td><td class="num">${R(e.folha)}</td><td class="num"><b>${R(e.grat)}</b></td></tr>`))}</tbody>
      <tfoot><tr class="total"><td>Total</td><td class="num">${dd.linhas.length}</td><td class="num">${R(dd.tot.total)}</td><td class="num">${R(dd.tot.folha)}</td><td class="num"><b>${R(dd.tot.grat)}</b></td></tr></tfoot></table>
    <h2>Por motivo</h2><table class="tabela"><tbody>${dd.motivos.length ? dd.motivos.map(([m, v]) => cru(html`<tr><td>${m}</td><td class="num">${R(v)}</td></tr>`)) : cru('<tr><td class="nota">Nenhuma gratificação.</td></tr>')}</tbody></table>
    <h2>Por funcionário</h2><div class="rolagem"><table class="tabela" id="tabela-resumo"><thead><tr><th>Funcionário</th><th>Empresa</th><th>Total</th><th>Folha</th><th>Gratificação</th><th>Motivos</th><th>Situação</th><th>Recibo</th></tr></thead>
      <tbody>${dd.linhas.length ? dd.linhas.map((x) => cru(html`<tr><td><a href="#/folha/historico/${x.fid}">${x.nome}</a></td><td>${x.empresa}</td><td class="num">${R(x.total)}</td><td class="num">${R(x.folha)}</td>
        <td class="num"><b>${R(x.grat)}</b></td><td><small>${x.motivos.map((m) => `${m.motivo} ${R(m.valor)}`).join("; ")}</small></td><td>${d.STATUS_TXT[x.status]}</td><td>${x.numero}</td></tr>`))
        : cru('<tr><td colspan="8" class="nota">Nenhum lançamento.</td></tr>')}</tbody></table></div>`;
  $("#ods", tela).onclick = () => baixar(resumoOds(dd, ct), `folha_${comp}.ods`);
  $("#imprimir", tela).onclick = () => window.print();
});

// ------------------------------------------------------------- empresas pagadoras (ADMIN)

rota("folha/empresas", "Empresas pagadoras", "folha", async (tela) => {
  if (!sessao.eAdmin()) { tela.innerHTML = "<h1>Sem acesso</h1><p>Só o ADMIN cadastra as empresas.</p>"; return; }
  const emps = await d.empresas();
  const linha = (e) => cru(html`<tr data-eid="${e ? e.id : ""}">
    <td><input class="campo-texto" name="nome" value="${e ? e.nome : ""}" maxlength="60" ${cru(e ? "" : 'placeholder="nova empresa"')}></td>
    <td><input class="campo-texto" name="razao_social" value="${e ? e.razao_social : ""}" maxlength="120"></td>
    <td><input class="campo-texto campo-curto" name="cnpj" value="${e ? e.cnpj : ""}" maxlength="18" placeholder="00.000.000/0000-00"></td>
    <td><input class="campo-texto campo-curto" name="cidade" value="${e ? e.cidade || "" : ""}" maxlength="60"></td>
    <td><button class="botao-pequeno destaque" type="button" data-salvar>${e ? "Salvar" : "Adicionar"}</button></td></tr>`);
  tela.innerHTML = html`${submenu("empresas", hojeIso().slice(0, 7))}<h1>Empresas pagadoras</h1>
    <p class="nota" style="text-align:left">Razão social, CNPJ e cidade de cada empresa pagadora — saem nos recibos de gratificação.
      O nome tem de ser igual ao usado no cadastro de funcionários.</p>
    <div class="rolagem"><table class="tabela"><thead><tr><th>Nome</th><th>Razão social</th><th>CNPJ</th><th>Cidade (local do recibo)</th><th></th></tr></thead>
    <tbody>${emps.map(linha)}${linha(null)}</tbody></table></div>`;
  $$("[data-salvar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const tr = b.closest("tr");
    const dados = Object.fromEntries(["nome", "razao_social", "cnpj", "cidade"].map((k) => [k, $(`[name="${k}"]`, tr).value.split(/\s+/).filter(Boolean).join(" ")]));
    const dig = dados.cnpj.replace(/\D/g, "");
    if (!dados.nome) { avisar("Informe o nome da empresa.", "erro"); return; }
    if (dados.cnpj && dig.length !== 14) { avisar("CNPJ deve ter 14 dígitos.", "erro"); return; }
    if (dig) dados.cnpj = `${dig.slice(0, 2)}.${dig.slice(2, 5)}.${dig.slice(5, 8)}/${dig.slice(8, 12)}-${dig.slice(12)}`;
    await d.salvarEmpresa(tr.dataset.eid || null, dados);
    avisarDepois(`Empresa “${dados.nome}” salva.`);
    ir("folha/empresas");
  }); });
});

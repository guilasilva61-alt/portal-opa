// Conciliação Bancária — telas (porta de web/app.py + templates inicio.html / resultado.html).
// Lê as vendas do Siscomsoft (.xlsx) e o extrato do Sicoob (.pdf) NO NAVEGADOR, concilia e guarda o resumo na nuvem.
import { rota, ir } from "../main.js";
import { banco, gravarGrande, lerGrande, agora } from "../banco.js";
import { html, cru, avisar, avisarDepois, acao, $, $$ } from "../ui.js";
import * as sessao from "../sessao.js";
import { montarConfig } from "../config.js";
import { normaliza } from "../util.js";
import { lerPlanilha } from "../planilha.js";
import { lerVendas } from "../caixa/leitor_vendas.js";
import { extrairTexto, lerExtratos, pareceExtrato } from "../conciliacao/extrato.js";
import { conciliar, gerarResumo, todosAvisos } from "../conciliacao/motor.js";
import { dadosPlanilha, gerarOds } from "../conciliacao/saida.js";
import { baixar } from "../ods.js";

const LIMITE_MB = 50;
async function cfgAtual() { try { return montarConfig((await banco.obter("config", "geral")) || {}); } catch { return montarConfig(); } }

function pareceVendas(abas) {
  const ws = abas[0];
  if (!ws) return false;
  for (const linha of ws.linhas.slice(0, 8)) {
    const textos = new Set(linha.filter((v) => typeof v === "string").map(normaliza));
    if (textos.has("TPQUITACAO") || textos.has("VENDAS NO PERIODO")) return true;
  }
  return false;
}

function checarExtensao(nome, campo) {
  const ext = (nome.match(/\.[^.]+$/) || [""])[0].toLowerCase();
  const certo = campo === "vendas" ? ".xlsx" : ".pdf", outro = campo === "vendas" ? ".pdf" : ".xlsx";
  if (ext === certo) return null;
  if (ext === outro) return `“${nome}” está no campo errado: arquivo ${ext} é ${ext === ".pdf" ? "extrato do banco" : "relatório do sistema"} e vai no campo ${campo === "vendas" ? "BANCO" : "SISTEMA"}.`;
  if (ext === ".xls" && campo === "vendas") return `“${nome}”: formato .xls antigo não é aceito. Abra no LibreOffice e salve como .xlsx.`;
  return `“${nome}”: formato não aceito. No campo ${campo === "vendas" ? "SISTEMA" : "BANCO"} só vale arquivo ${certo} (${campo === "vendas" ? "relatório “Vendas por Tipo de Recebimento” do Siscomsoft" : "extrato de conta corrente do Sicoob"}).`;
}

async function novoId(d) {
  const z = (n) => String(n).padStart(2, "0");
  const raiz = `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}_${z(d.getHours())}${z(d.getMinutes())}${z(d.getSeconds())}`;
  for (let n = 1; ; n++) {
    const id = n === 1 ? raiz : `${raiz}_${n}`;
    if (!(await banco.obter("conciliacoes", id))) return id;
  }
}

/** Lê, confere e concilia. Devolve {erros} ou {id}. */
export async function processar(arqVendas, arqExtratos) {
  const erros = [];
  if (!arqVendas.length && !arqExtratos.length) return { erros: ["Escolha pelo menos um arquivo: as vendas do Siscomsoft e/ou o extrato do Sicoob."] };
  const total = [...arqVendas, ...arqExtratos].reduce((s, f) => s + f.size, 0);
  if (total > LIMITE_MB * 1024 * 1024) return { erros: [`Os arquivos enviados passam de ${LIMITE_MB} MB. Envie menos arquivos por vez.`] };
  for (const [campo, lista] of [["vendas", arqVendas], ["extrato", arqExtratos]]) {
    for (const f of lista) {
      const e = checarExtensao(f.name, campo);
      if (e) erros.push(e); else if (!f.size) erros.push(`“${f.name}” está vazio (0 bytes). Gere o arquivo de novo.`);
    }
  }
  if (erros.length) return { erros };
  const ordenar = (l) => [...l].sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
  const vendasLidas = [];
  for (const f of ordenar(arqVendas)) {
    let abas = null;
    try { abas = lerPlanilha(window.XLSX, await f.arrayBuffer()); } catch { /* não é xlsx de verdade */ }
    if (!abas || !pareceVendas(abas)) {
      erros.push(`“${f.name}” não foi reconhecido como relatório “Vendas por Tipo de Recebimento” do Siscomsoft. Confira se exportou o relatório certo.`);
      continue;
    }
    vendasLidas.push({ nome: f.name, abas });
  }
  const extratos = [];
  for (const f of ordenar(arqExtratos)) {
    let texto = null;
    try { texto = await extrairTexto(await f.arrayBuffer()); } catch (e) { console.warn(e); }
    if (texto === null || !pareceExtrato(texto.split("\n").slice(0, 80).join("\n"))) {
      erros.push(`“${f.name}” não foi reconhecido como extrato de conta corrente do Sicoob (outro documento, ou PDF escaneado sem texto).`);
      continue;
    }
    extratos.push({ nome: f.name, texto });
  }
  if (erros.length) return { erros };

  const cfg = await cfgAtual();
  const vendas = lerVendas(vendasLidas, cfg);
  const extrato = lerExtratos(extratos, cfg);
  // os mesmos lançamentos servem à Gestão dos Sócios (pendentes do extrato); falha aqui não atrapalha a conciliação
  if (extrato.lancamentos.length) {
    try { await (await import("./socios/dados.js")).guardarExtrato(extrato.lancamentos); } catch (e) { console.warn("extrato para os sócios", e); }
  }
  const res = conciliar(vendas, extrato, cfg);
  const geradoEm = new Date();
  const id = await novoId(geradoEm);
  const avisos = todosAvisos(cfg, res);
  const resumo = gerarResumo(res, cfg, avisos, geradoEm, id);
  resumo.processado_por = sessao.usuario.nome;
  resumo.processado_por_login = sessao.usuario.email || "";
  await gravarGrande("conciliacoes_planilha", id, dadosPlanilha(res, cfg, avisos));
  await banco.gravar("conciliacoes", id, { ...resumo, teste: false, uid: sessao.usuario.uid });
  await sessao.auditar("conciliacao", id, "processar", { vendas: vendas.arquivos, extratos: extrato.arquivos });
  return { id, resumo, res };
}

export async function baixarPlanilha(id) {
  const dp = await lerGrande("conciliacoes_planilha", id);
  if (!dp) throw new Error("A planilha deste processamento não foi encontrada.");
  const r = await banco.obter("conciliacoes", id);
  baixar(gerarOds(dp, new Date(r.gerado_em)), `conciliacao_${id}.ods`);
}

// ------------------------------------------------------------- tela inicial: envio + histórico

function zona(campo, titulo, desc, ext) {
  return cru(html`<label class="zona" data-campo="${campo}">
    <span class="zona-titulo">${titulo}</span><span class="zona-desc">${cru(desc)}</span>
    <span class="zona-dica">Arraste os arquivos aqui ou <u>clique para escolher</u><br>(pode ser mais de um dia)</span>
    <input type="file" name="${campo}" multiple accept="${ext}"><ul class="lista-arquivos"></ul></label>`);
}

rota("conciliacao", "Conciliação Bancária", "conciliacao", async (tela, _p, q) => {
  const cfg = await cfgAtual();
  const mostrarTestes = q.testes === "1";
  const itens = (await banco.listar("conciliacoes")).filter((i) => mostrarTestes || !i.teste)
    .sort((a, b) => (a._id < b._id ? 1 : -1)).slice(0, 200);
  const prov = [...cfg.taxasAConfirmar].sort().map((g) => `${g} ${String(cfg.taxas[g]).replace(".", ",")}%`);
  tela.innerHTML = html`
    ${prov.length ? cru(html`<div class="faixa amarela">⚠ Taxa provisória nas configurações: <b>${prov.join(", ")}</b> — confirmar com a SIPAG.</div>`) : ""}
    <div id="erros-envio"></div>
    <form id="form-envio">
      <div class="zonas">${zona("vendas", "SISTEMA", "vendas do Siscomsoft <b>(.xlsx)</b>", ".xlsx")}${zona("extrato", "BANCO", "extrato do Sicoob <b>(.pdf)</b>", ".pdf")}</div>
      <button type="submit" class="botao-grande" id="botao-processar">Processar</button>
      <p class="nota">Limite de ${LIMITE_MB} MB por envio. Só são aceitos arquivos .xlsx e .pdf. Os arquivos são lidos neste computador; na nuvem fica só o resultado.</p>
    </form>
    <div id="aguarde" class="aguarde" hidden><div><div class="girando"></div>Processando… aguarde</div></div>
    <section><h2>Histórico</h2>
      ${sessao.eAdmin() || mostrarTestes ? cru(html`<p class="nota" style="text-align:left">${mostrarTestes ? cru('Mostrando também os processamentos marcados como TESTE. <a href="#/conciliacao">Esconder testes</a>') : cru('<a href="#/conciliacao?testes=1">Mostrar dados de TESTE</a>')}</p>`) : ""}
      ${itens.length ? cru(html`<div class="rolagem"><table class="tabela historico">
        <thead><tr><th>Processado em</th><th>Por</th><th>Vendas</th><th>Extrato</th><th>Resultado</th><th></th></tr></thead>
        <tbody>${itens.map((i) => cru(html`<tr><td>${i.teste ? cru('<span class="selo-teste">TESTE</span> ') : ""}${i.gerado_em_txt}</td>
          <td>${i.processado_por || "antes do login"}</td><td>${i.periodo.vendas}</td><td>${i.periodo.extrato}</td>
          <td>${i.contagem.ok ? cru(html`<span class="selo ok">${i.contagem.ok} OK</span> `) : ""}${i.contagem.problema ? cru(html`<span class="selo problema">${i.contagem.problema} divergente(s)</span> `) : ""}${i.contagem.falta ? cru(html`<span class="selo falta">${i.contagem.falta} falta dado</span> `) : ""}${i.n_erros ? cru(html`<span class="selo problema">${i.n_erros} erro(s)</span>`) : ""}</td>
          <td><a class="botao-pequeno" href="#/conciliacao/r/${i._id}">Abrir</a></td></tr>`))}</tbody></table></div>`)
        : cru('<p class="nota">Nenhum processamento ainda.</p>')}
    </section>`;

  const form = $("#form-envio", tela);
  const arquivos = { vendas: [], extrato: [] };
  const mostrarLista = (campo) => {
    const ul = $(`[data-campo="${campo}"] .lista-arquivos`, tela);
    ul.innerHTML = arquivos[campo].map((f) => html`<li>${f.name}</li>`).join("");
    $(`[data-campo="${campo}"]`, tela).classList.toggle("preenchida",arquivos[campo].length > 0);
  };
  $$(".zona", tela).forEach((z) => {
    const campo = z.dataset.campo, inp = $("input", z);
    inp.onchange = () => { arquivos[campo] = [...inp.files]; mostrarLista(campo); };
    z.addEventListener("dragover", (e) => { e.preventDefault(); z.classList.add("arrastando"); });
    z.addEventListener("dragleave", () => z.classList.remove("arrastando"));
    z.addEventListener("drop", (e) => {
      e.preventDefault(); z.classList.remove("arrastando");
      arquivos[campo] = [...arquivos[campo], ...e.dataTransfer.files];
      mostrarLista(campo);
    });
  });
  form.onsubmit = (e) => { e.preventDefault(); acao($("#botao-processar", tela), async () => {
    $("#aguarde", tela).hidden = false;
    try {
      const r = await processar(arquivos.vendas, arquivos.extrato);
      if (r.erros) {
        $("#erros-envio", tela).innerHTML = html`<div class="caixa-erro" role="alert"><b>Não foi possível processar. Corrija e envie de novo:</b>
          <ul>${r.erros.map((x) => cru(html`<li>${x}</li>`))}</ul></div>`;
        window.scrollTo(0, 0);
        return;
      }
      ir(`conciliacao/r/${r.id}`);
    } finally { $("#aguarde", tela).hidden = true; }
  }); };
});

// ------------------------------------------------------------- resultado

rota("conciliacao/r/:id", "Resultado da conciliação", "conciliacao", async (tela, p) => {
  const r = await banco.obter("conciliacoes", p.id);
  if (!r) { tela.innerHTML = '<h1>Não encontrado</h1><p>Esse processamento não existe ou foi apagado.</p>'; return; }
  const [gc1, gc2] = r.grupos, gPix = r.grupos[2];
  const prov = (g) => (r.taxas.find((t) => t.grupo === g) || {}).provisoria;
  const nRev = r.ignorados.filter((x) => x.situacao === "REVISAR").length;
  const nAten = r.avisos.filter((a) => a.nivel === "ATENÇÃO").length;
  const celulasCartao = (b) => b ? cru(html`<td class="num">${b.vendido}</td><td class="num">${b.recebido}</td><td class="num">${b.desconto}</td>
    <td class="num ${b.provisoria ? "amarelo" : ""}">${b.taxa}</td><td class="num">${b.diferenca}</td><td class="sit ${b.classe}">${b.situacao}</td>`) : cru("<td></td>".repeat(6));
  const nivelCls = (n) => normaliza(n).toLowerCase();
  tela.innerHTML = html`
    ${r.teste ? cru('<div class="faixa-teste" role="note">DADOS DE TREINAMENTO/TESTE — marcado pelo administrador; fica fora do histórico</div>') : ""}
    <div class="barra-acoes"><a class="botao-pequeno" href="#/conciliacao">← Nova conciliação</a>
      <button class="botao-grande baixar" type="button" id="baixar">Baixar planilha (.ods)</button></div>
    <h1>Resultado da conciliação</h1>
    <p class="periodo"><span><b>Vendas:</b> ${r.periodo.vendas}</span><span><b>Extrato:</b> ${r.periodo.extrato}</span>
      <span><b>Datas de crédito:</b> ${r.periodo.creditos}</span><span class="nota">Processado em ${r.gerado_em_txt}${r.processado_por ? " por " + r.processado_por : ""}</span></p>
    <div class="validacoes">${r.validacoes.map((v) => cru(html`<div class="validacao ${v.ok ? "ok" : v.ok === null ? "falta" : "problema"}">
      <span class="icone">${v.ok ? "✓" : v.ok === null ? "—" : "⚠"}</span><div><b>${v.titulo}</b><br><small>${v.detalhe}</small></div></div>`))}</div>
    ${r.taxas.filter((t) => t.provisoria).map((t) => cru(html`<div class="faixa amarela">⚠ A taxa de <b>${t.grupo} (${t.taxa})</b> é <b>provisória</b> — confirmar com a SIPAG. A situação do ${t.grupo} pode mudar quando a taxa for confirmada.</div>`))}
    <div class="contagem"><span class="selo ok">${r.contagem.ok} OK</span> <span class="selo problema">${r.contagem.problema} com problema</span>
      <span class="selo falta">${r.contagem.falta} falta dado</span>${r.n_erros ? cru(html` <span class="selo problema">${r.n_erros} erro(s) nos avisos</span>`) : ""}</div>

    <h2>Painel por data de crédito</h2>
    <div class="rolagem"><table class="tabela painel"><thead>
      <tr class="cab1"><th rowspan="2">Data do crédito</th>
        ${[gc1, gc2].map((g) => cru(html`<th colspan="6" class="grupo">${g}${prov(g) ? cru(' <span class="tag-prov">taxa provisória</span>') : ""}</th>`))}
        <th colspan="4" class="grupo">${gPix}</th><th rowspan="2">Fora do banco<br><small>(dinheiro, vale, boleto)</small></th></tr>
      <tr class="cab2">${cru("<th>Vendido</th><th>Recebido</th><th>Desconto real</th><th>Taxa esperada</th><th>Diferença vs esperado</th><th>Situação</th>".repeat(2))}
        <th>Vendido</th><th>Recebido</th><th>Diferença</th><th>Situação</th></tr></thead>
      <tbody>${r.painel.map((l) => {
        const obs = [];
        for (const g of [gc1, gc2]) if (l.grupos[g]) obs.push(...l.grupos[g].obs.map((o) => `${g}: ${o}`));
        const b = l.grupos[gPix];
        if (b) obs.push(...b.obs.map((o) => `PIX: ${o}`));
        return cru(html`<tr><td class="data">${l.data}</td>${celulasCartao(l.grupos[gc1])}${celulasCartao(l.grupos[gc2])}
          ${b ? cru(html`<td class="num">${b.vendido}</td><td class="num">${b.recebido}</td><td class="num">${b.diferenca}</td><td class="sit ${b.classe}">${b.situacao}</td>`) : cru("<td></td>".repeat(4))}
          <td class="num">${l.fora_do_banco}</td></tr>${obs.length ? cru(html`<tr class="obs"><td></td><td colspan="17">${obs.join(" • ")}</td></tr>`) : ""}`);
      })}</tbody></table></div>
    <p class="legenda"><span class="sit ok">OK</span> <span class="sit problema">DIVERGENTE / SEM CRÉDITO / CRÉDITO SEM VENDA</span>
      <span class="sit falta">Extrato ou vendas não enviados (não é erro)</span> <span class="amarelo">Taxa provisória</span>
      <br><small>Cartão: conciliado pelo TOTAL do dia (o sistema não informa a bandeira). Diferença vs esperado = recebido − vendido × (1 − taxa). Tolerância: ${r.tolerancia}.</small></p>

    <details ${cru(r.pix_sem_credito.length ? "open" : "")}><summary>PIX de venda sem crédito no banco <span class="contador ${r.pix_sem_credito.length ? "problema" : ""}">${r.pix_sem_credito.length}</span></summary>
      ${r.pix_conferido ? "" : cru('<p class="nota">A comparação 1 a 1 do PIX só é feita quando as vendas e o extrato do <b>mesmo dia</b> foram enviados.</p>')}
      ${r.pix_sem_credito.length ? cru(html`<table class="tabela"><thead><tr><th>Data</th><th>Hora</th><th>Nº NF</th><th>Documento</th><th>Valor</th></tr></thead><tbody>
        ${r.pix_sem_credito.map((x) => cru(html`<tr><td>${x.data}</td><td>${x.hora}</td><td>${x.nf}</td><td>${x.documento}</td><td class="num">${x.valor}</td></tr>`))}</tbody></table>`)
        : r.pix_conferido ? cru("<p>Nenhum. ✓</p>") : ""}</details>
    <details ${cru(r.pix_sem_venda.length ? "open" : "")}><summary>PIX no banco sem venda <span class="contador ${r.pix_sem_venda.length ? "problema" : ""}">${r.pix_sem_venda.length}</span></summary>
      ${r.pix_conferido ? "" : cru('<p class="nota">A comparação 1 a 1 do PIX só é feita quando as vendas e o extrato do <b>mesmo dia</b> foram enviados.</p>')}
      ${r.pix_sem_venda.length ? cru(html`<table class="tabela"><thead><tr><th>Data</th><th>Pagador</th><th>Documento</th><th>Valor</th></tr></thead><tbody>
        ${r.pix_sem_venda.map((x) => cru(html`<tr><td>${x.data}</td><td>${x.pagador}</td><td>${x.documento}</td><td class="num">${x.valor}</td></tr>`))}</tbody></table>`)
        : r.pix_conferido ? cru("<p>Nenhum. ✓</p>") : ""}</details>
    <details ${cru(nRev ? "open" : "")}><summary>Ignorados (entradas que não são venda) <span class="contador">${r.ignorados.length}</span>
      ${nRev ? cru(html`<span class="contador revisar">${nRev} para revisar</span>`) : ""}</summary>
      ${r.ignorados.length ? cru(html`<table class="tabela"><thead><tr><th>Data</th><th>Histórico</th><th>Remetente</th><th>Documento</th><th>Valor</th><th>Situação</th><th>Observação</th></tr></thead><tbody>
        ${r.ignorados.map((x) => cru(html`<tr class="${x.situacao === "REVISAR" ? "linha-revisar" : ""}"><td>${x.data}</td><td>${x.historico}</td><td>${x.contraparte}</td><td>${x.documento}</td>
          <td class="num">${x.valor}</td><td class="sit ${x.classe}">${x.situacao}</td><td>${x.revisar}${x.obs ? cru(html`<br><b>${x.obs}</b>`) : ""}</td></tr>`))}</tbody></table>`) : cru("<p>Nenhum.</p>")}</details>
    <details ${cru(r.n_erros ? "open" : "")}><summary>Avisos e validações <span class="contador ${r.n_erros ? "problema" : ""}">${r.n_erros} erro(s)</span>
      <span class="contador revisar">${nAten} atenção</span></summary>
      <table class="tabela"><thead><tr><th>Nível</th><th>Origem</th><th>Mensagem</th></tr></thead><tbody>
      ${r.avisos.length ? r.avisos.map((a) => cru(html`<tr><td class="nivel nivel-${nivelCls(a.nivel)}">${a.nivel}</td><td>${a.origem}</td><td>${a.mensagem}</td></tr>`)) : cru('<tr><td colspan="3">Nenhum aviso.</td></tr>')}
      </tbody></table></details>
    <p class="nota">Arquivos usados — vendas: ${r.arquivos.vendas.join(", ") || "nenhum"} · extratos: ${r.arquivos.extratos.join(", ") || "nenhum"}.
      ${r.totais.pagamentos} pagamentos (${r.totais.vendas}) · ${r.totais.lancamentos} lançamentos (entradas ${r.totais.entradas}, saídas ${r.totais.saidas}).</p>`;
  $("#baixar", tela).onclick = (e) => acao(e.currentTarget, () => baixarPlanilha(p.id));
});

export { agora, avisar, avisarDepois };

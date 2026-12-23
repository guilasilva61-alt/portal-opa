// Fechamento de Caixa — telas (iguais às do portal antigo): Caixas do dia, novo fechamento de usuário compartilhado,
// digitação F1…F6, resultado, contagem do dinheiro, histórico e códigos do Siscomsoft.
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, pedirTexto, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import * as cx from "../../caixa/motor.js";
import { hojeIso } from "../../util.js";
import { banco } from "../../banco.js";
import * as d from "./dados.js";

const { fmtIso, ROTULO, TECLA } = d;
const reais = cx.reais;
const marcado = (b) => cru(b ? "checked" : "");
const escolhido = (b) => cru(b ? "selected" : "");
const selo = (st) => cru(html`<span class="selo-status st-${st.replace(/ /g, "-")}">${st}</span>`);
const plural = (n, s = "s") => (n !== 1 ? s : "");
const sup = () => sessao.eSupervisorCaixa();

function cabFechamento(f) {
  return cru(html`<div class="cab-fech"><span class="cab-op">${d.nomeOperadora(f)}</span>
    <span>vendas de <b>${fmtIso(f.data)}</b></span>
    <span class="nota">conferente: ${f.conferente} · fechamento nº ${f.id}</span></div>`);
}

async function abrirFechamento(fid) {
  const f = await d.fechamento(fid);
  if (!f) throw new Error(`Fechamento nº ${fid} não encontrado (ou apagado).`);
  return f;
}
const telaDoFechamento = (f) => `caixa/f/${f.id}/${f.status === "Aberto" ? "digitar" : "resultado"}`;

// Mostra os avisos da leitura que interessam (iguais aos do portal antigo).
function avisosDaLeitura(avisos) {
  for (const a of avisos) {
    if (a.nivel === "ERRO" || a.nivel === "ATENÇÃO" || a.mensagem.includes("desconto") || a.mensagem.includes("confere com")) {
      avisarDepois(a.mensagem, { ERRO: "erro", "ATENÇÃO": "aviso" }[a.nivel] || "ok");
    }
  }
}

/** Botão “Enviar/atualizar relatório”: lê o .xlsx, pergunta antes de substituir e volta para a data do relatório. */
async function enviarRelatorio(file) {
  const lido = await d.lerArquivo(file);
  avisosDaLeitura(lido.avisos);
  const msgs = await d.guardarRelatorio(lido, (data, atual) => confirmar(
    `Já existe o relatório de ${fmtIso(data)} (v${atual.versao}: “${atual.nome}”, enviado em ${fmtIso(atual.enviado_em)}` +
    `${atual.enviado_por ? " por " + atual.enviado_por : ""}). Substituir pela nova versão (“${lido.nome}”)? ` +
    "Os comprovantes digitados são mantidos; fechamentos abertos passam a usar a nova versão e os fechados que mudarem ficam REVER.",
    "Substituir"));
  msgs.forEach((m) => avisarDepois(m.texto, m.tipo));
  ir(`caixa?data=${lido.datas[lido.datas.length - 1]}`);
}

function botaoEnviar() {
  return cru(`<label class="botao-pequeno destaque enviar-rel">⬆ Enviar/atualizar relatório
    <input type="file" accept=".xlsx" hidden data-enviar-relatorio></label>`);
}
function ligarEnvio(tela) {
  $$("[data-enviar-relatorio]", tela).forEach((inp) => {
    inp.onchange = () => {
      const file = inp.files[0];
      inp.value = "";
      if (file) acao(null, async () => { avisar(`Lendo “${file.name}”…`, "aviso"); await enviarRelatorio(file); });
    };
  });
}

// ============================================================= Caixas do dia

function dataPadrao(datas) {
  if (!datas.length) return hojeIso();
  return datas.reduce((a, b) => ((b.enviado_em + b.data) > (a.enviado_em + a.data) ? b : a)).data;
}

export async function montarDia(data) {
  const atual = await d.versaoAtual(data);
  if (!atual) return { atual: null, cartoes: [] };
  const vs = await d.vendasDe(data, atual.hash);
  const pags = vs.pagamentos;
  const fechs = await d.fechamentosDaData(data);
  const ops = cx.operadoras(pags, data);
  const usuarios = ops.map((o) => o.usuario);
  const cartoes = [];
  const soma = (ps) => ps.reduce((s, p) => s + p.valor, 0);
  const cartao = (usuario, escopo, f = null, extra = {}) => {
    cartoes.push({ usuario, pessoa: f ? f.quem_operou : "", compartilhado: d.eCompartilhado(usuario),
      vendas: new Set(escopo.map((p) => p.nf)).size, total: soma(escopo), fid: f ? f.id : null,
      status: f ? d.statusDe(f) : "EM ABERTO", comprovantes: f ? f.comprovantes.length : 0, conferente: f ? f.conferente : "",
      recorte: f && d.eCompartilhado(usuario) ? d.recorteDe(f).descricao() : "", fechado: !!(f && f.status === "Fechado"),
      rever_motivo: f && f.rever ? f.rever_motivo : "", nome: f ? d.nomeOperadora(f) : usuario, duplicados: 0, ...extra });
  };
  for (const o of ops) {
    const u = o.usuario;
    const fs = fechs.filter((f) => f.operadora === u);
    const todos = cx.pagamentosDoUsuario(pags, u, data);
    if (d.eCompartilhado(u)) {
      const cobertas = new Set();
      const ord = [...fs].sort((a, b) => ((a.hora_ini || "") + "|" + String(a.nf_ini || 0).padStart(12, "0") + "|" + String(a.id).padStart(9, "0"))
        .localeCompare((b.hora_ini || "") + "|" + String(b.nf_ini || 0).padStart(12, "0") + "|" + String(b.id).padStart(9, "0")));
      for (const f of ord) {
        const escopo = cx.pagamentosDoUsuario(pags, u, data, d.recorteDe(f));
        escopo.forEach((p) => cobertas.add(p.nf));
        cartao(u, escopo, f);
      }
      const resto = todos.filter((p) => !cobertas.has(p.nf));
      if (resto.length || !fs.length) cartao(u, resto, null, { nome: fs.length ? `${u} — vendas sem fechamento` : u, sobra: fs.length > 0 });
    } else {
      cartao(u, todos, d.escolherFechamento(fs), { duplicados: fs.length > 1 ? fs.length : 0 });
    }
  }
  for (const f of fechs) if (!usuarios.includes(f.operadora)) cartao(f.operadora, [], f, { sem_vendas: true });
  // caixa errado? (comprovantes × vendas da própria operadora e de cada outra da data)
  const { compatibilidade, MIN_BATEM_ALERTA } = await import("./mover.js");
  for (const c of cartoes) {
    if (!c.fid || !c.comprovantes) continue;
    const f = fechs.find((x) => x.id === c.fid);
    c.compat = compatibilidade(f.comprovantes, pags, data, c.usuario, d.recorteDe(f));
    let melhor = null;
    for (const u of usuarios) {
      if (u === c.usuario) continue;
      const x = compatibilidade(f.comprovantes, pags, data, u);
      if (!melhor || x.pct > melhor.pct) melhor = { ...x, usuario: u };
    }
    if (melhor && melhor.pct > c.compat.pct && melhor.batem >= MIN_BATEM_ALERTA) {
      const alvo = cartoes.find((x) => x.usuario === melhor.usuario && x.fid && !x.compartilhado);
      c.suspeita = { ...melhor, chave: alvo ? `f:${alvo.fid}` : `op:${melhor.usuario}` };
    }
  }
  return { atual, cartoes, vendas: vs };
}

function htmlCartao(c, data) {
  const acoes = [];
  if (!c.fid) {
    if (c.compartilhado) acoes.push(html`<a class="botao-pequeno destaque" href="#/caixa/novo?data=${data}&op=${encodeURIComponent(c.usuario)}">Iniciar ▶</a>`);
    else acoes.push(html`<button class="botao-pequeno destaque" type="button" data-iniciar="${c.usuario}">Iniciar ▶</button>`);
  } else if (c.status === "PROCESSANDO") acoes.push(html`<a class="botao-pequeno destaque" href="#/caixa/f/${c.fid}/digitar">Continuar ▶</a>`);
  else acoes.push(html`<a class="botao-pequeno destaque" href="#/caixa/f/${c.fid}/resultado">Resultado ▶</a>`);
  if (c.fid && sup()) {
    if (c.fechado) acoes.push(html`<button class="botao-pequeno" type="button" data-reabrir="${c.fid}">Reabrir</button>`);
    acoes.push(html`<a class="botao-pequeno" href="#/caixa/f/${c.fid}/mover">Mover ▸</a>`);
    acoes.push(html`<button class="botao-pequeno perigo" type="button" data-apagar="${c.fid}">Apagar</button>`);
  }
  return cru(html`
  <div class="cartao-caixa status-${c.status.replace(/ /g, "-")}" id="${c.fid ? "f" + c.fid : "op-" + c.usuario}">
    <div class="cc-cab"><span class="op-nome">${c.usuario}</span>${c.pessoa ? cru(html` <span class="cc-pessoa">(${c.pessoa})</span>`) : ""} ${selo(c.status)}</div>
    ${c.sobra ? cru('<div class="nota cc-linha">vendas sem fechamento</div>') : ""}
    ${c.recorte ? cru(html`<div class="nota cc-linha">${c.recorte}</div>`) : ""}
    <div class="cc-linha">${c.vendas} venda${plural(c.vendas)} · <b>R$ ${reais(c.total)}</b>${c.sem_vendas ? cru(' <span class="nota">(sem vendas no relatório atual)</span>') : ""}</div>
    ${c.fid ? cru(html`<div class="cc-linha nota">nº ${c.fid} · ${c.comprovantes} comprovante(s) · conferente ${c.conferente}</div>`) : ""}
    ${c.duplicados ? cru(html`<div class="cc-linha"><span class="selo revisar">${c.duplicados} fechamentos (duplicado)</span></div>`) : ""}
    ${c.rever_motivo ? cru(html`<div class="cc-linha cc-rever">${c.rever_motivo}</div>`) : ""}
    ${c.suspeita ? cru(html`<div class="cc-suspeita">⚠ Caixa errado? <b>${String(c.suspeita.pct).replace(".", ",")}%</b> batem com <b>${c.suspeita.usuario}</b>
      (aqui: ${String(c.compat.pct).replace(".", ",")}%)${sup() ? cru(html` <a class="botao-pequeno perigo" href="#/caixa/f/${c.fid}/mover?destino=${encodeURIComponent(c.suspeita.chave)}">Mover para ${c.suspeita.usuario}</a>`) : ""}</div>`) : ""}
    <div class="cc-acoes">${cru(acoes.join(""))}</div>
  </div>`);
}

async function reabrirComMotivo(fid, voltar) {
  const motivo = await pedirTexto(`Motivo para reabrir o fechamento nº ${fid}:`, { rotulo: "Reabrir", exemplo: "Ex.: achei mais 2 comprovantes", max: 200 });
  if (!motivo) return;
  const trocou = await d.reabrir(fid, motivo);
  if (trocou) avisarDepois(`O fechamento passou a usar a versão atual (v${trocou}) do relatório; confira de novo.`, "aviso");
  avisarDepois("Fechamento reaberto.");
  ir(voltar);
}
async function apagarComMotivo(fid, voltar) {
  const motivo = await pedirTexto(`Apagar o fechamento nº ${fid}? Informe o motivo (obrigatório):`, { rotulo: "Continuar", exemplo: "Ex.: fechamento em duplicidade" });
  if (!motivo) return;
  if (!(await confirmar(`Apagar o fechamento nº ${fid}? (exclusão lógica: fica guardado no registro, com o motivo)`, "Apagar"))) return;
  const f = await d.fechamento(fid);
  await d.apagar(fid, motivo);
  avisarDepois(`Fechamento nº ${fid} (${d.nomeOperadora(f)}, ${fmtIso(f.data)}) apagado.`);
  ir(voltar);
}

rota("caixa", "Fechamento de Caixa", "caixa", async (tela, _p, q) => {
  await d.carregarConfig();
  const datas = await d.datasAtuais();
  const data = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : dataPadrao(datas);
  const m = await montarDia(data);
  const conferenteNome = sessao.usuario.nome || "";
  tela.innerHTML = html`
    <div class="barra-acoes"><h1>Caixas do dia</h1>
      <div class="botoes-linha">
        <a class="botao-pequeno" href="#/caixa/historico">📋 Histórico de fechamentos</a>
        <a class="botao-pequeno" href="#/caixa/conferencia?data=${data}">🖨 Imprimir conferência do dia</a>
        <a class="botao-pequeno" href="#/caixa/codigos">⚙ Códigos do Siscomsoft</a>
      </div></div>
    <div class="dia-topo">
      <form class="em-linha" id="f-data">
        <label>Data das vendas <input type="date" name="data" value="${data}" list="datas-com-relatorio"></label>
        <datalist id="datas-com-relatorio">${datas.map((v) => cru(html`<option value="${v.data}">`))}</datalist>
        <button class="botao-pequeno" type="submit">Ver</button>
        ${datas.slice(0, 7).map((v) => cru(html`<a class="botao-pequeno ${v.data === data ? "destaque" : ""}" href="#/caixa?data=${v.data}">${fmtIso(v.data).slice(0, 5)}</a>`))}
      </form>
      <div class="em-linha">${botaoEnviar()}</div>
      <label class="em-linha">Conferente <input class="campo-texto campo-curto" id="conferente" value="${conferenteNome}"
        placeholder="Seu nome" maxlength="60" ${cru(sup() ? "" : "readonly")}></label>
    </div>
    ${!m.atual ? cru(html`<p class="faixa amarela">Ainda não há relatório do Siscomsoft com vendas de <b>${fmtIso(data)}</b>. Use “Enviar/atualizar relatório”.</p>`) : cru(html`
    <p class="nota" style="text-align:left">Relatório de ${fmtIso(data)}: <b>${m.atual.nome}</b> · versão v${m.atual.versao},
      enviado em ${fmtIso(m.atual.enviado_em)}${m.atual.enviado_por ? " por " + m.atual.enviado_por : ""}</p>
    <div class="cartoes-caixa">${m.cartoes.map((c) => htmlCartao(c, data))}</div>`)}`;

  $("#f-data", tela).onsubmit = (e) => { e.preventDefault(); ir(`caixa?data=${e.target.data.value}`); };
  $("#f-data [name=data]", tela).onchange = (e) => { if (e.target.value) ir(`caixa?data=${e.target.value}`); };
  ligarEnvio(tela);
  $$("[data-iniciar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const conferente = ($("#conferente", tela).value || "").trim() || sessao.usuario.nome;
    if (!conferente) { $("#conferente", tela).focus(); throw new Error("Informe seu nome antes de iniciar."); }
    const op = b.dataset.iniciar;
    const existente = d.escolherFechamento(await d.fechamentosDoDia(data, op));
    if (existente) {
      avisarDepois(`Já existe o fechamento nº ${existente.id} de ${op} em ${fmtIso(data)} (${d.statusDe(existente)}) — abrindo o existente.`, "aviso");
      return ir(telaDoFechamento(existente));
    }
    const fid = await d.criarFechamento(data, op, conferente);
    ir(`caixa/f/${fid}/digitar`);
  }); });
  $$("[data-reabrir]", tela).forEach((b) => { b.onclick = () => acao(b, () => reabrirComMotivo(+b.dataset.reabrir, `caixa?data=${data}`)); });
  $$("[data-apagar]", tela).forEach((b) => { b.onclick = () => acao(b, () => apagarComMotivo(+b.dataset.apagar, `caixa?data=${data}`)); });
});

// ============================================================= novo fechamento (usuário compartilhado)

export function camposCompartilhado(usuario, series, atual = null, funcs = []) {
  const dataBr = (iso) => `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)}`;
  return cru(html`<div class="form-grade compartilhado-campos">
    ${funcs.length ? cru(html`<label class="largo">Quem operou? * <small>(obrigatório: “${usuario}” é usado por mais de uma pessoa)</small>
      <select class="campo-texto" name="funcionario_id"><option value="">— pessoa nova, ainda sem cadastro (digite o nome ao lado) —</option>
        ${funcs.map((x) => cru(html`<option value="${x.id}" ${escolhido(atual && atual.funcionario_id === x.id)}>${x.nome}${x.apelido ? ` (${x.apelido})` : ""}${x.usa ? ` — usa ${usuario}` : ""}${x.experiencia_ate ? ` — experiência até ${dataBr(x.experiencia_ate)}` : ""}</option>`))}
      </select></label>
    <label>…ou nome de quem está em experiência
      <input class="campo-texto" name="quem_operou" maxlength="80" placeholder="Nome completo" value="${atual && !atual.funcionario_id ? atual.quem_operou : ""}"></label>`)
    : cru(html`<label class="largo">Quem operou? * <small>(obrigatório: “${usuario}” é usado por mais de uma pessoa)</small>
      <input class="campo-texto" name="quem_operou" maxlength="80" required placeholder="Nome completo de quem está em experiência" value="${atual ? atual.quem_operou : ""}"></label>`)}
    <label>Caixa (série da NFC-e)
      <select class="campo-texto" name="serie"><option value="">Todos os caixas do dia</option>
        ${series.map((s) => cru(html`<option value="${s.ini}-${s.fim}" ${escolhido(atual && atual.nf_ini === s.ini)}>${s.rotulo}</option>`))}
      </select></label>
    <label>Das (horário inicial) <input class="campo-texto" type="time" name="hora_ini" value="${atual ? atual.hora_ini : ""}"></label>
    <label>Até (horário final, inclusive) <input class="campo-texto" type="time" name="hora_fim" value="${atual ? atual.hora_fim : ""}"></label>
    <p class="nota largo" style="text-align:left">Se mais de uma pessoa usou <b>${usuario}</b> no dia, faça um fechamento para cada uma,
      separando pelo caixa e/ou pelo horário (ex.: 07:00 a 14:59 e 15:00 a 23:59). A mesma venda nunca entra em dois fechamentos.</p>
  </div>`);
}

rota("caixa/novo", "Novo fechamento de caixa", "caixa", async (tela, _p, q) => {
  await d.carregarConfig();
  const data = q.data, op = q.op;
  const atual = data && (await d.versaoAtual(data));
  if (!atual || !op) { tela.innerHTML = html`<p class="faixa amarela">Escolha a data e a operadora em <a href="#/caixa">Caixas do dia</a>.</p>`; return; }
  const vs = await d.vendasDe(data, atual.hash);
  if (!d.eCompartilhado(op)) { ir(`caixa?data=${data}`); return; }
  const fs = await d.fechamentosDoDia(data, op);
  const sb = await d.sobras(data, op, vs.pagamentos);
  const series = cx.seriesDoDia(vs.pagamentos, op, data);
  const funcs = await d.funcionariosParaEscolha(op);
  tela.innerHTML = html`
    <h1>Novo fechamento de caixa</h1>
    <p><a class="botao-pequeno" href="#/caixa?data=${data}">← Caixas do dia</a></p>
    <p class="data-grupo">Vendas de <b>${fmtIso(data)}</b> <span class="nota">— relatório v${atual.versao} (“${atual.nome}”)</span></p>
    ${fs.length ? cru(html`<div class="operadoras compartilhado-existentes">${fs.map((x) => cru(html`
      <a class="operadora status-${d.statusDe(x)}" href="#/${telaDoFechamento(x)}">
        <span class="op-nome">${d.nomeOperadora(x)} ${selo(d.statusDe(x))}</span>
        <span class="op-qtd">${d.recorteDe(x).descricao()}</span>
        <span class="op-qtd">nº ${x.id} · ${x.comprovantes.length} comprovante(s) · conferente ${x.conferente}</span>
        <span class="op-acao">${x.status === "Aberto" ? "Continuar a digitação ▶" : "Ver resultado ▶"}</span></a>`))}</div>`) : ""}
    <form id="f-novo">
      <fieldset class="compartilhado"><legend><b>${op}</b> em ${fmtIso(data)} — nova pessoa / novo período</legend>
        ${sb.qtd && sb.n_fechamentos ? cru(html`<p class="faixa amarela">Faltam <b>${sb.qtd}</b> de ${sb.total} venda(s) sem fechamento (R$ ${sb.valor}, das ${sb.hora_ini} às ${sb.hora_fim}).</p>`) : ""}
        ${!sb.qtd && sb.n_fechamentos ? cru(html`<p class="faixa amarela">Todas as ${sb.total} vendas de ${op} neste dia já estão em fechamentos.</p>`) : ""}
        ${camposCompartilhado(op, series, null, funcs)}
      </fieldset>
      <section class="passo"><h2>Quem está conferindo</h2>
        <input class="campo-texto" name="conferente" value="${sessao.usuario.nome}" required maxlength="60" ${cru(sup() ? "" : "readonly")}>
        ${sup() ? "" : cru('<small class="nota">(o usuário logado; só Supervisor de caixa/ADMIN troca)</small>')}</section>
      <button class="botao-grande" type="submit">Começar a digitação</button>
    </form>`;
  const f = $("#f-novo", tela);
  f.onsubmit = (e) => { e.preventDefault(); acao(f.querySelector("button[type=submit]"), async () => {
    const form = Object.fromEntries(new FormData(f));
    const [cp, erros] = await d.lerCompartilhado(form, op, data, vs.pagamentos);
    const igual = cp.quem_operou && fs.find((x) => x.quem_operou.toLowerCase() === cp.quem_operou.toLowerCase() &&
      x.nf_ini === cp.nf_ini && x.nf_fim === cp.nf_fim && (x.hora_ini || "") === cp.hora_ini && (x.hora_fim || "") === cp.hora_fim);
    if (igual) {
      avisarDepois(`Já existe o fechamento nº ${igual.id} de ${d.nomeOperadora(igual)} com este caixa/horário — abrindo o existente.`, "aviso");
      return ir(telaDoFechamento(igual));
    }
    if (erros.length) { erros.forEach((x) => avisar(x, "erro")); window.scrollTo(0, 0); return; }
    const conferente = (sup() ? (form.conferente || "").trim() : "") || sessao.usuario.nome;
    const fid = await d.criarFechamento(data, op, conferente, cp);
    ir(`caixa/f/${fid}/digitar`);
  }); };
});

// ============================================================= digitação (F1…F6)

rota("caixa/f/:id/digitar", "Digitação dos comprovantes", "caixa", async (tela, p) => {
  await d.carregarConfig();
  let f = await abrirFechamento(p.id);
  if (f.status !== "Aberto") { ir(`caixa/f/${f.id}/resultado`); return; }
  const CARTS = cx.CARTEIRAS_DIGITACAO;
  const TECLAS = Object.fromEntries(CARTS.map((c) => [TECLA[c], c]));
  tela.innerHTML = html`
    <div class="barra-acoes">${cabFechamento(f)}
      <div class="botoes-linha">
        <a class="botao-pequeno" href="#/caixa?data=${f.data}">← Caixas do dia</a>
        <a class="botao-pequeno dinheiro-link" href="#/caixa/f/${f.id}/dinheiro">💵 Contagem do dinheiro</a>
        <button class="botao-grande processar" type="button" id="processar">Processar ▶</button>
      </div></div>
    <div id="digitacao" class="digitacao">
      <div class="carteiras-botoes" role="radiogroup" aria-label="Carteira">
        ${CARTS.map((c, i) => cru(html`<button type="button" class="cart-botao cart-${i + 1}" data-carteira="${c}"><kbd>${TECLA[c]}</kbd> ${ROTULO[c]}</button>`))}
      </div>
      <div class="entrada-valor">
        <div id="cart-atual" class="cart-atual">CRÉDITO</div>
        <input id="valor" class="valor" type="text" inputmode="decimal" autocomplete="off" placeholder="0,00" aria-label="Valor do comprovante">
        <div id="msg" class="msg" aria-live="polite">Digite o valor e tecle <kbd>Enter</kbd></div>
      </div>
      <div class="contadores">
        ${CARTS.map((c, i) => cru(html`<div class="contador-cart cart-${i + 1}" data-carteira="${c}"><span class="c-nome">${ROTULO[c]}</span>
          <span class="c-qtd">0</span> <small>comprovantes</small> <span class="c-soma">0,00</span></div>`))}
        <div class="contador-cart total"><span class="c-nome">Total digitado</span><span class="c-qtd" id="t-qtd">0</span> <small>comprovantes</small>
          <span class="c-soma" id="t-soma">0,00</span></div>
      </div>
      <p class="atalhos"><kbd>F1</kbd> Crédito · <kbd>F2</kbd> Débito · <kbd>F3</kbd> PIX · <kbd>F4</kbd> Vale · <kbd>F5</kbd> Sangria (opcional) ·
        <kbd>F6</kbd> Dinheiro que sobrou na gaveta · <kbd>Enter</kbd> grava · <kbd>Ctrl</kbd>+<kbd>Z</kbd> desfaz o último · <kbd>Esc</kbd> limpa.
        Aceita <b>54,58</b> ou só os números <b>5458</b>. Tudo é salvo na hora.</p>
      <h2>Lançados <span class="nota">(o mais recente primeiro)</span></h2>
      <div class="rolagem"><table class="tabela lancados"><thead><tr><th>Nº</th><th>Carteira</th><th>Valor</th><th></th></tr></thead>
        <tbody id="lista"></tbody></table></div>
    </div>`;

  const raiz = $("#digitacao", tela), input = $("#valor", tela), msg = $("#msg", tela), lista = $("#lista", tela);
  const chaveCart = "caixa-carteira-" + f.id;
  const ultimo = f.comprovantes.reduce((a, b) => (!a || b.id > a.id ? b : a), null);
  let carteira = (() => {
    try { const c = localStorage.getItem(chaveCart); if (CARTS.includes(c)) return c; } catch {}
    return ultimo ? ultimo.carteira : cx.CARTEIRAS_DIGITACAO[0];
  })();
  let fila = Promise.resolve();
  const mostrar = (t, tipo = "") => { msg.textContent = t; msg.className = "msg " + tipo; };

  function setCarteira(c) {
    carteira = c;
    try { localStorage.setItem(chaveCart, c); } catch {}
    $("#cart-atual", tela).textContent = c;
    raiz.dataset.carteira = c;
    $$(".cart-botao", raiz).forEach((b) => { b.classList.toggle("selecionada", b.dataset.carteira === c); b.setAttribute("aria-checked", b.dataset.carteira === c); });
    input.focus();
  }

  function desenhar(fx) {
    f = fx;
    const e = d.estadoDigitacao(f);
    for (const c of CARTS) {
      const box = $(`.contador-cart[data-carteira="${c}"]`, raiz);
      $(".c-qtd", box).textContent = e.carteiras[c].qtd;
      $(".c-soma", box).textContent = reais(e.carteiras[c].soma);
    }
    $("#t-qtd", tela).textContent = e.total.qtd;
    $("#t-soma", tela).textContent = reais(e.total.soma);
    lista.innerHTML = e.lancados.length ? "" : '<tr><td colspan="4" class="nota">Nenhum comprovante lançado ainda.</td></tr>';
    e.lancados.forEach((l) => lista.appendChild(linha(l)));
  }

  function linha(l) {
    const tr = document.createElement("tr");
    tr.className = "cart-linha-" + (CARTS.indexOf(l.carteira) + 1);
    tr.innerHTML = html`<td>${l.ordem}</td><td>${l.carteira}${l.origem ? cru(html`<small class="nota"> veio do ${l.origem}</small>`) : ""}</td>
      <td class="num">${reais(l.valor)}</td><td class="acoes"><button type="button" class="botao-pequeno" data-a="editar">Editar</button>
      <button type="button" class="botao-pequeno perigo" data-a="excluir">Excluir</button></td>`;
    $("[data-a=editar]", tr).onclick = () => editar(tr, l);
    const exc = $("[data-a=excluir]", tr);
    exc.onclick = () => {
      if (!exc.dataset.confirmar) {              // 1º clique pede confirmação; 2º exclui
        exc.dataset.confirmar = "1"; exc.textContent = "Confirmar exclusão";
        setTimeout(() => { if (exc.isConnected) { delete exc.dataset.confirmar; exc.textContent = "Excluir"; } }, 4000);
        return;
      }
      fila = fila.then(() => d.excluirComprovante(f.id, l.id).then((fx) => { desenhar(fx); mostrar(`Lançamento nº ${l.ordem} excluído.`, "ok"); input.focus(); })
        .catch((e) => mostrar(e.message, "erro")));
    };
    return tr;
  }

  function editar(tr, l) {
    tr.innerHTML = html`<td>${l.ordem}</td><td><select>${CARTS.map((c) => cru(html`<option ${escolhido(c === l.carteira)}>${c}</option>`))}</select></td>
      <td><input type="text" class="valor-edicao" inputmode="decimal" value="${reais(l.valor)}"></td>
      <td class="acoes"><button type="button" class="botao-pequeno" data-a="s">Salvar</button><button type="button" class="botao-pequeno" data-a="c">Cancelar</button></td>`;
    const sel = $("select", tr), campo = $("input", tr);
    const salvar = () => {
      let c;
      try { c = cx.lerValor(campo.value); } catch (e) { mostrar(e.message, "erro"); campo.focus(); return; }
      fila = fila.then(() => d.alterarComprovante(f.id, l.id, sel.value, c).then((fx) => { desenhar(fx); mostrar(`Lançamento nº ${l.ordem} alterado.`, "ok"); input.focus(); })
        .catch((e) => mostrar(e.message, "erro")));
    };
    const cancelar = () => { desenhar(f); input.focus(); };
    $("[data-a=s]", tr).onclick = salvar;
    $("[data-a=c]", tr).onclick = cancelar;
    [campo, sel].forEach((el) => el.addEventListener("keydown", (ev) => {
      if (ev.key === "Enter") { ev.preventDefault(); ev.stopPropagation(); salvar(); }
      if (ev.key === "Escape") { ev.preventDefault(); ev.stopPropagation(); cancelar(); }
    }));
    campo.focus(); campo.select();
  }

  function gravar() {
    let c;
    try { c = cx.lerValor(input.value); } catch (e) { mostrar(e.message, "erro"); input.select(); return; }
    const cart = carteira;
    input.value = "";                          // já libera para o próximo valor
    fila = fila.then(() => d.incluirComprovante(f.id, cart, c).then((fx) => { desenhar(fx); mostrar(`✓ Gravado: ${cart} ${reais(c)}`, "ok"); })
      .catch((e) => { mostrar(`NÃO GRAVADO: ${cart} ${reais(c)} — ${e.message}`, "erro"); if (!input.value) { input.value = reais(c); input.select(); } }));
  }
  function desfazer() {
    fila = fila.then(() => d.desfazer(f.id).then(({ f: fx, desfeito }) => { desenhar(fx); mostrar(`↶ Desfeito: ${desfeito.carteira} ${reais(desfeito.valor)}`, "aviso"); })
      .catch((e) => mostrar(e.message, "erro")));
  }

  $$(".cart-botao", raiz).forEach((b) => { b.onclick = () => setCarteira(b.dataset.carteira); });
  input.addEventListener("keydown", (ev) => {
    if (ev.key === "Enter") { ev.preventDefault(); gravar(); } else if (ev.key === "Escape") input.value = "";
  });
  const teclas = (ev) => {
    if (TECLAS[ev.key]) { ev.preventDefault(); setCarteira(TECLAS[ev.key]); return; }
    const naEdicao = ev.target !== input && ev.target.matches && ev.target.matches("input, select, textarea");
    if ((ev.ctrlKey || ev.metaKey) && (ev.key === "z" || ev.key === "Z") && !naEdicao && !input.value) { ev.preventDefault(); desfazer(); }
  };
  const clique = (ev) => { if (!ev.target.closest("input, select, button, a, textarea, dialog")) input.focus(); };
  const ajuda = (ev) => ev.preventDefault();
  document.addEventListener("keydown", teclas);
  document.addEventListener("click", clique);
  window.addEventListener("help", ajuda);

  $("#processar", tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    await fila;
    await d.marcarProcessado(f.id);
    const n = await d.registrarValesDoFechamento(await d.fechamento(f.id));
    if (n) avisarDepois(`${n} vale(s) de SÓCIO lançado(s) na Gestão dos Sócios como “Consumo na loja (vale)”.`, "aviso");
    ir(`caixa/f/${f.id}/resultado`);
  });

  setCarteira(carteira);
  desenhar(f);
  return () => { document.removeEventListener("keydown", teclas); document.removeEventListener("click", clique); window.removeEventListener("help", ajuda); };
});

// ============================================================= resultado

const TIPOS_OC = [...cx.ERROS, ...cx.SUGESTOES, cx.OK];

function htmlResultado(f, r, extra) {
  const aberto = f.status === "Aberto";
  const st = d.statusDe(f);
  const { versao, versaoAtual, comp } = extra;
  const din = r.dinheiro;
  const sg = r.sangrias;
  const op = d.nomeOperadora(f);
  const linhaSangria = (s, tipo) => {
    let quem = "", botao = "";
    if (tipo === "minha") {
      quem = html`<span class="selo ok">${op}</span>${!s.dono || f.quem_operou ? cru(' <small class="nota">(confirmada neste fechamento)</small>') : ""}`;
      if (aberto && (!s.dono || f.quem_operou)) botao = html`<button class="botao-pequeno" data-sangria="${s.chave}" data-marcar="0">Desmarcar</button>`;
    } else if (tipo === "confirmar") {
      quem = html`<span class="selo revisar">a confirmar</span> <small class="nota">${s.no_horario ? "dentro do horário deste fechamento — provável" : "fora do horário deste fechamento"}</small>`;
      if (aberto) botao = html`<button class="botao-pequeno ${s.no_horario ? "destaque" : ""}" data-sangria="${s.chave}" data-marcar="1">Confirmar: é de ${f.quem_operou || f.operadora}</button>`;
    } else if (tipo === "semdono") {
      quem = html`<span class="selo revisar">sem dono — código ${s.codigo} sem cadastro</span>`;
      if (aberto) botao = html`<label class="em-linha"><input type="checkbox" data-lembrar="${s.chave}" checked> lembrar: código ${s.codigo} = ${f.operadora}</label>
        <button class="botao-pequeno destaque" data-sangria="${s.chave}" data-marcar="1" data-codigo="${s.codigo}">É deste caixa</button>`;
    } else quem = html`${s.dono}`;
    return cru(html`<tr class="${tipo === "outro" ? "inativo" : tipo === "minha" ? "" : "vale-socio"}"><td>${s.hora}</td><td>${tipo === "outro" ? s.observacao || "—" : cru(html`<b>${s.observacao || "—"}</b>`)}</td>
      <td class="num">${s.valor}</td><td>${s.codigo}</td><td>${cru(quem)}</td><td class="nao-imprimir">${cru(botao)}</td></tr>`);
  };
  const temSangria = sg.minhas.length || sg.sem_dono.length || sg.de_outros.length || (sg.a_confirmar || []).length;

  return html`
  <div class="barra-acoes nao-imprimir"><div>
      <a class="botao-pequeno" href="#/caixa?data=${f.data}">← Caixas do dia</a>
      ${aberto ? cru(html`<a class="botao-pequeno" href="#/caixa/f/${f.id}/digitar">✎ Voltar à digitação</a>`) : ""}</div>
    <button class="botao-grande baixar" type="button" data-imprimir>🖨 Imprimir / salvar PDF</button></div>

  <h1>Fechamento de caixa — ${op}</h1>
  <p class="periodo"><span><b>Vendas de:</b> ${fmtIso(f.data)}</span><span><b>Conferente:</b> ${f.conferente}</span>
    <span><b>Status:</b> <span class="selo ${{ FECHADO: "ok", REVER: "rever" }[st] || "revisar"}">${st}</span></span>
    <span class="nota">nº ${f.id} · relatório ${r.relatorio}${versao ? cru(html` · <b>versão v${versao.versao}</b> (enviada em ${fmtIso(versao.enviado_em)}${versao.enviado_por ? " por " + versao.enviado_por : ""})`) : ""}${versaoAtual && versao && versaoAtual.versao !== versao.versao ? cru(html` · <span class="selo revisar">há versão mais nova: v${versaoAtual.versao}</span>`) : ""}${f.fechado_em ? " · fechado em " + fmtIso(f.fechado_em) : ""}</span></p>

  ${f.rever ? cru(html`<div class="faixa-rever"><b>REVER</b> — ${f.rever_motivo}. ${f.status === "Fechado" ? "O resultado abaixo é o do fechamento (versão antiga). Um Supervisor de caixa pode reabrir para conferir de novo com a versão atual." : ""}</div>`) : ""}
  ${comp ? cru(html`<div class="compartilhado-box">
    <p><span class="selo sugestao">usuário compartilhado</span> <b>${f.operadora}</b> — operou: <b>${f.quem_operou || "NÃO INFORMADO"}</b> · <b>${comp.recorte}</b> · ${r.qtd_vendas} venda(s) neste fechamento</p>
    ${comp.outros.length ? cru(html`<p class="nota" style="text-align:left">Outros fechamentos de ${f.operadora} neste dia:
      ${comp.outros.map((x, i) => cru(html`<a href="#/caixa/f/${x.id}/resultado">nº ${x.id} — ${x.nome}, ${x.recorte} (${x.status})</a>${i < comp.outros.length - 1 ? "; " : ""}`))}</p>`) : ""}
    ${comp.sobras.qtd ? cru(html`<p class="faixa amarela">⚠ Sobraram <b>${comp.sobras.qtd}</b> de ${comp.sobras.total} venda(s) de ${f.operadora} em ${fmtIso(f.data)} SEM fechamento
      (R$ ${comp.sobras.valor}, das ${comp.sobras.hora_ini} às ${comp.sobras.hora_fim}; NF ${comp.sobras.nfs.slice(0, 10).join(", ")}${comp.sobras.qtd > 10 ? "…" : ""}).
      <a class="nao-imprimir" href="#/caixa/novo?data=${f.data}&op=${encodeURIComponent(f.operadora)}">Abrir o fechamento de quem operou nesse período</a></p>`)
    : cru(html`<p class="nota" style="text-align:left">✓ Todas as ${comp.sobras.total} vendas de ${f.operadora} no dia estão em fechamentos, sem repetição.</p>`)}
  </div>`) : ""}

  <div class="contagem"><span class="selo ok">${r.n_ok} OK</span>
    <span class="selo sugestao">${r.n_sugestoes} sugestão(ões)${aberto && r.n_pendentes ? ` — ${r.n_pendentes} a decidir` : ""}</span>
    <span class="selo problema">${r.n_erros} erro(s)</span></div>

  <h2>Resumo do fechamento</h2>
  <div class="rolagem"><table class="tabela resumo-fech">
    <thead><tr><th>Item</th><th>Sistema (qtd)</th><th>Sistema (R$)</th><th>Conferido (qtd)</th><th>Conferido (R$)</th><th>Diferença</th><th>Situação</th></tr></thead>
    <tbody>${r.resumo_fechamento.map((l) => cru(html`<tr><td><b>${l.rotulo}</b></td><td class="num">${l.qtd_sistema ?? ""}</td><td class="num">${l.sistema}</td>
      <td class="num">${l.qtd_conferido ?? ""}</td><td class="num">${l.conferido}</td><td class="num">${l.diferenca}</td><td class="classe-${l.classe}">${l.situacao}</td></tr>`))}</tbody>
  </table></div>

  <div class="dinheiro-box" id="dinheiro"><h2>💵 Dinheiro</h2>
    ${din.conta ? cru(html`<p class="dinheiro-conta conta-aberta"><b>${din.conta}</b></p>`) : ""}
    <p class="dinheiro-conta">Dinheiro lançado <b>${din.lancado || "—"}</b>${din.origem_lancado ? cru(html` <small class="nota">(${din.origem_lancado})</small>`) : ""}
      + sangrias do relatório <b>${din.sangrias}</b> <small class="nota">(${din.qtd_sangrias})</small>
      − troco <b>${din.suprimento}</b> <small class="nota">(${din.origem_suprimento})</small>
      = <b>${din.total_conferido || "—"}</b> × vendas em dinheiro <b>${din.vendas}</b> <small class="nota">(${din.qtd_vendas} venda(s))</small>
      ${din.diferenca ? cru(html` · diferença <b>${din.diferenca}</b>`) : ""}</p>
    ${din.aviso ? cru(html`<p class="faixa amarela">${din.aviso}</p>`) : ""}
    <span class="dinheiro-situacao ${din.situacao === "CONFERE" ? "ok" : din.situacao ? "problema" : "falta"}">${din.rotulo}</span>
    ${aberto ? cru(html`<a class="botao-pequeno nao-imprimir" href="#/caixa/f/${f.id}/dinheiro">Contagem por cédulas</a>`) : ""}
    ${din.total_suprimento_relatorio ? cru(html`<p class="nota" style="text-align:left">Total Suprimento no relatório (todas as operadoras): ${din.total_suprimento_relatorio}.</p>`) : ""}
  </div>

  <h2 id="sangrias">Sangrias do dia</h2>
  <div class="rolagem"><table class="tabela"><thead><tr><th>Hora</th><th>Observação</th><th>Valor</th><th>Código Siscomsoft</th><th>De quem</th><th class="nao-imprimir"></th></tr></thead>
    <tbody>${sg.minhas.map((s) => linhaSangria(s, "minha"))}${(sg.a_confirmar || []).map((s) => linhaSangria(s, "confirmar"))}
      ${sg.sem_dono.map((s) => linhaSangria(s, "semdono"))}${sg.de_outros.map((s) => linhaSangria(s, "outro"))}
      ${temSangria ? "" : cru('<tr><td colspan="6" class="nota">Nenhuma sangria no relatório deste dia.</td></tr>')}</tbody></table></div>
  <p class="nota nao-imprimir" style="text-align:left">Códigos do Siscomsoft → operadora: <a href="#/caixa/codigos">configurar</a>.</p>

  <h2 id="vales">Vales funcionário <span class="contador">${r.vales.length}</span></h2>
  ${r.vales.length ? cru(html`<div class="rolagem"><table class="tabela"><thead><tr><th>Quem comprou</th><th>Documento</th><th>Hora</th><th>Valor</th></tr></thead>
    <tbody>${r.vales.map((v) => cru(html`<tr><td><b>${v.nome}</b> <small class="nota">cód. ${v.codigo_cliente}</small></td><td>${v.documento}</td>
      <td>${(v.hora || "").slice(-8)}</td><td class="num">${v.valor}</td></tr>`))}</tbody></table></div>`)
    : cru('<p class="nota" style="text-align:left">Nenhum vale desta operadora no dia.</p>')}

  <h2 id="ocorrencias">Ocorrências</h2>
  <div class="filtros-tipo nao-imprimir" role="group" aria-label="Filtrar ocorrências">
    <button type="button" class="filtro ativo" data-filtro="">Todas (${r.ocorrencias.length})</button>
    <button type="button" class="filtro" data-filtro="problemas">Só problemas (${r.n_sugestoes + r.n_erros})</button>
    ${TIPOS_OC.filter((t) => r.contagem[t]).map((t) => cru(html`<button type="button" class="filtro" data-filtro="${t}">${t} (${r.contagem[t]})</button>`))}
  </div>
  <div class="rolagem"><table class="tabela ocorrencias" id="tabela-ocorrencias">
    <thead><tr><th>Situação</th><th>Carteira</th><th>Comprovante</th><th>Sistema</th><th>Detalhe</th><th class="nao-imprimir"></th></tr></thead>
    <tbody>${r.ocorrencias.length ? r.ocorrencias.map((o) => cru(html`
      <tr class="oc-${o.classe}${o.decisao ? " decidida-" + o.decisao : ""}" data-tipo="${o.tipo}" data-classe="${o.classe}">
        <td class="sit">${o.tipo}${o.decisao === "confirmada" ? cru("<br><small>✓ confirmada</small>") : ""}</td>
        <td>${ROTULO[o.carteira] || o.carteira}</td>
        <td>${o.comprovantes.length ? o.comprovantes.map((c) => cru(html`<div>nº ${c.ordem} · ${c.carteira} <b>${c.valor}</b></div>`)) : cru('<span class="nota">—</span>')}</td>
        <td>${o.sistema.length ? o.sistema.map((s) => cru(html`<div>${s.documento} · ${s.hora} · ${s.carteira} <b>${s.valor}</b></div>`)) : cru('<span class="nota">—</span>')}</td>
        <td>${o.mensagem}</td>
        <td class="nao-imprimir acoes">${aberto && o.classe === "sugestao" ? cru(o.decisao === "confirmada"
          ? html`<button class="botao-pequeno" data-decidir="desfazer" data-chave="${o.chave}">Desfazer</button>`
          : html`<button class="botao-pequeno confirmar" data-decidir="confirmada" data-chave="${o.chave}">Confirmar</button>
                 <button class="botao-pequeno perigo" data-decidir="rejeitada" data-chave="${o.chave}">Rejeitar</button>`) : ""}</td>
      </tr>`)) : cru('<tr><td colspan="6" class="nota">Nenhuma venda em cartão/PIX e nenhum comprovante digitado.</td></tr>')}</tbody></table></div>
  <p class="legenda nao-imprimir"><span class="oc-ok">verde = OK</span> <span class="oc-sugestao">laranja = sugestão (confirme ou rejeite)</span>
    <span class="oc-erro">vermelho = erro</span>. Rejeitar uma sugestão devolve os itens para “sem comprovante” / “comprovante sem venda”.</p>

  <h2>Observação</h2>
  ${aberto ? cru(html`<textarea id="obs" rows="3" class="campo-texto obs" placeholder="Ex.: comprovante do débito de 54,58 estava rasgado">${f.observacao}</textarea>
    <div class="botoes-linha nao-imprimir"><button class="botao-pequeno" type="button" id="salvar-obs">Salvar observação</button>
      <button class="botao-grande fechar" type="button" id="fechar">Fechar o caixa (só leitura)</button></div>`)
  : cru(html`<p class="obs-lida">${f.observacao || "—"}</p>
    ${sup() ? cru(html`<p class="nao-imprimir"><button class="botao-pequeno" type="button" id="reabrir">Reabrir</button></p>`)
      : cru('<p class="nota nao-imprimir" style="text-align:left">Para reabrir, peça a um <b>Supervisor de caixa</b> ou ao ADMIN.</p>')}`)}
  ${sup() ? cru(html`<p class="nao-imprimir"><a class="botao-pequeno" href="#/caixa/f/${f.id}/mover">↔ Mover para outro caixa</a> <small class="nota">(quando o conferente escolheu a operadora errada)</small></p>`) : ""}
  ${sup() ? cru('<p class="nao-imprimir"><button class="botao-pequeno perigo" type="button" id="apagar">🗑 Apagar este fechamento</button></p>') : ""}

  ${f.eventos && f.eventos.length ? cru(html`<h2>Registro</h2><ul class="eventos">${f.eventos.map((e) => cru(html`<li>${fmtIso(e.em)} — <b>${e.tipo}</b>${e.texto ? ": " + e.texto : ""}</li>`))}</ul>`) : ""}

  ${comp && aberto ? cru(html`<details class="nao-imprimir avancado"><summary>Avançado — dividir usuário compartilhado (quem operou / caixa / horário)</summary>
    <form id="f-comp">${camposCompartilhado(f.operadora, comp.series, f, comp.funcs)}<button class="botao-pequeno destaque" type="submit">Salvar</button></form></details>`) : ""}`;
}

rota("caixa/f/:id/resultado", "Resultado do fechamento", "caixa", async (tela, p) => {
  await d.carregarConfig();
  const fid = +p.id;
  const desenhar = async (manterRolagem = false) => {
    const y = window.scrollY;
    const f = await abrirFechamento(fid);
    const r = f.status === "Fechado" && f.resultado ? JSON.parse(f.resultado) : await d.calcular(f);
    const doc = await banco.obter("caixa_versoes", f.data);
    const versao = doc && doc.versoes.find((v) => v.hash === f.hash);
    const versaoAtual = doc && doc.versoes.find((v) => v.versao === doc.atual);
    let comp = null;
    if (d.eCompartilhado(f.operadora)) {
      const vs = await d.vendasDe(f.data, f.hash);
      comp = { sobras: await d.sobras(f.data, f.operadora, vs.pagamentos), series: cx.seriesDoDia(vs.pagamentos, f.operadora, f.data), funcs: f.status === "Aberto" ? await d.funcionariosParaEscolha(f.operadora) : [],
        recorte: d.recorteDe(f).descricao(),
        outros: (await d.fechamentosDoDia(f.data, f.operadora, fid)).map((x) => ({ id: x.id, nome: d.nomeOperadora(x), recorte: d.recorteDe(x).descricao(), status: d.statusDe(x) })) };
    }
    tela.innerHTML = htmlResultado(f, r, { versao, versaoAtual, comp });
    if (manterRolagem) window.scrollTo(0, y);
    ligar(f);
  };
  const ligar = (f) => {
    $("[data-imprimir]", tela).onclick = () => window.print();
    const filtros = $$(".filtro", tela);
    filtros.forEach((b) => { b.onclick = () => {
      filtros.forEach((x) => x.classList.toggle("ativo", x === b));
      const fl = b.dataset.filtro;
      $$("#tabela-ocorrencias tbody tr[data-tipo]", tela).forEach((tr) => {
        tr.hidden = fl === "problemas" ? tr.dataset.classe === "ok" : fl !== "" && tr.dataset.tipo !== fl;
      });
    }; });
    $$("[data-decidir]", tela).forEach((b) => { b.onclick = () => acao(b, async () => { await d.decidir(fid, b.dataset.chave, b.dataset.decidir); await desenhar(true); }); });
    $$("[data-sangria]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
      const marcar = b.dataset.marcar === "1";
      await d.marcarSangria(fid, b.dataset.sangria, marcar);
      if (d.eCompartilhado(f.operadora)) avisar(marcar ? `Sangria confirmada para ${d.nomeOperadora(f)}.` : "Sangria retirada deste fechamento.");
      else if (marcar && b.dataset.codigo) {
        const lembrar = $(`[data-lembrar="${b.dataset.sangria}"]`, tela);
        if (lembrar && lembrar.checked) {
          await d.salvarCodigo(b.dataset.codigo, f.operadora);
          avisar(`Código ${b.dataset.codigo} do Siscomsoft agora é de “${f.operadora}” — próximas sangrias dele já vêm marcadas.`);
        }
      }
      await desenhar(true);
    }); });
    const obs = $("#obs", tela);
    if (obs) {
      $("#salvar-obs", tela).onclick = (e) => acao(e.currentTarget, async () => { await d.salvarObservacao(fid, obs.value.trim()); avisar("Observação salva."); });
      $("#fechar", tela).onclick = (e) => acao(e.currentTarget, async () => {
        await d.fechar(fid, obs.value.trim());
        avisarDepois("Fechamento FECHADO. Para alterar, use “Reabrir” informando o motivo.");
        ir(`caixa/f/${fid}/resultado`);
      });
    }
    const re = $("#reabrir", tela);
    if (re) re.onclick = () => acao(re, () => reabrirComMotivo(fid, `caixa/f/${fid}/resultado`));
    const ap = $("#apagar", tela);
    if (ap) ap.onclick = () => acao(ap, () => apagarComMotivo(fid, `caixa?data=${f.data}`));
    const fc = $("#f-comp", tela);
    if (fc) fc.onsubmit = (e) => { e.preventDefault(); acao(fc.querySelector("button"), async () => {
      const vs = await d.vendasDe(f.data, f.hash);
      const [cp, erros] = await d.lerCompartilhado(Object.fromEntries(new FormData(fc)), f.operadora, f.data, vs.pagamentos, fid);
      if (erros.length) { erros.forEach((x) => avisar(x, "erro")); window.scrollTo(0, 0); return; }
      await d.alterarCompartilhado(fid, cp);
      avisarDepois("Quem operou / caixa / horário atualizados.");
      ir(`caixa/f/${fid}/resultado`);
    }); };
  };
  await desenhar();
});

// ============================================================= contagem do dinheiro

rota("caixa/f/:id/dinheiro", "Contagem do dinheiro", "caixa", async (tela, p) => {
  const f = await abrirFechamento(p.id);
  const din = f.dinheiro || { modo: "cedulas", cedulas: {}, contado: null, suprimento: null };
  const aberto = f.status === "Aberto";
  const campoQtd = (v, moeda) => cru(html`<label class="cedula ${moeda ? "moeda" : "nota"}">R$ ${reais(v)}
    <input type="number" min="0" step="1" name="q_${v}" data-valor="${v}" value="${din.cedulas[v] || ""}" placeholder="0" inputmode="numeric">
    <small class="subtotal"></small></label>`);
  tela.innerHTML = html`
    <div class="barra-acoes">${cabFechamento(f)}<div class="botoes-linha">
      ${aberto ? cru(html`<a class="botao-pequeno" href="#/caixa/f/${f.id}/digitar">← Voltar à digitação</a>`) : ""}
      <a class="botao-pequeno" href="#/caixa/f/${f.id}/resultado">Resultado</a></div></div>
    <h1>💵 Contagem do dinheiro da gaveta</h1>
    <p class="nota" style="text-align:left">Lance aqui só o dinheiro que <b>sobrou na gaveta</b> (as sangrias do relatório já são somadas automaticamente).
      Se preferir, lance na digitação com <kbd>F6</kbd> — se houver lançamentos F6, eles valem no lugar desta contagem.
      <b>O valor esperado só aparece no resultado, depois de Processar</b> (conferência às cegas).</p>
    <form class="form-ocorrencia" id="form-dinheiro">
      <div class="modo-dinheiro" role="radiogroup">
        <label><input type="radio" name="modo" value="cedulas" ${marcado(din.modo !== "total")}> Contar por cédulas e moedas</label>
        <label><input type="radio" name="modo" value="total" ${marcado(din.modo === "total")}> Digitar o total direto</label></div>
      <div id="bloco-cedulas"><h2>Cédulas</h2><div class="grade-cedulas">${cx.CEDULAS.map((v) => campoQtd(v, false))}</div>
        <h2>Moedas</h2><div class="grade-cedulas">${cx.MOEDAS.map((v) => campoQtd(v, true))}</div>
        <div class="total-contado">Total contado: R$ <span id="total-cedulas">0,00</span></div></div>
      <div id="bloco-total"><label class="campo">Total contado (R$) <small>(ex.: 1.230,91 ou só os números 123091)</small>
        <input type="text" name="total" class="campo-texto valor-reais" inputmode="decimal" autocomplete="off"
          value="${din.modo === "total" && din.contado !== null ? reais(din.contado) : ""}"></label></div>
      <label class="campo">Suprimento / troco inicial (R$) <small>(deixe vazio para usar o do relatório; se o relatório não detalhar, conta como 0,00)</small>
        <input type="text" name="suprimento" class="campo-texto campo-curto" inputmode="decimal" autocomplete="off"
          value="${din.suprimento !== null && din.suprimento !== undefined ? reais(din.suprimento) : ""}" placeholder="ex.: 100,00"></label>
      ${aberto ? cru(`<div class="botoes-linha"><button class="botao-pequeno destaque" type="submit" value="ficar">Salvar contagem</button>
        <button class="botao-pequeno" type="submit" value="digitar">Salvar e voltar à digitação</button></div>`)
        : cru('<p class="faixa amarela">Fechamento FECHADO — só leitura.</p>')}
    </form>`;
  const form = $("#form-dinheiro", tela);
  const somar = () => {
    let t = 0;
    $$("input[data-valor]", form).forEach((i) => {
      const q = parseInt(i.value || "0", 10) || 0, v = +i.dataset.valor;
      t += q * v;
      i.parentNode.querySelector(".subtotal").textContent = q ? "= R$ " + reais(q * v) : "";
    });
    $("#total-cedulas", tela).textContent = reais(t);
  };
  const modo = () => {
    const total = $('input[name="modo"]:checked', form).value === "total";
    $("#bloco-cedulas", tela).hidden = total;
    $("#bloco-total", tela).hidden = !total;
  };
  form.addEventListener("input", somar);
  $$('input[name="modo"]', form).forEach((r) => r.addEventListener("change", modo));
  somar(); modo();
  form.onsubmit = (e) => { e.preventDefault(); acao(e.submitter, async () => {
    const m = form.modo.value === "total" ? "total" : "cedulas";
    const erros = [], cedulas = {};
    let contado = null;
    if (m === "cedulas") {
      for (const v of [...cx.CEDULAS, ...cx.MOEDAS]) {
        const t = form[`q_${v}`].value.trim();
        if (t) { if (!/^\d+$/.test(t)) erros.push(`Quantidade inválida em R$ ${reais(v)}.`); else if (+t) cedulas[v] = +t; }
      }
      contado = cx.totalContagem(cedulas);
    } else {
      const t = form.total.value.trim();
      try { contado = ["0", "0,00", "0,0"].includes(t) ? 0 : cx.lerValor(t); } catch (er) { erros.push(`Total contado: ${er.message}`); }
    }
    let suprimento = null;
    if (form.suprimento.value.trim()) { try { suprimento = cx.lerValor(form.suprimento.value); } catch (er) { erros.push(`Suprimento: ${er.message}`); } }
    if (erros.length) { erros.forEach((x) => avisar(x, "erro")); return; }
    await d.salvarDinheiro(f.id, m, cedulas, contado, suprimento);
    if (e.submitter && e.submitter.value === "digitar") { avisarDepois(`Contagem salva: R$ ${reais(contado)}.`); ir(`caixa/f/${f.id}/digitar`); }
    else avisar(`Contagem salva: R$ ${reais(contado)}.`);
  }); };
});

// ============================================================= histórico

rota("caixa/historico", "Histórico de fechamentos", "caixa", async (tela, _p, q) => {
  await d.carregarConfig();
  const data = /^\d{4}-\d{2}-\d{2}$/.test(q.data || "") ? q.data : "";
  const mes = data ? "" : (/^\d{4}-\d{2}$/.test(q.mes || "") ? q.mes : hojeIso().slice(0, 7));
  const operadora = (q.operadora || "").trim();
  const itens = await d.listar({ data, mes, operadora });
  const rever = itens.filter((f) => f.rever && f.status === "Fechado");
  const sobras = [], vistos = new Set();
  for (const f of itens) {
    const k = f.data + "|" + f.operadora;
    if (vistos.has(k) || !d.eCompartilhado(f.operadora)) continue;
    vistos.add(k);
    try {
      const vs = await d.vendasDe(f.data, f.hash);
      const sb = await d.sobras(f.data, f.operadora, vs.pagamentos);
      if (sb.qtd) sobras.push({ data: f.data, operadora: f.operadora, ...sb });
    } catch { /* relatório ilegível não impede a tela */ }
  }
  tela.innerHTML = html`
    <div class="barra-acoes"><h1>Histórico de fechamentos</h1>
      <div class="botoes-linha"><a class="botao-pequeno" href="#/caixa">← Caixas do dia</a>
        <a class="botao-pequeno" href="#/caixa/conferencia?data=${data || hojeIso()}">🖨 Imprimir conferência do dia</a></div></div>
    <form class="em-linha" id="f-hist">
      <label>Mês <input type="month" name="mes" value="${mes}"></label>
      <label>ou dia <input type="date" name="data" value="${data}"></label>
      <label>Operadora <input class="campo-texto campo-curto" name="operadora" value="${operadora}" placeholder="login ou nome"></label>
      <button class="botao-pequeno" type="submit">Filtrar</button>
    </form>
    ${rever.length ? cru(html`<div class="faixa-rever"><b>${rever.length} fechamento(s) para REVER</b> (o relatório mudou depois de fechado):
      ${rever.map((f, i) => cru(html`<a href="#/caixa/f/${f.id}/resultado">nº ${f.id} — ${d.nomeOperadora(f)} ${fmtIso(f.data)}</a>${i < rever.length - 1 ? "; " : ""}`))}</div>`) : ""}
    ${sobras.map((s) => cru(html`<p class="faixa amarela">⚠ ${s.operadora} em ${fmtIso(s.data)}: ${s.qtd} de ${s.total} venda(s) ainda SEM fechamento (R$ ${s.valor}, das ${s.hora_ini} às ${s.hora_fim}).
      <a href="#/caixa/novo?data=${s.data}&op=${encodeURIComponent(s.operadora)}">Abrir fechamento</a></p>`))}
    <div class="rolagem"><table class="tabela">
      <thead><tr><th>Nº</th><th>Vendas de</th><th>Operadora</th><th>Conferente</th><th>Status</th><th>Comprovantes</th><th>Atualizado</th><th></th></tr></thead>
      <tbody>${itens.length ? itens.map((f) => cru(html`<tr><td>${f.id}</td><td>${fmtIso(f.data)}</td>
        <td><b>${d.nomeOperadora(f)}</b>${d.eCompartilhado(f.operadora) ? cru(html`<br><small class="nota">${d.recorteDe(f).descricao()}</small>`) : ""}</td>
        <td>${f.conferente}</td><td>${selo(d.statusDe(f))}</td><td class="num">${f.comprovantes.length}</td><td>${fmtIso(f.atualizado_em)}</td>
        <td><a class="botao-pequeno" href="#/${telaDoFechamento(f)}">${f.status === "Aberto" ? "Continuar ▶" : "Resultado ▶"}</a></td></tr>`))
        : cru('<tr><td colspan="8" class="nota">Nenhum fechamento neste período.</td></tr>')}</tbody></table></div>
    <p class="nota" style="text-align:left">Mostra até 300 fechamentos, os mais novos primeiro.</p>`;
  const fh = $("#f-hist", tela);
  fh.data.onchange = () => { if (fh.data.value) fh.mes.value = ""; };
  fh.mes.onchange = () => { if (fh.mes.value) fh.data.value = ""; };
  fh.onsubmit = (e) => {
    e.preventDefault();
    const qs = new URLSearchParams();
    if (fh.data.value) qs.set("data", fh.data.value); else if (fh.mes.value) qs.set("mes", fh.mes.value);
    if (fh.operadora.value.trim()) qs.set("operadora", fh.operadora.value.trim());
    ir(`caixa/historico?${qs}`);
  };
});

// ============================================================= códigos do Siscomsoft

rota("caixa/codigos", "Códigos do Siscomsoft", "caixa", async (tela) => {
  const mapa = await d.codigos();
  const vistos = {}, usuarios = new Set();
  for (const v of (await d.datasAtuais()).slice(0, 7)) {          // últimas datas: códigos que aparecem nas sangrias
    try {
      const vs = await d.vendasDe(v.data, v.hash);
      for (const s of [...vs.sangrias, ...vs.suprimentos]) vistos[s.usuario_codigo] = (vistos[s.usuario_codigo] || 0) + 1;
      vs.pagamentos.forEach((p) => p.usuario && usuarios.add(p.usuario));
    } catch { /* ignora */ }
  }
  const semCadastro = Object.keys(vistos).filter((c) => c && !(c in mapa)).sort();
  tela.innerHTML = html`
    <div class="barra-acoes"><h1>Códigos do Siscomsoft</h1>
      <div class="botoes-linha"><a class="botao-pequeno" href="#/caixa">← Caixas do dia</a></div></div>
    <p class="nota" style="text-align:left">No bloco “Sangria” do relatório, o Siscomsoft mostra o <b>código</b> do usuário, não o login.
      Cadastre aqui qual login é cada código: as sangrias passam a entrar sozinhas no caixa certo.</p>
    ${semCadastro.length ? cru(html`<p class="faixa amarela">Códigos que aparecem nas sangrias e ainda não têm dono: <b>${semCadastro.join(", ")}</b>.</p>`) : ""}
    <div class="rolagem"><table class="tabela" style="max-width:640px"><thead><tr><th>Código</th><th>Operadora (login)</th><th>Sangrias vistas</th><th></th></tr></thead>
      <tbody>${Object.keys(mapa).length ? Object.entries(mapa).sort().map(([c, u]) => cru(html`<tr><td>${c}</td><td><b>${u}</b></td><td class="num">${vistos[c] || 0}</td>
        <td><button class="botao-pequeno perigo" data-remover="${c}">Remover</button></td></tr>`)) : cru('<tr><td colspan="4" class="nota">Nenhum código cadastrado.</td></tr>')}</tbody></table></div>
    <h2>Cadastrar código</h2>
    <form id="f-cod" class="em-linha">
      <label>Código <input class="campo-texto campo-curto" name="codigo" inputmode="numeric" required list="cods-vistos"></label>
      <datalist id="cods-vistos">${semCadastro.map((c) => cru(html`<option value="${c}">`))}</datalist>
      <label>Usuário <input class="campo-texto campo-curto" name="usuario" required list="usuarios-vistos" placeholder="ex.: rainyb"></label>
      <datalist id="usuarios-vistos">${[...usuarios].sort().map((u) => cru(html`<option value="${u}">`))}</datalist>
      <button class="botao-pequeno destaque" type="submit">Salvar</button>
    </form>`;
  const fc = $("#f-cod", tela);
  fc.onsubmit = (e) => { e.preventDefault(); acao(fc.querySelector("button"), async () => {
    const codigo = fc.codigo.value.trim(), usuario = fc.usuario.value.trim();
    if (!/^\d+$/.test(codigo) || !usuario) throw new Error("Informe o código (só números) e o usuário (login do Siscomsoft, ex.: rainyb).");
    await d.salvarCodigo(codigo, usuario);
    avisarDepois(`Código ${codigo} → ${usuario} salvo.`);
    ir("caixa/codigos");
  }); };
  $$("[data-remover]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    if (!(await confirmar(`Remover o código ${b.dataset.remover}?`, "Remover"))) return;
    await d.removerCodigo(b.dataset.remover);
    avisarDepois(`Código ${b.dataset.remover} removido.`);
    ir("caixa/codigos");
  }); });
});

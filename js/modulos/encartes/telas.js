// Encartes Rápidos — telas (porta de web/encartes.py, templates/encartes/* e static/encartes/encartes.js).
// Fluxo: listas de impressão (cada encarte com nº de cópias) → prévia ao vivo (desenhada aqui no navegador) →
// impressão A4 (1, 2 ou 4 por folha, ou 1 encarte grande em 2 ou 4 folhas) ou PDF. A lista colada do WhatsApp vira
// encartes para a pessoa conferir antes de imprimir. Apagar listas e encartes do histórico: só ADMIN.
import { rota, ir } from "../../main.js";
import { html, cru, avisar, avisarDepois, acao, confirmar, $, $$ } from "../../ui.js";
import * as sessao from "../../sessao.js";
import * as d from "./dados.js";
import * as R from "../../encartes/render.js";
import { UNIDADES, MAX_ITENS, lerPreco, fmtPrecoOuVazio as fmtPreco, normalizarItem, interpretarLista } from "../../encartes/texto.js";

const hojeBr = () => { const x = new Date(), z = (n) => String(n).padStart(2, "0"); return `${z(x.getDate())}/${z(x.getMonth() + 1)}/${x.getFullYear()}`; };
const fmtQuando = (iso) => (iso ? `${iso.slice(8, 10)}/${iso.slice(5, 7)}/${iso.slice(0, 4)} ${iso.slice(11, 16)}` : "");
const maiusc = (s) => String(s || "").replace(/\s+/g, " ").trim().toUpperCase();
const adiar = (fn, ms) => { let t; const f = (...a) => { clearTimeout(t); t = setTimeout(() => fn(...a), ms); }; f.cancelar = () => clearTimeout(t); return f; };
/** Coloca a prévia desenhada numa <img> (data-enc = JSON do encarte, data-w = largura). */
async function desenharImgs(raiz) {
  for (const im of $$("img[data-enc]", raiz)) {
    try { im.src = await R.previa(JSON.parse(im.dataset.enc), Number(im.dataset.w) || 200); } catch (e) { console.error(e); }
  }
}
const imgEnc = (it, w, alt = "") => cru(html`<img loading="lazy" alt="${alt}" data-w="${w}" data-enc="${JSON.stringify(it)}">`);

// ------------------------------------------------------------- início

rota("encartes", "Encartes", "encartes", async (tela) => {
  const [ls, us] = await Promise.all([d.listas(), d.usados("", 24)]);
  const admin = sessao.eAdmin();
  tela.innerHTML = html`
    <h1>🏷 Encartes Rápidos</h1>
    <p class="nota" style="text-align:left">Cartazes de <b>OFERTA</b> prontos para imprimir em A4 (1, 2 ou 4 por folha, ou um encarte grande em 2 ou 4 folhas).
      Crie uma lista, digite os encartes (ou cole a lista do WhatsApp), confira a prévia e imprima ou salve em PDF.</p>
    <form id="f-nova" class="enc-nova">
      <label>Nome da lista <input type="text" name="nome" maxlength="80" placeholder="em branco = Ofertas + data de hoje"></label>
      <button class="botao-pequeno destaque" type="submit">➕ Nova lista</button>
    </form>
    <h2>Listas salvas</h2>
    ${ls.length ? cru(html`<div class="rolagem"><table class="tabela" id="enc-listas">
      <thead><tr><th>Lista</th><th>Encartes</th><th>Cópias</th><th>Atualizada</th><th>Por</th><th></th></tr></thead>
      <tbody>${ls.map((l) => cru(html`<tr data-id="${l.id}">
        <td><a href="#/encartes/lista/${l.id}"><b>${l.nome}</b></a>
          <div class="nota enc-resumo" style="text-align:left">${l.itens.slice(0, 4).map((it) => `${it.l1} ${it.l2}`).join(" · ")}${l.itens.length > 4 ? " …" : ""}</div></td>
        <td>${l.itens.length}</td><td>${l.itens.reduce((s, it) => s + (it.copias || 1), 0)}</td>
        <td>${fmtQuando(l.atualizado_em)}</td><td>${l.atualizado_por}</td>
        <td class="enc-acoes"><a class="botao-pequeno" href="#/encartes/lista/${l.id}">Abrir</a>
          <button type="button" class="botao-pequeno" data-duplicar="${l.id}" title="Cria uma cópia para usar de novo">Usar de novo</button>
          ${admin ? cru(html`<button type="button" class="botao-pequeno enc-apagar" data-apagar="${l.id}" title="Apagar esta lista">🗑 Apagar</button>`) : ""}</td>
      </tr>`))}</tbody></table></div>`) : cru('<p class="faixa amarela">Nenhuma lista ainda. Clique em <b>Nova lista</b> para começar.</p>')}
    ${us.length ? cru(html`<h2>Encartes usados recentemente</h2>
      <p class="nota" style="text-align:left">Clique em <b>Usar de novo</b> para abrir uma lista nova já com esse encarte (dá para mudar o preço).</p>
      <div class="enc-usados" id="enc-usados">${us.map((u) => cru(html`<div class="enc-usado" data-uid="${u.id}">
        ${imgEnc({ l1: u.l1, l2: u.l2, d1: u.d1, d2: u.d2, preco: u.preco, unidade: u.unidade, validade: "" }, 200)}
        <span><b>${u.l1} ${u.l2}</b><br>R$ ${fmtPreco(u.preco)} · ${u.unidade}</span>
        <span class="enc-usado-botoes"><button class="botao-pequeno" type="button" data-usar="${u.id}">Usar de novo</button>
          ${admin ? cru(html`<button class="botao-pequeno enc-apagar" type="button" data-apagar-usado="${u.id}" title="Apagar do histórico">🗑 Apagar</button>`) : ""}</span>
      </div>`))}</div>`) : ""}`;
  desenharImgs(tela);
  const f = $("#f-nova", tela);
  f.onsubmit = (e) => { e.preventDefault(); acao(f.querySelector("button"), async () => {
    const nome = f.nome.value.trim().slice(0, 80) || `Ofertas ${hojeBr()}`;
    ir(`encartes/lista/${await d.criarLista(nome, [])}`);
  }); };
  $$("[data-duplicar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const o = ls.find((l) => String(l.id) === b.dataset.duplicar);
    const n = await d.criarLista(`${o.nome} (cópia)`.slice(0, 80), o.itens);
    avisarDepois("Lista copiada. Ajuste os preços e imprima de novo.");
    ir(`encartes/lista/${n}`);
  }); });
  $$("[data-apagar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const o = ls.find((l) => String(l.id) === b.dataset.apagar);
    if (!(await confirmar(`Apagar a lista “${o.nome}”? (fica registrada na auditoria)`, "Apagar"))) return;
    await d.excluirLista(o.id);
    avisarDepois(`Lista “${o.nome}” excluída.`);
    ir("encartes");
  }); });
  $$("[data-usar]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const u = us.find((x) => x.id === b.dataset.usar);
    ir(`encartes/lista/${await d.criarLista(`Ofertas ${hojeBr()}`, [normalizarItem(u)])}`);
  }); });
  $$("[data-apagar-usado]", tela).forEach((b) => { b.onclick = () => acao(b, async () => {
    const u = us.find((x) => x.id === b.dataset.apagarUsado);
    if (!(await confirmar(`Apagar “${`${u.l1} ${u.l2}`.trim()}” dos encartes usados?`, "Apagar"))) return;
    await d.excluirUsado(u.id);
    avisarDepois("Encarte apagado do histórico.");
    ir("encartes");
  }); });
});

// ------------------------------------------------------------- lista (editor)

rota("encartes/lista/:id", "Encartes", "encartes", async (tela, { id }) => {
  const l = await d.lista(id);
  if (!l) { tela.innerHTML = html`<h1>Lista não encontrada</h1><p><a class="botao-pequeno" href="#/encartes">← Listas</a></p>`; return; }
  const admin = sessao.eAdmin();
  let itens = l.itens || [], editando = null, salvo = l.nome;
  tela.innerHTML = html`
    <div class="enc-barra">
      <a href="#/encartes" class="botao-pequeno">← Listas</a>
      <label class="enc-nome">Lista <input type="text" id="enc-nome" maxlength="80" value="${l.nome}"></label>
      <span id="enc-status" class="nota" aria-live="polite">salvo ✓</span>
      <span class="enc-espaco"></span>
      <button type="button" class="botao-pequeno" id="duplicar-lista" title="Cria uma cópia da lista">Duplicar lista</button>
      ${admin ? cru('<button type="button" class="botao-pequeno" id="excluir-lista">Excluir lista</button>') : ""}
    </div>
    <div class="enc-editor">
      <form id="enc-form" class="enc-form" autocomplete="off">
        <h2 id="enc-form-titulo">Novo encarte</h2>
        <label>Linha 1 <input name="l1" maxlength="60" placeholder="PAPEL HIG"></label>
        <label>Linha 2 — destaque (a maior) <input name="l2" maxlength="60" placeholder="TERNURA"></label>
        <label>Descrição 1 <input name="d1" maxlength="60" placeholder="SUAVE"></label>
        <label>Descrição 2 <input name="d2" maxlength="60" placeholder="FD NEUT L12P11 20MT"></label>
        <div class="enc-linha2">
          <label>Preço (R$) <input name="preco" inputmode="decimal" placeholder="9,98" class="enc-preco"></label>
          <label>Cópias <input name="copias" type="number" min="1" max="200" value="1"></label>
        </div>
        <span id="enc-preco-aviso" class="enc-erro" hidden>Preço não entendido. Ex.: 9,98 · 9.98 · 998</span>
        <label>Unidade <select name="unidade_tipo">${UNIDADES.map((u) => cru(html`<option value="${u}">${u}</option>`))}
          <option value="LEVE">LEVE X PAGUE Y</option><option value="LIVRE">Texto livre…</option></select></label>
        <div class="enc-linha2" id="enc-leve" hidden>
          <label>Leve <input name="leve" type="number" min="1" max="99" value="3"></label>
          <label>Pague <input name="pague" type="number" min="1" max="99" value="2"></label>
        </div>
        <label id="enc-livre" hidden>Texto da unidade <input name="unidade_livre" maxlength="30" placeholder="BANDEJA"></label>
        <label>Validade (opcional) <input name="validade" type="date"></label>
        <div class="enc-botoes">
          <button type="submit" class="botao-pequeno destaque" id="enc-adicionar">➕ Adicionar à lista</button>
          <button type="button" class="botao-pequeno" id="enc-cancelar" hidden>Cancelar edição</button>
          <button type="button" class="botao-pequeno" id="enc-limpar">Limpar</button>
        </div>
      </form>
      <div class="enc-previa-caixa"><img id="enc-previa" alt="Prévia do encarte" width="340" height="510">
        <p class="nota">Prévia ao vivo (o texto diminui sozinho para caber)</p></div>
    </div>
    <details class="enc-painel" id="enc-wpp"><summary>📋 Colar lista do WhatsApp</summary>
      <p class="nota" style="text-align:left">Nome do produto numa linha e o preço na linha de baixo (pode ter “R$”, vírgula, ponto…).
        Cada produto vira um encarte: confira e ajuste antes de adicionar.</p>
      <textarea id="wpp-texto" rows="8" placeholder="creme de leite piracanjuba 200g&#10;R$ 1.98&#10;leite condensado piracanjuba 395gr&#10;R$ 4;98"></textarea>
      <div class="enc-botoes"><button type="button" class="botao-pequeno destaque" id="wpp-ler">Ler lista</button></div>
      <div id="wpp-avisos"></div><div id="wpp-resultado"></div>
    </details>
    <details class="enc-painel" id="enc-hist"><summary>🕘 Usar de novo (encartes já usados)</summary>
      <input type="search" id="hist-busca" placeholder="Procurar: leite, ternura…">
      <div id="hist-resultado" class="enc-usados"></div>
    </details>
    <h2>Lista de impressão <small id="enc-totais" class="nota"></small></h2>
    <div id="enc-itens" class="enc-itens"></div>
    <p id="enc-vazia" class="faixa amarela" hidden>A lista está vazia. Preencha o encarte acima e clique em <b>Adicionar à lista</b>.</p>
    <div class="enc-imprimir"><span>Imprimir:</span>
      <a class="botao-pequeno destaque" data-modo="por_folha=1" href="#">1 por folha</a>
      <a class="botao-pequeno destaque" data-modo="por_folha=2" href="#">2 por folha</a>
      <a class="botao-pequeno destaque" data-modo="por_folha=4" href="#">4 por folha</a>
      <a class="botao-pequeno destaque" data-modo="grande=2" href="#">1 encarte em 2 folhas (A3)</a>
      <a class="botao-pequeno destaque" data-modo="grande=4" href="#">1 encarte em 4 folhas (A2)</a>
    </div>`;
  const form = $("#enc-form", tela), previa = $("#enc-previa", tela), campoNome = $("#enc-nome", tela), status = $("#enc-status", tela);
  const el = (tag, attrs = {}, filhos = []) => {
    const e = document.createElement(tag);
    for (const [k, v] of Object.entries(attrs)) {
      if (k === "texto") e.textContent = v; else if (k.startsWith("on")) e.addEventListener(k.slice(2), v); else e.setAttribute(k, v);
    }
    filhos.forEach((f) => f && e.appendChild(f));
    return e;
  };
  const imgPrevia = (it, w) => { const im = el("img", { alt: `${it.l1 || ""} ${it.l2 || ""}`.trim() }); R.previa(it, w).then((u) => { im.src = u; }).catch(() => {}); return im; };

  // ---- formulário + prévia ao vivo
  const unidadeDoForm = () => {
    const t = form.unidade_tipo.value;
    if (t === "LEVE") return `LEVE ${form.leve.value || "?"} PAGUE ${form.pague.value || "?"}`;
    if (t === "LIVRE") return maiusc(form.unidade_livre.value);
    return t;
  };
  const itemDoForm = () => ({ l1: maiusc(form.l1.value), l2: maiusc(form.l2.value), d1: maiusc(form.d1.value), d2: maiusc(form.d2.value),
    preco: lerPreco(form.preco.value), unidade: unidadeDoForm(), validade: form.validade.value || "",
    copias: Math.min(200, Math.max(1, parseInt(form.copias.value, 10) || 1)) });
  const mostrarUnidade = () => { $("#enc-leve", tela).hidden = form.unidade_tipo.value !== "LEVE"; $("#enc-livre", tela).hidden = form.unidade_tipo.value !== "LIVRE"; };
  let geracao = 0;
  let vivo = true;
  const atualizarPreviaJa = async () => {
    if (!vivo) return;
    const it = itemDoForm(), invalido = form.preco.value.trim() !== "" && it.preco === null, minha = ++geracao;
    form.preco.classList.toggle("invalido", invalido);
    $("#enc-preco-aviso", tela).hidden = !invalido;
    const u = await R.previa(normalizarItem({ ...it, preco: it.preco ?? undefined }), 512);
    if (minha === geracao) { previa.src = u; previa.dataset.pronta = String(minha); }
  };
  const atualizarPrevia = adiar(atualizarPreviaJa, 180);
  const preencherForm = (it) => {
    for (const k of ["l1", "l2", "d1", "d2"]) form[k].value = it[k] || "";
    form.preco.value = fmtPreco(it.preco);
    form.copias.value = it.copias || 1;
    form.validade.value = it.validade || "";
    const u = it.unidade || "UNIDADE", m = /^LEVE (\d+) PAGUE (\d+)$/.exec(u);
    if (UNIDADES.includes(u)) form.unidade_tipo.value = u;
    else if (m) { form.unidade_tipo.value = "LEVE"; form.leve.value = m[1]; form.pague.value = m[2]; }
    else { form.unidade_tipo.value = "LIVRE"; form.unidade_livre.value = u; }
    mostrarUnidade(); atualizarPrevia();
  };
  const alertaCampo = (campo, msg) => {
    campo.setCustomValidity(msg); campo.reportValidity();
    campo.addEventListener("input", function f() { campo.setCustomValidity(""); campo.removeEventListener("input", f); });
  };
  const limparForm = () => { preencherForm({ unidade: "UNIDADE", copias: 1 }); form.l1.focus(); };
  const sairDaEdicao = () => {
    editando = null; form.classList.remove("editando");
    $("#enc-form-titulo", tela).textContent = "Novo encarte";
    $("#enc-adicionar", tela).textContent = "➕ Adicionar à lista";
    $("#enc-cancelar", tela).hidden = true;
  };
  const entrarNaEdicao = (i) => {
    editando = i; preencherForm(itens[i]); form.classList.add("editando");
    $("#enc-form-titulo", tela).textContent = `Editando o encarte nº ${i + 1}`;
    $("#enc-adicionar", tela).textContent = "💾 Salvar alterações";
    $("#enc-cancelar", tela).hidden = false;
    desenharLista(); form.scrollIntoView({ behavior: "smooth", block: "start" });
  };
  form.addEventListener("input", () => atualizarPrevia());
  form.unidade_tipo.addEventListener("change", () => { mostrarUnidade(); if (form.unidade_tipo.value === "LIVRE") form.unidade_livre.focus(); atualizarPrevia(); });
  form.addEventListener("submit", (ev) => {
    ev.preventDefault();
    const it = itemDoForm();
    if (!it.l1 && !it.l2) return alertaCampo(form.l2, "Preencha pelo menos a Linha 1 ou a Linha 2.");
    if (it.preco === null) return alertaCampo(form.preco, "Preço não entendido. Ex.: 9,98 · 9.98 · 998");
    if (editando !== null) itens[editando] = it; else itens.push(it);
    sairDaEdicao(); limparForm(); desenharLista(); salvar();
  });
  $("#enc-limpar", tela).onclick = limparForm;
  $("#enc-cancelar", tela).onclick = () => { sairDaEdicao(); limparForm(); desenharLista(); };

  // ---- lista de impressão
  const totais = () => {
    const n = itens.reduce((s, it) => s + (parseInt(it.copias, 10) || 1), 0), pg = (k) => Math.ceil(n / k);
    $("#enc-totais", tela).textContent = n ? `— ${itens.length} encarte(s), ${n} com as cópias · folhas A4: ${pg(1)} (1 por folha), ${pg(2)} (2 por folha), ${pg(4)} (4 por folha)` : "";
  };
  const mover = (i, dd) => {
    const j = i + dd;
    if (j < 0 || j >= itens.length) return;
    [itens[i], itens[j]] = [itens[j], itens[i]];
    if (editando === i) editando = j; else if (editando === j) editando = i;
    desenharLista(); salvar();
  };
  function desenharLista() {
    const caixa = $("#enc-itens", tela);
    caixa.innerHTML = "";
    itens.forEach((it, i) => {
      const copias = el("input", { type: "number", min: "1", max: "200", value: String(it.copias || 1), "aria-label": `Cópias do encarte ${i + 1}` });
      copias.addEventListener("change", () => { it.copias = Math.min(200, Math.max(1, parseInt(copias.value, 10) || 1)); copias.value = it.copias; totais(); salvar(); });
      const botao = (txt, titulo, fn, desligado) => { const b = el("button", { type: "button", class: "botao-pequeno", title: titulo, texto: txt, onclick: fn }); if (desligado) b.disabled = true; return b; };
      caixa.appendChild(el("div", { class: "enc-item" + (editando === i ? " editando" : "") }, [
        imgPrevia(it, 300),
        el("div", { class: "enc-item-txt" }, [el("b", { texto: `${i + 1}. ${[it.l1, it.l2].filter(Boolean).join(" ")}` }), el("br"),
          el("span", { texto: `R$ ${fmtPreco(it.preco)} · ${it.unidade || ""}` })]),
        el("label", {}, [document.createTextNode("Cópias "), copias]),
        el("div", { class: "enc-item-botoes" }, [
          botao("↑", "Subir", () => mover(i, -1), i === 0),
          botao("↓", "Descer", () => mover(i, 1), i === itens.length - 1),
          botao("Editar", "Editar este encarte", () => entrarNaEdicao(i)),
          botao("Duplicar", "Duplicar este encarte", () => {
            itens.splice(i + 1, 0, JSON.parse(JSON.stringify(it)));
            if (editando !== null && editando > i) editando++;
            desenharLista(); salvar();
          }),
          botao("Excluir", "Tirar da lista", () => {
            itens.splice(i, 1);
            if (editando === i) { sairDaEdicao(); limparForm(); } else if (editando !== null && editando > i) editando--;
            desenharLista(); salvar();
          })]),
      ]));
    });
    $("#enc-vazia", tela).hidden = itens.length > 0;
    totais();
  }

  // ---- autossalvamento
  let versao = 0, emVoo = Promise.resolve();
  const gravar = async () => {
    if (itens.length > MAX_ITENS) throw new Error(`A lista pode ter no máximo ${MAX_ITENS} encartes.`);
    itens = itens.map((it) => normalizarItem(it));
    const nome = campoNome.value.trim().slice(0, 80) || "Sem nome";
    await d.salvarLista(l.id, nome, itens);
    salvo = nome;
  };
  const salvarJa = () => {
    const minha = ++versao;
    status.textContent = "salvando…";
    emVoo = emVoo.then(gravar).then(() => { if (minha === versao) status.textContent = "salvo ✓"; })
      .catch((e) => { console.error(e); status.textContent = "⚠ não foi possível salvar — " + (e.message || "confira a conexão e recarregue"); });
    return emVoo;
  };
  const salvarAdiado = adiar(salvarJa, 400);
  const salvar = () => { status.textContent = "salvando…"; salvarAdiado(); };
  salvar.cancelar = salvarAdiado.cancelar;
  campoNome.addEventListener("input", salvar);
  const salvarAgora = async () => { salvar.cancelar(); await salvarJa(); if (status.textContent !== "salvo ✓") throw new Error("Não foi possível salvar a lista."); };

  $$("[data-modo]", tela).forEach((a) => {
    a.href = `#/encartes/lista/${l.id}/imprimir?${a.dataset.modo}`;
    a.onclick = (ev) => { ev.preventDefault(); acao(null, async () => {
      if (!itens.length) { $("#enc-vazia", tela).hidden = false; return; }
      await salvarAgora();
      ir(`encartes/lista/${l.id}/imprimir?${a.dataset.modo}`);
    }); };
  });
  $("#duplicar-lista", tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    await salvarAgora();
    const n = await d.criarLista(`${salvo} (cópia)`.slice(0, 80), itens);
    avisarDepois("Lista copiada. Ajuste os preços e imprima de novo.");
    ir(`encartes/lista/${n}`);
  });
  const bx = $("#excluir-lista", tela);
  if (bx) bx.onclick = () => acao(bx, async () => {
    if (!(await confirmar(`Excluir a lista “${campoNome.value}”?`, "Excluir"))) return;
    salvar.cancelar(); await emVoo;
    await d.excluirLista(l.id);
    avisarDepois(`Lista “${campoNome.value}” excluída.`);
    ir("encartes");
  });

  // ---- lista do WhatsApp
  let wppItens = [];
  $("#wpp-ler", tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    const texto = $("#wpp-texto", tela).value.slice(0, 20000);
    if (!texto.trim()) return;
    const [its, avisos] = interpretarLista(texto, await d.marcas());
    wppItens = its.map((i) => ({ ...normalizarItem(i), origem: i.origem }));
    const av = $("#wpp-avisos", tela);
    av.innerHTML = "";
    if (avisos.length) av.appendChild(el("div", { class: "faixa amarela wpp-avisos" }, [el("b", { texto: "Confira:" }), el("ul", {}, avisos.map((a) => el("li", { texto: a })))]));
    desenharWpp();
  });
  function desenharWpp() {
    const caixa = $("#wpp-resultado", tela);
    caixa.innerHTML = "";
    if (!wppItens.length) { caixa.appendChild(el("p", { class: "nota", texto: "Nenhum produto encontrado." })); return; }
    const corpo = el("tbody");
    wppItens.forEach((it, i) => {
      const img = imgPrevia(it, 120);
      const redesenhar = adiar(() => R.previa(it, 120).then((u) => { img.src = u; }), 250);
      const campo = (k, larg) => {
        const inp = el("input", { value: k === "preco" ? fmtPreco(it.preco) : it[k] || "", "aria-label": k, style: larg ? `width:${larg}` : "" });
        inp.addEventListener("input", () => {
          if (k === "preco") { it.preco = lerPreco(inp.value); inp.classList.toggle("invalido", it.preco === null); } else it[k] = maiusc(inp.value);
          redesenhar();
        });
        return el("td", {}, [inp]);
      };
      corpo.appendChild(el("tr", {}, [el("td", {}, [img]), el("td", {}, [el("div", { class: "wpp-origem", texto: it.origem })]),
        campo("l1"), campo("l2"), campo("d1"), campo("d2"), campo("preco", "80px"), campo("unidade", "110px"),
        el("td", {}, [el("button", { type: "button", class: "botao-pequeno", texto: "✖", title: "Não usar este", onclick: () => { wppItens.splice(i, 1); desenharWpp(); } })])]));
    });
    caixa.appendChild(el("div", { class: "rolagem" }, [el("table", { class: "tabela wpp-tabela" }, [
      el("thead", {}, [el("tr", {}, ["Prévia", "Linha original", "Linha 1", "Linha 2 (destaque)", "Descrição 1", "Descrição 2", "Preço", "Unidade", ""].map((t) => el("th", { texto: t })))]), corpo])]));
    caixa.appendChild(el("div", { class: "enc-botoes" }, [el("button", { type: "button", class: "botao-pequeno destaque", id: "wpp-adicionar",
      texto: `➕ Adicionar ${wppItens.length} encarte(s) à lista`, onclick: () => {
        const semPreco = wppItens.filter((it) => it.preco === null).length;
        if (semPreco) { avisar(`Há ${semPreco} preço(s) não entendido(s): corrija antes.`, "erro"); return; }
        for (const it of wppItens) itens.push({ l1: it.l1, l2: it.l2, d1: it.d1, d2: it.d2, preco: it.preco, unidade: it.unidade || "UNIDADE", validade: it.validade || "", copias: it.copias || 1 });
        wppItens = [];
        $("#wpp-resultado", tela).innerHTML = ""; $("#wpp-avisos", tela).innerHTML = ""; $("#wpp-texto", tela).value = "";
        $("#enc-wpp", tela).open = false;
        desenharLista(); salvar();
        $("#enc-itens", tela).scrollIntoView({ behavior: "smooth" });
      } })]));
  }

  // ---- usar de novo (histórico)
  const hist = $("#hist-resultado", tela);
  const buscar = adiar(async () => {
    const r = await d.usados($("#hist-busca", tela).value.slice(0, 60));
    hist.innerHTML = "";
    if (!r.length) { hist.appendChild(el("p", { class: "nota", texto: "Nada encontrado." })); return; }
    for (const u of r) {
      hist.appendChild(el("div", { class: "enc-usado" }, [imgPrevia({ ...u, validade: "" }, 120),
        el("span", {}, [el("b", { texto: [u.l1, u.l2].filter(Boolean).join(" ") }), el("br"), document.createTextNode(`R$ ${fmtPreco(u.preco)} · ${u.unidade || ""}`)]),
        el("span", {}, [
          el("button", { type: "button", class: "botao-pequeno", texto: "Adicionar", onclick: () => {
            itens.push({ l1: u.l1, l2: u.l2, d1: u.d1, d2: u.d2, preco: u.preco, unidade: u.unidade, validade: "", copias: 1 }); desenharLista(); salvar();
          } }),
          el("button", { type: "button", class: "botao-pequeno", texto: "Editar", title: "Abrir no formulário (ex.: mudar o preço)",
            onclick: () => { sairDaEdicao(); preencherForm(u); form.scrollIntoView({ behavior: "smooth" }); } })])]));
    }
  }, 250);
  $("#hist-busca", tela).addEventListener("input", buscar);
  $("#enc-hist", tela).addEventListener("toggle", (e) => { if (e.currentTarget.open) buscar(); });

  await R.preparar();
  limparForm(); desenharLista();
  // ao sair da tela: grava o que ficou pendente
  return () => { vivo = false; atualizarPrevia.cancelar(); salvar.cancelar(); if (status.textContent !== "salvo ✓") salvarJa(); };
});

// ------------------------------------------------------------- impressão

rota("encartes/lista/:id/imprimir", "Imprimir encartes", "encartes", async (tela, { id }, q) => {
  const l = await d.lista(id);
  if (!l) { tela.innerHTML = html`<h1>Lista não encontrada</h1><p><a class="botao-pequeno" href="#/encartes">← Listas</a></p>`; return; }
  const int = (v, padrao, validos) => { const n = parseInt(v, 10); return validos.includes(n) ? n : padrao; };
  const grande = int(q.grande, 0, [2, 4]), n = int(q.por_folha, 4, [1, 2, 4]), m = int(q.margem, 0, R.MARGENS_MM);
  const modo = grande ? `grande=${grande}` : `por_folha=${n}`;
  const encs = l.itens.flatMap((it) => Array(Number(it.copias) || 1).fill(it));
  d.contarImpressao(l.itens).catch((e) => console.error(e));
  const geo = grande ? R.geometriaGrande(grande, m) : R.geometria(n, m);
  const [wmm, hmm] = geo.mm, s = R.SANGRIA_MM, orient = geo.orientacao;
  const paginas = grande ? encs.length * grande : R.nPaginas(encs.length, n);
  const link = (extra) => `#/encartes/lista/${l.id}/imprimir?${extra}`;
  const cm = (v) => (v / 10).toFixed(1).replace(".", ",");
  const estilo = document.createElement("style");
  estilo.textContent = `@page { size: A4 ${orient === "paisagem" ? "landscape" : "portrait"}; margin: 0; }
    .enc-folha img { position: absolute; left: ${(-s / wmm * 100).toFixed(4)}%; top: ${(-s / hmm * 100).toFixed(4)}%;
      width: ${((wmm + 2 * s) / wmm * 100).toFixed(4)}%; height: ${((hmm + 2 * s) / hmm * 100).toFixed(4)}%; max-width: none; }
    @media print { .enc-folha, .enc-folha.retrato, .enc-folha.paisagem { width: ${wmm}mm !important; height: ${hmm}mm !important; } }`;
  document.head.appendChild(estilo);
  document.body.classList.add("enc-modo-impressao");
  tela.innerHTML = html`
    <div class="nao-imprimir">
      <div class="enc-barra"><a href="#/encartes/lista/${l.id}" class="botao-pequeno">← Voltar para a lista</a><h1 style="margin:0">Imprimir — ${l.nome}</h1></div>
      <div class="enc-imprimir"><span>Encartes por folha:</span>
        ${Object.entries(R.MODOS).map(([k, md]) => cru(html`<a class="botao-pequeno ${!grande && Number(k) === n ? "destaque" : ""}" href="${link(`por_folha=${k}&margem=${m}`)}">${k} por folha (A4 ${md[0]})</a>`))}</div>
      <div class="enc-imprimir"><span>Encarte grande (quebra-cabeça):</span>
        ${Object.keys(R.GRANDES).map((k) => cru(html`<a class="botao-pequeno ${Number(k) === grande ? "destaque" : ""}" href="${link(`grande=${k}&margem=${m}`)}">1 encarte em ${k} folhas (${k === "2" ? "A3 ≈ 30 × 42 cm" : "A2 ≈ 42 × 59 cm"})</a>`))}</div>
      <div class="enc-imprimir"><span>Margem de segurança:</span>
        ${R.MARGENS_MM.map((mm) => cru(html`<a class="botao-pequeno ${mm === m ? "destaque" : ""}" href="${link(`${modo}&margem=${mm}`)}">${mm} mm ${mm === 0 ? "(impressora sem bordas — padrão)" : "(impressora comum)"}</a>`))}</div>
      ${encs.length ? cru(html`
        <p id="enc-resumo-imp">${grande ? cru(html`<b>${encs.length}</b> encarte(s) grande(s) (com as cópias) de <b>${cm(geo.encarte_mm[0])} × ${cm(geo.encarte_mm[1])} cm</b>, cada um em ${grande} folhas → <b>${paginas}</b> folha(s) A4 ${orient}.`)
          : cru(html`<b>${encs.length}</b> encarte(s) (com as cópias) → <b>${paginas}</b> folha(s) A4 ${orient}.`)}</p>
        <div class="enc-botoes"><button type="button" class="botao-grande baixar" id="enc-imprimir-agora" disabled>🖨 Imprimir</button>
          <button type="button" class="botao-grande baixar" id="enc-pdf" disabled>📄 Salvar PDF</button>
          <span class="nota" id="enc-progresso">preparando as folhas…</span></div>
        <p class="faixa amarela">Para imprimir sem bordas, ative <b>'Sem bordas/Borderless'</b> nas propriedades da impressora (<b>Ctrl+Shift+P</b>).
          Marque <b>'Gráficos de segundo plano'</b> (no Chrome: <b>Gráficos de plano de fundo</b>). Na janela de impressão: <b>Margens: Nenhuma</b>,
          <b>Escala: 100% (Padrão)</b>, papel <b>A4 ${orient}</b>.
          <br>${m ? `Com margem de ${m} mm: depois de imprimir, refile pelas marcas de corte cinza dos cantos.` : "Se a sua impressora não imprime sem bordas, escolha a margem de 3 ou 5 mm acima."}</p>
        ${grande ? cru(html`<p class="faixa amarela"><b>Como montar:</b> junte as folhas na ordem dos números, como na tela abaixo
          (${R.POSICOES[grande].join(" · ").toLowerCase()}), encostadas sem sobrepor, e cole com fita adesiva por trás.
          ${m ? "Antes, refile cada folha pelas marcas de corte (o nº da parte vem na margem de cima)." : "Dica: para a emenda ficar perfeita, prefira a margem de 3 ou 5 mm e refile — na impressão sem bordas algumas impressoras aumentam um pouco a imagem e a emenda pode desencontrar."}</p>`) : ""}`)
        : cru('<p class="faixa amarela">A lista está vazia. Volte e adicione encartes.</p>')}
    </div>
    <div class="enc-folhas" id="enc-folhas"></div>`;
  const urls = [];
  let vivo = true;
  const limpar = () => { vivo = false; estilo.remove(); document.body.classList.remove("enc-modo-impressao"); urls.forEach((u) => URL.revokeObjectURL(u)); };
  if (!encs.length) return limpar;
  const caixa = $("#enc-folhas", tela), prog = $("#enc-progresso", tela);
  const paraUrl = async (c) => { const b = await new Promise((ok) => c.toBlob(ok, "image/png")); const u = URL.createObjectURL(b); urls.push(u); return u; };
  const folhaDiv = (u, p, parte) => {
    const dv = document.createElement("div");
    dv.className = `enc-folha ${orient}`;
    dv.innerHTML = html`<img alt="Folha ${p}" src="${u}">${parte ? cru(html`<span class="enc-parte nao-imprimir">${parte}</span>`) : ""}`;
    return dv;
  };
  (async () => {
    try {
      if (grande) {
        const unicos = new Map();
        for (const [i, e] of encs.entries()) {
          const enc = normalizarItem(e), k = JSON.stringify(enc);
          if (!unicos.has(k)) unicos.set(k, await R.folhasGrandes([enc], grande, m, true));
          if (!vivo) return;
          const fs = unicos.get(k);
          const t = document.createElement("h3"); t.className = "nao-imprimir enc-montagem-titulo";
          t.textContent = `Encarte ${i + 1} de ${encs.length}: ${enc.l2 || enc.l1 || "ENCARTE"} — ${grande} folhas`;
          const mont = document.createElement("div"); mont.className = "enc-montagem"; mont.style.gridTemplateColumns = `repeat(${geo.colunas}, auto)`;
          for (const [p, c] of fs.entries()) mont.appendChild(folhaDiv(await paraUrl(c), i * grande + p + 1, p + 1));
          caixa.append(t, mont);
          prog.textContent = `preparando… ${Math.min(paginas, (i + 1) * grande)} de ${paginas} folha(s)`;
        }
      } else {
        for (let p = 0; p < paginas; p++) {
          const [c] = await R.folhas(encs.slice(p * n, (p + 1) * n).map(normalizarItem), n, m, true);
          if (!vivo) return;
          caixa.appendChild(folhaDiv(await paraUrl(c), p + 1));
          prog.textContent = `preparando… ${p + 1} de ${paginas} folha(s)`;
        }
      }
      prog.textContent = `${paginas} folha(s) pronta(s)`;
      $("#enc-imprimir-agora", tela).disabled = false;
      $("#enc-pdf", tela).disabled = false;
    } catch (e) { console.error(e); prog.textContent = "⚠ não foi possível preparar as folhas: " + (e.message || e); }
  })();
  $("#enc-imprimir-agora", tela).onclick = () => window.print();
  $("#enc-pdf", tela).onclick = (ev) => acao(ev.currentTarget, async () => {
    prog.textContent = "gerando o PDF…";
    const lista = encs.map(normalizarItem);
    const folhas = grande ? await R.folhasGrandes(lista, grande, m) : await R.folhas(lista, n, m);
    const blob = await R.pdf(folhas, geo.mm);
    d.contarImpressao(l.itens).catch(() => {});
    let nome = l.nome.normalize("NFKD").replace(/[^\x00-\x7f]/g, "");
    nome = nome.replace(/[^A-Za-z0-9\- ]+/g, "").trim().replaceAll(" ", "_") || "lista";
    const a = document.createElement("a");
    a.href = URL.createObjectURL(blob);
    a.download = `encartes_${nome}_${grande ? `grande_${grande}folhas` : `${n}por_folha`}.pdf`;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 60000);
    prog.textContent = `PDF salvo (${paginas} folha(s))`;
  });
  return limpar;
});

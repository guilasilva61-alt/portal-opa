// Casca do portal: tela de entrar, menu lateral, barra de cima, rotas (#/caixa, #/admin/usuarios …) e atalhos.
import { iniciarBanco } from "./banco.js";
import { modoLocal } from "./nuvem.js";
import * as sessao from "./sessao.js";
import { html, cru, icone, avisar, limparAvisos, $, $$, acao } from "./ui.js";
import { CONFIG_PADRAO } from "./config.js";

// ------------------------------------------------------------- rotas

const rotas = [];
/** padrao: "caixa/f/:id/digitar"; modulo: permissão exigida (null = qualquer usuário logado). */
export function rota(padrao, titulo, modulo, abrir) {
  const partes = padrao.split("/").filter(Boolean);
  rotas.push({ partes, titulo, modulo, abrir });
}
/** Vai para a tela (se já estiver nela, desenha de novo). */
export function ir(caminho) {
  const h = "#/" + caminho.replace(/^#?\/?/, "");
  if (decodeURIComponent(location.hash) === decodeURIComponent(h)) navegar(); else location.hash = h;
}

function achar(caminho) {
  const [cam, qs] = caminho.split("?");
  const partes = cam.split("/").filter(Boolean);
  for (const r of rotas) {
    if (r.partes.length !== partes.length) continue;
    const p = {};
    if (r.partes.every((x, i) => (x.startsWith(":") ? ((p[x.slice(1)] = decodeURIComponent(partes[i])), true) : x === partes[i]))) {
      return { r, params: p, query: Object.fromEntries(new URLSearchParams(qs || "")) };
    }
  }
  return null;
}

// ------------------------------------------------------------- menu

const MENU = [
  ["", "Início", "inicio", null],
  ["conciliacao", "Conciliação Bancária", "conciliacao", "conciliacao"],
  ["caixa", "Fechamento de Caixa", "caixa", "caixa"],
  ["funcionarios", "Funcionários", "funcionarios", "funcionarios"],
  ["escala", "Escala", "escala", "escala"],
  ["socios", "Sócios", "socios", "socios"],
  ["folha", "Folha", "folha", "folha"],
  ["encartes", "Encartes", "encartes", "encartes"],
  ["fechamento", "Fechamento do mês", "fechamento", "fechamento"],
  ["gerencial", "Painel gerencial", "fechamento", "gerencial"],
  ["admin/usuarios", "Administração", "admin", "admin"],
];

function montarLayout() {
  const u = sessao.usuario;
  const partes = (u.nome || "").split(/\s+/).filter(Boolean);
  const iniciais = ((partes[0] || "")[0] || "") + (partes.length > 1 ? partes[partes.length - 1][0] : "");
  document.body.className = "com-lateral";
  $("#raiz").innerHTML = html`
    ${modoLocal() ? cru('<div class="faixa-modo-local">MODO DE TESTE LOCAL — os dados ficam só neste navegador (a nuvem ainda não foi configurada)</div>') : ""}
    <aside class="lateral" id="lateral">
      <a href="#/" class="lat-marca" title="Início"><img src="img/logo-opa.png" alt="OPA Frigorífico & Hortifruti"></a>
      <nav class="menu">${MENU.filter(([, , , m]) => !m || sessao.temModulo(m)).map(([cam, rot, ic]) =>
        cru(html`<a href="#/${cam}" data-cam="${cam}" title="${rot}">${icone(ic)}<span>${rot}</span></a>`))}</nav>
      <button type="button" class="lat-recolher" id="lat-recolher" title="Recolher / abrir o menu">${icone("recolher")}<span>Recolher menu</span></button>
    </aside>
    <div class="lat-sombra" id="lat-sombra" hidden></div>
    <div class="area">
      <header class="topo">
        <button type="button" class="lat-abrir" id="lat-abrir" title="Menu" aria-label="Abrir o menu">${icone("menu")}</button>
        <div class="topo-titulo" id="topo-titulo">Início</div>
        <div class="usuario-logado">
          <span class="avatar" aria-hidden="true">${iniciais.toUpperCase()}</span>
          <span class="quem">${u.nome} <small>${sessao.ROTULO_PERFIL[u.perfil] || ""}</small></span>
          <a href="#/minha-senha" title="Trocar a minha senha">${icone("senha")}<span>Senha</span></a>
          <button type="button" id="sair" title="Sair do portal">${icone("sair")}<span>Sair</span></button>
        </div>
      </header>
      <div id="offline" class="offline" hidden>Sem internet — o que você fizer será enviado quando a conexão voltar.</div>
      <main id="conteudo"><div id="avisos"></div><div id="tela"></div></main>
      <footer class="assinatura">Desenvolvido por Guilherme Silva</footer>
    </div>`;
  const raiz = document.documentElement;
  $("#lat-recolher").onclick = () => {
    const r = raiz.classList.toggle("lateral-recolhida");
    try { localStorage.setItem("opa_lateral", r ? "recolhida" : "aberta"); } catch {}
  };
  const fecha = () => { raiz.classList.remove("lateral-aberta"); $("#lat-sombra").hidden = true; };
  $("#lat-abrir").onclick = () => {
    if (matchMedia("(max-width: 900px)").matches) { raiz.classList.add("lateral-aberta"); $("#lat-sombra").hidden = false; }
    else $("#lat-recolher").click();
  };
  $("#lat-sombra").onclick = fecha;
  $$(".menu a").forEach((a) => a.addEventListener("click", fecha));
  $("#sair").onclick = () => acao(null, async () => { history.replaceState(null, "", "#/"); await sairCom("", "ok"); });
  const off = () => { $("#offline").hidden = navigator.onLine; };
  addEventListener("online", off); addEventListener("offline", off); off();
}

let limpezaAtual = null;
async function navegar() {
  if (!sessao.usuario || sessao.usuario.semCadastro || !sessao.usuario.ativo) return;
  if (!$("#tela")) montarLayout();
  // sem decodificar antes: cada pedaço do caminho e o ?… são decodificados em achar() (um “voltar=” com ? dentro não quebra)
  const caminho = location.hash.replace(/^#\/?/, "");
  const achado = achar(caminho) || achar("nao-encontrado");
  const { r, params, query } = achado;
  if (typeof limpezaAtual === "function") { try { limpezaAtual(); } catch {} }
  limpezaAtual = null;
  limparAvisos();
  $("#topo-titulo").textContent = r.titulo;
  document.title = r.titulo + " — Portal OPA";
  const cam0 = caminho.split(/[/?]/)[0];
  $$(".menu a").forEach((a) => a.classList.toggle("ativo", (a.dataset.cam.split("/")[0] || "") === cam0));
  const tela = $("#tela");
  if (r.modulo && !sessao.temModulo(r.modulo)) {
    tela.innerHTML = html`<h1>Sem acesso</h1><p>Você não tem permissão para o módulo <b>${sessao.ROTULO_MODULO[r.modulo] || r.modulo}</b>. Peça ao ADMIN.</p>`;
    return;
  }
  tela.innerHTML = '<p class="nota">Carregando…</p>';
  try {
    limpezaAtual = await r.abrir(tela, params, query);
  } catch (e) {
    console.error(e);
    tela.innerHTML = html`<h1>Algo deu errado</h1><p class="flash flash-erro">${e.message || e}</p>
      <p><a class="botao-pequeno" href="#/">Voltar ao início</a></p>`;
  }
  window.scrollTo(0, 0);
}

// ------------------------------------------------------------- tela de entrar

async function mostrarEntrar(msg = "", tipo = "erro") {
  document.body.className = "sem-lateral";
  const semDono = !(await sessao.temDono());
  const lembrado = localStorage.getItem("portal_opa_email") || "";
  $("#raiz").innerHTML = html`
    <div class="tela-entrar">
      <div class="lado"><img src="img/logo-opa.png" alt="OPA Frigorífico & Hortifruti"><p>PORTAL DE GESTÃO</p></div>
      <div class="painel"><div class="cena">
        ${semDono ? cru(html`
        <form class="form" id="f-dono">
          <div><h1>Primeiro <span>acesso</span></h1>
            <p class="sub">Ainda não há nenhum usuário. Crie o acesso do administrador (o dono). Depois, em Administração › Usuários, você cria o acesso de cada pessoa.</p></div>
          ${msg ? cru(html`<div class="msg ${tipo}" role="alert">${msg}</div>`) : ""}
          <label class="campo">Seu nome<span class="entrada"><input name="nome" required maxlength="60" autocomplete="name"></span></label>
          <label class="campo">E-mail<span class="entrada"><input name="email" type="email" required autocomplete="username"></span></label>
          <label class="campo">Senha (mínimo ${sessao.SENHA_MINIMA})<span class="entrada"><input name="senha" type="password" required autocomplete="new-password"></span></label>
          <button class="entrar" type="submit">Criar o administrador</button>
        </form>`) : cru(html`
        <form class="form" id="f-entrar">
          <div><h1>Bem-vindo <span>de volta</span></h1><p class="sub">Entre com o seu e-mail (ou usuário) e senha do Portal OPA.</p></div>
          ${msg ? cru(html`<div class="msg ${tipo}" role="alert">${msg}</div>`) : ""}
          <label class="campo">E-mail ou usuário<span class="entrada"><input name="email" type="text" autocapitalize="none" value="${lembrado}" required autocomplete="username" spellcheck="false"></span></label>
          <label class="campo">Senha<span class="entrada"><input name="senha" type="password" required autocomplete="current-password"></span></label>
          <button class="entrar" type="submit">Entrar</button>
          <p class="rodape">Esqueceu a senha? <a href="#" id="esqueci">Receber link por e-mail</a> ou peça ao administrador.</p>
        </form>`)}
      </div><footer class="assinatura">Desenvolvido por Guilherme Silva</footer></div>
    </div>`;
  const f = $("#f-entrar") || $("#f-dono");
  const primeiro = f.querySelector(lembrado && !semDono ? "[name=senha]" : "input");
  primeiro.focus();
  if (msg && tipo === "erro") f.classList.add("treme");
  f.onsubmit = async (e) => {
    e.preventDefault();
    const b = f.querySelector("button"); b.disabled = true; b.textContent = "Aguarde…";
    const d = Object.fromEntries(new FormData(f));
    try {
      if (semDono) await sessao.criarPrimeiroAdmin(d.nome, d.email, d.senha);
      else { await sessao.entrar(d.email, d.senha); localStorage.setItem("portal_opa_email", d.email.trim()); }
      if (modoLocal()) aoMudarSessao(sessao.usuario);
    } catch (er) { mostrarEntrar(er.message); }
  };
  const esq = $("#esqueci");
  if (esq) esq.onclick = async (e) => {
    e.preventDefault();
    const email = f.querySelector("[name=email]").value;
    try { await sessao.enviarRedefinicao(email); mostrarEntrar(`Enviamos um link para ${email}. Confira também o spam.`, "ok"); }
    catch (er) { mostrarEntrar(er.message); }
  };
}

let tempoSessao;
function vigiarInatividade() {
  const minutos = CONFIG_PADRAO.sessao_minutos;
  const zerar = () => {
    clearTimeout(tempoSessao);
    tempoSessao = setTimeout(() => { if (sessao.usuario) sairCom("Sessão encerrada por inatividade. Entre de novo.", "aviso"); }, minutos * 60000);
  };
  ["click", "keydown", "touchstart"].forEach((ev) => addEventListener(ev, zerar, { passive: true }));
  zerar();
}

function mostrarConfirmarEmail(u, msg = "", tipo = "ok") {
  document.body.className = "sem-lateral";
  $("#raiz").innerHTML = html`
    <div class="tela-entrar">
      <div class="lado"><img src="img/logo-opa.png" alt="OPA Frigorífico & Hortifruti"><p>PORTAL DE GESTÃO</p></div>
      <div class="painel"><div class="cena"><div class="form">
        <div><h1>Confirme o seu <span>e-mail</span></h1>
          <p class="sub">Por segurança, o portal só abre para e-mail confirmado. Abra o link que enviamos para <b>${u.email}</b>
            (confira também o spam) e depois clique em “Já confirmei”.</p></div>
        ${msg ? cru(html`<div class="msg ${tipo}" role="alert">${msg}</div>`) : ""}
        <button class="entrar" type="button" id="ja">Já confirmei</button>
        <p class="rodape"><a href="#" id="reenviar">Enviar o link de novo</a> · <a href="#" id="trocar">Entrar com outro e-mail</a></p>
      </div></div><footer class="assinatura">Desenvolvido por Guilherme Silva</footer></div>
    </div>`;
  $("#ja").onclick = async () => {
    try { await sessao.jaConfirmei(aoMudarSessao); } catch (e) { mostrarConfirmarEmail(u, e.message, "erro"); }
  };
  $("#reenviar").onclick = async (e) => {
    e.preventDefault();
    try { await sessao.enviarConfirmacao(); mostrarConfirmarEmail(u, `Link enviado para ${u.email}.`); } catch (er) { mostrarConfirmarEmail(u, er.message, "erro"); }
  };
  $("#trocar").onclick = async (e) => { e.preventDefault(); await sessao.sair(); };
}

let msgSaida = null;          // mensagem para a tela de entrar depois de sair (a nuvem avisa a saída depois)
async function sairCom(msg, tipo = "erro") {
  msgSaida = [msg, tipo];
  await sessao.sair();
  if (modoLocal()) aoMudarSessao(null);
}

function aoMudarSessao(u) {
  if (!u) { const m = msgSaida || []; msgSaida = null; $("#tela") && ($("#raiz").innerHTML = ""); return mostrarEntrar(...m); }
  if (u.naoVerificado) return mostrarConfirmarEmail(u);
  if (u.erro) return sairCom(`Não foi possível carregar o seu acesso: ${u.erro}`);
  if (u.semCadastro) return sairCom("Este e-mail ainda não tem acesso ao portal. Peça ao administrador para liberar.");
  if (!u.ativo) return sairCom("Seu acesso está desativado. Fale com o administrador.");
  montarLayout();
  navegar();
}

// ------------------------------------------------------------- atalhos: Alt+1…9 abre os itens do menu

addEventListener("keydown", (e) => {
  if (e.altKey && !e.ctrlKey && !e.metaKey && /^[1-9]$/.test(e.key)) {
    const a = $$(".lateral .menu a")[+e.key - 1];
    if (a) { e.preventDefault(); a.click(); }
  }
});

// ------------------------------------------------------------- partida

async function iniciar() {
  try {
    await iniciarBanco();
    await import("./modulos/inicio.js");
    await import("./modulos/caixa/telas.js");
    await import("./modulos/caixa/mover.js");
    await import("./modulos/conciliacao.js");
    await import("./modulos/funcionarios/telas.js");
    await import("./modulos/funcionarios/importar.js");
    await import("./modulos/escala.js");
    await import("./modulos/folha/telas.js");
    await import("./modulos/socios/telas.js");
    await import("./modulos/encartes/telas.js");
  await import("./modulos/fechamento/telas.js");
  await import("./modulos/gerencial/telas.js");
    await import("./modulos/admin.js");
    await import("./modulos/admin_extras.js");
    await import("./modulos/admin_migracao.js");
    addEventListener("hashchange", navegar);
    await sessao.iniciarSessao(aoMudarSessao);
    vigiarInatividade();
  } catch (e) {
    console.error(e);
    $("#raiz").innerHTML = html`<div class="carregando-tela"><h1>Não foi possível abrir o Portal OPA</h1><p>${e.message || e}</p><p>Confira a internet e recarregue a página.</p></div>`;
  }
  if ("serviceWorker" in navigator && location.protocol === "https:") navigator.serviceWorker.register("sw.js").catch(() => {});
}
iniciar();

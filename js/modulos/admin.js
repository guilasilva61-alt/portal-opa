// Administração › Usuários (perfil, módulos, ativo), Minha senha e telas dos módulos que ainda não vieram.
import { rota, ir } from "../main.js";
import { banco } from "../banco.js";
import { html, cru, avisar, acao, confirmar, $, $$, fmtIso } from "../ui.js";
import * as sessao from "../sessao.js";
import { submenuAdmin } from "./admin_extras.js";

const { MODULOS, ROTULO_MODULO, PERFIS, DESCRICAO_PERFIL, MODULOS_PADRAO_DO_PERFIL } = sessao;

function caixasModulos(nome, marcados, desabilitado = false) {
  return MODULOS.map((m) => cru(html`<label class="em-linha"><input type="checkbox" name="${nome}" value="${m}"
    ${cru(marcados.includes(m) ? "checked" : "")} ${cru(desabilitado ? "disabled" : "")}> ${ROTULO_MODULO[m]}</label>`));
}

rota("admin/usuarios", "Administração", "admin", async (tela) => {
  const desenhar = async () => {
    const usuarios = (await banco.listar("usuarios")).sort((a, b) => (a.nome || "").localeCompare(b.nome || ""));
    tela.innerHTML = html`${submenuAdmin("usuarios")}
      <h1>Usuários</h1>
      <p class="nota" style="text-align:left">Cada pessoa entra com o próprio e-mail e senha. O ADMIN vê tudo; para os demais, marque os módulos liberados.</p>
      <div class="rolagem"><table class="tabela">
        <thead><tr><th>Nome</th><th>E-mail</th><th>Perfil</th><th>Módulos</th><th>Situação</th><th></th></tr></thead>
        <tbody>${usuarios.map((u) => cru(html`
          <tr class="${u.ativo ? "" : "inativo"}" data-uid="${u._id}">
            <td><b>${u.nome}</b></td><td>${u.email}</td>
            <td><select class="perfil" ${cru(u._id === sessao.usuario.uid ? "disabled" : "")}>${PERFIS.map((p) =>
              cru(html`<option value="${p}" ${cru(p === u.perfil ? "selected" : "")}>${sessao.ROTULO_PERFIL[p]}</option>`))}</select></td>
            <td>${u.perfil === "ADMIN" ? "todos" : cru(html`<details><summary>${(u.modulos || []).length} módulo(s)</summary>
              <div class="mods">${caixasModulos("m", u.modulos || [])}</div>
              <button class="botao-pequeno salvar-mods" type="button">Salvar módulos</button></details>`)}</td>
            <td>${u.ativo ? "ativo" : "desativado"}</td>
            <td>${u._id === sessao.usuario.uid ? "(você)" : cru(html`<button class="botao-pequeno ${u.ativo ? "perigo" : ""} ativar" type="button">${u.ativo ? "Desativar" : "Reativar"}</button>`)}</td>
          </tr>`))}</tbody></table></div>

      <h2>Novo usuário</h2>
      <form id="novo" class="cartao" style="max-width:640px">
        <label>Nome <input class="campo-texto" name="nome" required maxlength="60"></label>
        <label>E-mail ou usuário <input class="campo-texto" name="email" type="text" required autocapitalize="none" spellcheck="false" placeholder="ex.: stefany@gmail.com ou só stefany"></label>
        <p class="nota">Sem e-mail? Digite só um nome de usuário (como no portal antigo, ex.: <b>stefany</b>). A pessoa entra com esse nome; ela não recebe e-mail, então se esquecer a senha é preciso criar um acesso novo.</p>
        <label>Senha inicial (mínimo ${sessao.SENHA_MINIMA}) <input class="campo-texto" name="senha" type="text" required minlength="${sessao.SENHA_MINIMA}" autocomplete="off"></label>
        <label>Perfil <select name="perfil">${PERFIS.map((p) => cru(html`<option value="${p}" ${cru(p === "CONSULTA" ? "selected" : "")}>${sessao.ROTULO_PERFIL[p]} — ${DESCRICAO_PERFIL[p]}</option>`))}</select></label>
        <fieldset><legend>Módulos</legend><div class="mods">${caixasModulos("modulos", MODULOS_PADRAO_DO_PERFIL.CONSULTA)}</div></fieldset>
        <button class="botao-pequeno destaque" type="submit">Criar usuário</button>
        <p class="nota">Passe o e-mail e a senha inicial para a pessoa; ela pode trocar a senha em “Senha”, no alto da tela.</p>
      </form>`;

    const f = $("#novo", tela);
    f.perfil.onchange = () => {
      const padrao = MODULOS_PADRAO_DO_PERFIL[f.perfil.value];
      $$("[name=modulos]", f).forEach((c) => { c.checked = padrao.includes(c.value); c.disabled = f.perfil.value === "ADMIN"; });
    };
    f.onsubmit = (e) => { e.preventDefault(); acao(f.querySelector("button"), async () => {
      const d = Object.fromEntries(new FormData(f));
      await sessao.criarUsuario({ ...d, modulos: $$("[name=modulos]:checked", f).map((c) => c.value) });
      avisar(`Usuário ${d.nome} criado. Passe a ele o acesso “${d.email.trim().toLowerCase()}” e a senha inicial.`);
      await desenhar();
    }); };
    $$("tr[data-uid]", tela).forEach((tr) => {
      const uid = tr.dataset.uid;
      const u = usuarios.find((x) => x._id === uid);
      const sel = $(".perfil", tr);
      sel.onchange = () => acao(null, async () => {
        const perfil = sel.value;
        await banco.atualizar("usuarios", uid, { perfil, modulos: perfil === "ADMIN" ? MODULOS : (u.modulos || MODULOS_PADRAO_DO_PERFIL[perfil]) });
        await sessao.auditar("usuarios", uid, "perfil", { de: u.perfil, para: perfil });
        avisar(`Perfil de ${u.nome} alterado para ${perfil}.`);
        await desenhar();
      });
      const bm = $(".salvar-mods", tr);
      if (bm) bm.onclick = () => acao(bm, async () => {
        const modulos = $$("[name=m]:checked", tr).map((c) => c.value);
        await banco.atualizar("usuarios", uid, { modulos });
        await sessao.auditar("usuarios", uid, "modulos", { modulos });
        avisar(`Módulos de ${u.nome} salvos.`);
        await desenhar();
      });
      const ba = $(".ativar", tr);
      if (ba) ba.onclick = () => acao(ba, async () => {
        if (u.ativo && !(await confirmar(`Desativar o acesso de ${u.nome}? Ele não consegue mais entrar (dá para reativar depois).`, "Desativar"))) return;
        await banco.atualizar("usuarios", uid, { ativo: !u.ativo });
        await sessao.auditar("usuarios", uid, u.ativo ? "desativar" : "reativar", {});
        avisar(`${u.nome}: acesso ${u.ativo ? "desativado" : "reativado"}.`);
        await desenhar();
      });
    });
  };
  await desenhar();
});

rota("minha-senha", "Minha senha", null, async (tela) => {
  tela.innerHTML = html`<h1>Trocar a minha senha</h1>
    <form id="fs" class="cartao" style="max-width:420px">
      <label>Senha atual <input class="campo-texto" type="password" name="atual" required autocomplete="current-password"></label>
      <label>Nova senha (mínimo ${sessao.SENHA_MINIMA}) <input class="campo-texto" type="password" name="nova" required autocomplete="new-password"></label>
      <label>Repita a nova senha <input class="campo-texto" type="password" name="repete" required autocomplete="new-password"></label>
      <button class="botao-pequeno destaque" type="submit">Trocar a senha</button>
    </form>`;
  const f = $("#fs", tela);
  f.onsubmit = (e) => { e.preventDefault(); acao(f.querySelector("button"), async () => {
    if (f.nova.value !== f.repete.value) throw new Error("As duas senhas novas não são iguais.");
    await sessao.trocarMinhaSenha(f.atual.value, f.nova.value);
    avisar("Senha trocada.");
    ir("");
  }); };
});

rota("nao-encontrado", "Página não encontrada", null, async (tela) => {
  tela.innerHTML = html`<h1>Página não encontrada</h1><p><a class="botao-pequeno" href="#/">Voltar ao início</a></p>`;
});

export { fmtIso };

// Recursos de tela usados em todo o portal: montar HTML, avisos que somem sozinhos, janela de confirmação,
// pedir um texto (motivo) e ícones do menu.
import { esc } from "./util.js";

export { esc };
export const $ = (sel, raiz = document) => raiz.querySelector(sel);
export const $$ = (sel, raiz = document) => [...raiz.querySelectorAll(sel)];

/** Template seguro: html`<b>${texto}</b>` escapa o texto; use cru(...) para HTML já pronto. */
export function html(partes, ...valores) {
  return partes.reduce((s, p, i) => s + p + (i < valores.length ? valorHtml(valores[i]) : ""), "");
}
const CRU = Symbol("cru");
export const cru = (t) => ({ [CRU]: String(t ?? "") });
function valorHtml(v) {
  if (v === null || v === undefined || v === false) return "";
  if (Array.isArray(v)) return v.map(valorHtml).join("");
  if (typeof v === "object" && CRU in v) return v[CRU];
  return esc(v);
}

// ------------------------------------------------------------- avisos (como os "flash" do portal antigo)

let caixaAvisos = null;
/** tipo: ok | aviso | erro. "ok" e "aviso" somem em 6 s; "erro" fica até fechar. */
export function avisar(texto, tipo = "ok") {
  if (!caixaAvisos || !document.body.contains(caixaAvisos)) {
    caixaAvisos = document.getElementById("avisos");
    if (!caixaAvisos) return console.log(tipo, texto);
  }
  const f = document.createElement("div");
  f.className = `flash flash-${tipo}`;
  f.setAttribute("role", "alert");
  f.textContent = texto;
  const x = document.createElement("button");
  x.type = "button"; x.className = "flash-fechar"; x.textContent = "×"; x.title = "Fechar";
  const some = () => { f.classList.add("saindo"); setTimeout(() => f.remove(), 260); };
  x.onclick = some;
  f.appendChild(x);
  caixaAvisos.appendChild(f);
  if (tipo !== "erro") { const t = setTimeout(some, 6000); f.addEventListener("mouseenter", () => clearTimeout(t)); }
}
const pendentes = [];
/** Aviso para mostrar na PRÓXIMA tela (ex.: “Fechamento criado”, e depois abre a digitação). */
export const avisarDepois = (texto, tipo = "ok") => pendentes.push([texto, tipo]);
export const limparAvisos = () => {
  caixaAvisos = document.getElementById("avisos");
  if (caixaAvisos) caixaAvisos.innerHTML = "";
  while (pendentes.length) avisar(...pendentes.shift());
};

// ------------------------------------------------------------- janela de confirmação / pedir texto

let dlg;
export function confirmar(msg, rotuloOk = "Confirmar") {
  return new Promise((resolve) => {
    if (!dlg) {
      dlg = document.createElement("dialog");
      dlg.className = "dialogo-confirmar";
      dlg.innerHTML = '<div class="dc-icone" aria-hidden="true">!</div><p class="dc-msg"></p>' +
        '<div class="dc-botoes"><button type="button" class="botao-pequeno" data-r="0">Cancelar</button>' +
        '<button type="button" class="botao-pequeno destaque perigo-forte" data-r="1">Confirmar</button></div>';
      document.body.appendChild(dlg);
    }
    dlg.querySelector(".dc-msg").textContent = msg;
    dlg.querySelector('[data-r="1"]').textContent = rotuloOk;
    const fim = (r) => { dlg.onclose = null; dlg.close(); resolve(r); };
    dlg.querySelectorAll("[data-r]").forEach((b) => { b.onclick = () => fim(b.dataset.r === "1"); });
    dlg.onclose = () => resolve(false);
    dlg.showModal();
    dlg.querySelector('[data-r="0"]').focus();
  });
}

/** Pede um texto obrigatório (ex.: motivo). Resolve com o texto ou null se cancelar. */
export function pedirTexto(titulo, { rotulo = "Confirmar", exemplo = "", max = 300 } = {}) {
  return new Promise((resolve) => {
    const d = document.createElement("dialog");
    d.className = "dialogo-confirmar";
    d.innerHTML = html`<p class="dc-msg">${titulo}</p>
      <input class="campo-texto" style="width:100%" maxlength="${max}" placeholder="${exemplo}">
      <div class="dc-botoes"><button type="button" class="botao-pequeno" data-r="0">Cancelar</button>
      <button type="button" class="botao-pequeno destaque" data-r="1">${rotulo}</button></div>`;
    document.body.appendChild(d);
    const campo = d.querySelector("input");
    const fim = (ok) => {
      const v = " ".concat(campo.value).split(/\s+/).filter(Boolean).join(" ");
      if (ok && !v) { campo.focus(); campo.placeholder = "Obrigatório"; return; }
      d.onclose = null; d.close(); d.remove(); resolve(ok ? v : null);
    };
    d.querySelector('[data-r="0"]').onclick = () => fim(false);
    d.querySelector('[data-r="1"]').onclick = () => fim(true);
    campo.onkeydown = (e) => { if (e.key === "Enter") { e.preventDefault(); fim(true); } };
    d.onclose = () => { d.remove(); resolve(null); };
    d.showModal();
    campo.focus();
  });
}

/** Executa uma ação de botão mostrando erro amigável (e evitando clique duplo). */
export async function acao(botao, fn) {
  if (botao) { if (botao.disabled) return; botao.disabled = true; }
  try { return await fn(); } catch (e) { console.error(e); avisar(e.message || String(e), "erro"); }
  finally { if (botao) botao.disabled = false; }
}

// ------------------------------------------------------------- ícones (os mesmos do portal antigo)

const ICONES = {
  inicio: '<path d="M3 10.5 12 3l9 7.5"/><path d="M5 9.5V21h14V9.5"/><path d="M10 21v-6h4v6"/>',
  conciliacao: '<path d="M3 9.5 12 4l9 5.5"/><path d="M4 21h16"/><path d="M6 10v8M10 10v8M14 10v8M18 10v8"/>',
  caixa: '<path d="M6 3h12v18l-3-2-3 2-3-2-3 2z"/><path d="M9 8h6M9 12h6M9 16h3"/>',
  funcionarios: '<circle cx="9" cy="8" r="3.5"/><path d="M2.5 20c.8-3.4 3.4-5.5 6.5-5.5s5.7 2.1 6.5 5.5"/><path d="M16 4.6a3.5 3.5 0 0 1 0 6.8M18 14.8c1.8.8 3 2.6 3.5 5.2"/>',
  escala: '<rect x="3.5" y="5" width="17" height="16" rx="2.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/><path d="M8 14h2M14 14h2M8 17.5h2"/>',
  socios: '<rect x="3" y="7" width="18" height="13" rx="2.5"/><path d="M9 7V5.5A1.5 1.5 0 0 1 10.5 4h3A1.5 1.5 0 0 1 15 5.5V7"/><path d="M3 12.5h18"/>',
  folha: '<rect x="2.5" y="6" width="19" height="12" rx="2.5"/><circle cx="12" cy="12" r="2.6"/><path d="M6 9.5v5M18 9.5v5"/>',
  encartes: '<path d="M3 12.6V4.5A1.5 1.5 0 0 1 4.5 3h8.1a1.5 1.5 0 0 1 1 .44l7 7a1.5 1.5 0 0 1 0 2.12l-8.1 8.1a1.5 1.5 0 0 1-2.12 0l-7-7A1.5 1.5 0 0 1 3 12.6z"/><circle cx="8" cy="8" r="1.6"/>',
  fechamento: '<path d="M4 20V10M10 20V4M16 20v-7M22 20H2"/>',
  gerencial: '<path d="M3 3v18h18"/><path d="m7 14 4-4 3 3 5-6"/>',
  admin: '<path d="M12 3 4.5 6v5.5c0 4.6 3.2 8.4 7.5 9.5 4.3-1.1 7.5-4.9 7.5-9.5V6z"/><path d="m9 12 2 2 4-4"/>',
  senha: '<circle cx="8" cy="15" r="4"/><path d="m11 12 9-9M17 6l3 3M15 8l2 2"/>',
  sair: '<path d="M15 4h3.5A1.5 1.5 0 0 1 20 5.5v13a1.5 1.5 0 0 1-1.5 1.5H15"/><path d="M10 17l-5-5 5-5M5 12h11"/>',
  recolher: '<rect x="3" y="4" width="18" height="16" rx="2.5"/><path d="M9 4v16"/><path d="m15 10-2 2 2 2"/>',
  menu: '<path d="M4 6h16M4 12h16M4 18h16"/>',
  seta: '<path d="M5 12h14M13 6l6 6-6 6"/>',
};
export const icone = (nome, classe = "ico") => cru(`<svg class="${classe}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICONES[nome] || ""}</svg>`);

/** "2026-09-15" → "15/09/2026"; "2026-10-07T14:05:00" → "07/10/2026 14:05" (igual ao _fmt_iso do portal antigo). */
export function fmtIso(iso) {
  if (!iso) return "";
  const d = iso.slice(0, 10).split("-");
  return `${d[2]}/${d[1]}/${d[0]}` + (iso.length > 10 ? " " + iso.slice(11, 16) : "");
}

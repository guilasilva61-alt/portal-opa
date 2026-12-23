// Portal OPA — guarda os arquivos do programa no aparelho (abre rápido e funciona com internet fraca).
// MUDOU ALGUM ARQUIVO? Aumente a VERSAO abaixo e publique de novo — é assim que todos recebem a atualização.
const VERSAO = "2026-12-23.5";
const CACHE = "portal-opa-" + VERSAO;
const ARQUIVOS = [
  "./", "index.html", "manifest.webmanifest",
  "css/estilo.css", "css/tema.css", "css/entrar.css", "css/encartes.css", "css/fechamento.css", "css/gerencial.css",
  "img/logo-opa.png", "img/favicon.png", "img/favicon.ico",
  "js/main.js", "js/ui.js", "js/util.js", "js/config.js", "js/nuvem.js", "js/banco.js", "js/sessao.js", "js/sha1.js",
  "js/planilha.js", "js/caixa/leitor_vendas.js", "js/caixa/motor.js",
  "js/modulos/inicio.js", "js/modulos/admin.js", "js/modulos/admin_extras.js", "js/modulos/admin_migracao.js", "js/modulos/caixa/dados.js", "js/modulos/caixa/telas.js", "js/modulos/caixa/mover.js",
  "js/ods.js", "js/conciliacao/extrato.js", "js/conciliacao/motor.js", "js/conciliacao/saida.js", "js/modulos/conciliacao.js",
  "js/rh/regras.js", "js/rh/importacao.js", "js/rh/escala.js",
  "js/modulos/funcionarios/dados.js", "js/modulos/funcionarios/telas.js", "js/modulos/funcionarios/importar.js", "js/modulos/escala.js",
  "js/rh/extenso.js", "js/modulos/folha/dados.js", "js/modulos/folha/telas.js",
  "js/socios/regras.js", "js/modulos/socios/dados.js", "js/modulos/socios/telas.js",
  "js/encartes/texto.js", "js/encartes/render.js", "js/modulos/encartes/dados.js", "js/modulos/encartes/telas.js",
  "js/fechamento/leitores.js", "js/fechamento/classificacao.js", "js/fechamento/regras_padrao.js",
  "js/modulos/fechamento/dados.js", "js/modulos/fechamento/telas.js", "js/modulos/caixa/conferencia.js", "js/gerencial/calculos.js", "js/gerencial/graficos.js", "js/modulos/gerencial/dados.js", "js/modulos/gerencial/alertas.js", "js/modulos/gerencial/saida.js", "js/modulos/gerencial/telas.js",
  "img/encartes/faixa.png", "img/encartes/traco.png", "img/encartes/logo.png", "fontes/Bangers-Regular.ttf",
];

self.addEventListener("install", (e) => {
  e.waitUntil(caches.open(CACHE).then((c) => c.addAll(ARQUIVOS)).then(() => self.skipWaiting()));
});

self.addEventListener("activate", (e) => {
  e.waitUntil(caches.keys().then((ks) => Promise.all(ks.filter((k) => k.startsWith("portal-opa-") && k !== CACHE).map((k) => caches.delete(k))))
    .then(() => self.clients.claim()));
});

// Arquivos do próprio portal: primeiro a internet (para pegar a versão nova), se falhar usa a cópia guardada.
// Firebase e demais endereços de fora: não passam por aqui.
self.addEventListener("fetch", (e) => {
  const url = new URL(e.request.url);
  if (e.request.method !== "GET" || url.origin !== location.origin) return;
  e.respondWith(
    fetch(e.request).then((r) => {
      if (r.ok) { const copia = r.clone(); caches.open(CACHE).then((c) => c.put(e.request, copia)); }
      return r;
    }).catch(() => caches.match(e.request, { ignoreSearch: true }).then((r) => r || caches.match("index.html")))
  );
});

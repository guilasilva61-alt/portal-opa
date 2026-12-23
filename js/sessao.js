// Login, usuário atual e permissões por módulo.
// Nuvem: Firebase Authentication (e-mail + senha). Modo de teste: contas guardadas só neste navegador.
import { FIREBASE_CONFIG, VERSAO_FIREBASE, modoLocal } from "./nuvem.js";
import { banco, appFirebase, agora } from "./banco.js";
import { sha1 } from "./sha1.js";

export const MODULOS = ["conciliacao", "caixa", "supervisor_caixa", "funcionarios", "escala", "socios", "folha",
  "encartes", "fechamento", "gerencial", "admin"];
export const ROTULO_MODULO = { conciliacao: "Conciliação Bancária", caixa: "Fechamento de Caixa",
  supervisor_caixa: "Supervisor de caixa", funcionarios: "Funcionários (ocorrências)", escala: "Escala", socios: "Sócios",
  folha: "Folha", encartes: "Encartes", fechamento: "Fechamento do mês", gerencial: "Painel gerencial", admin: "Administração" };
export const PERFIS = ["ADMIN", "GESTOR", "CONSULTA", "SOCIO"];
export const ROTULO_PERFIL = { ADMIN: "ADMIN", GESTOR: "GESTOR", CONSULTA: "CONSULTA", SOCIO: "SÓCIO" };
export const DESCRICAO_PERFIL = { ADMIN: "tudo + usuários", GESTOR: "funcionários: lança, edita e vê tudo",
  CONSULTA: "funcionários: só vê", SOCIO: "Gestão Financeira dos Sócios (vê e lança); funcionários: só vê" };
export const MODULOS_PADRAO_DO_PERFIL = { ADMIN: MODULOS, GESTOR: ["conciliacao", "caixa", "funcionarios", "escala"],
  CONSULTA: ["conciliacao", "caixa", "funcionarios", "escala"], SOCIO: ["conciliacao", "caixa", "funcionarios", "escala", "socios"] };
export const SENHA_MINIMA = 6;

const fb = (m) => `https://www.gstatic.com/firebasejs/${VERSAO_FIREBASE}/firebase-${m}.js`;
let auth = null, mAuth = null;
export let usuario = null;          // {uid, nome, email, perfil, modulos, ativo}

export const temModulo = (m) => !!usuario && (usuario.perfil === "ADMIN" || (usuario.modulos || []).includes(m));
export const eSupervisorCaixa = () => temModulo("supervisor_caixa");
export const eAdmin = () => !!usuario && usuario.perfil === "ADMIN";
/** Funcionários/Escala: CONSULTA e SÓCIO só veem; ADMIN e GESTOR lançam e editam (como no portal antigo). */
export const podeEditar = () => !!usuario && ["ADMIN", "GESTOR"].includes(usuario.perfil);
/** CPF, celular e endereço (LGPD): só ADMIN e quem tem Funcionários ou Folha. As regras do Firestore garantem o mesmo. */
export const veDadosPessoais = () => eAdmin() || temModulo("funcionarios") || temModulo("folha");

// ---- usuário sem e-mail (como no portal antigo: "stefany"): por baixo vira stefany@opa.invalid.
// ".invalid" é um domínio reservado que nunca recebe e-mail, então ninguém consegue "recuperar a senha" dessas contas.
export const DOMINIO_LOGIN = "@opa.invalid";
export const eLogin = (email) => (email || "").toLowerCase().endsWith(DOMINIO_LOGIN);
export const mostrarAcesso = (email) => (eLogin(email) ? email.slice(0, -DOMINIO_LOGIN.length) : email || "");
/** "stefany" → "stefany@opa.invalid"; e-mail continua e-mail. */
export function paraEmailAuth(x) {
  x = (x || "").trim().toLowerCase();
  if (x.includes("@")) {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(x)) throw new Error("E-mail inválido.");
    return x;
  }
  if (!/^[a-z0-9][a-z0-9._-]{1,29}$/.test(x)) throw new Error("Usuário inválido: use só letras sem acento, números, ponto ou traço (ex.: stefany).");
  return x + DOMINIO_LOGIN;
}

const traduz = (e) => {
  const c = e && e.code || "";
  if (/invalid-credential|wrong-password|user-not-found|invalid-email/.test(c)) return "E-mail ou senha incorretos.";
  if (/too-many-requests/.test(c)) return "Muitas tentativas. Espere alguns minutos e tente de novo.";
  if (/email-already-in-use/.test(c)) return "Já existe uma conta com este e-mail.";
  if (/weak-password/.test(c)) return `Senha fraca: use pelo menos ${SENHA_MINIMA} caracteres.`;
  if (/network-request-failed/.test(c)) return "Sem internet. Confira a conexão e tente de novo.";
  return (e && e.message) || "Erro desconhecido.";
};

async function carregarPerfil(uid, email) {
  email = mostrarAcesso(email);
  const u = await banco.obter("usuarios", uid);
  if (!u) return { uid, email, semCadastro: true };
  return { uid, email, ...u };
}

/** Liga a sessão. cb(usuario|null) é chamado sempre que entrar/sair. */
export async function iniciarSessao(cb) {
  if (modoLocal()) {
    const uid = sessionStorage.getItem("opa_local_uid");
    usuario = uid ? await carregarPerfil(uid, "") : null;
    cb(usuario);
    return;
  }
  mAuth = await import(fb("auth"));
  auth = mAuth.getAuth(appFirebase);
  await mAuth.setPersistence(auth, mAuth.browserLocalPersistence);
  mAuth.onAuthStateChanged(auth, async (u) => {
    try {
      if (!u) usuario = null;
      else if (!u.emailVerified && !eLogin(u.email)) usuario = { uid: u.uid, email: u.email, naoVerificado: true };
      else {
        usuario = await carregarPerfil(u.uid, u.email);
        if (usuario.semCadastro) await concluirPrimeiroAdmin(u);
      }
    } catch (e) { console.error(e); usuario = { uid: u.uid, email: u.email, erro: traduz(e) }; }
    cb(usuario);
  });
}

// ---- confirmação do e-mail (as regras da nuvem só liberam e-mail confirmado)

export async function enviarConfirmacao() {
  try { await mAuth.sendEmailVerification(auth.currentUser); } catch (e) { throw new Error(traduz(e)); }
}
/** Depois de clicar no link do e-mail: recarrega a conta e, se confirmou, entra. */
export async function jaConfirmei(cb) {
  const u = auth.currentUser;
  if (!u) return cb(null);
  await mAuth.reload(u);
  if (!u.emailVerified) throw new Error("O e-mail ainda não foi confirmado. Abra o link que enviamos (confira também o spam).");
  await u.getIdToken(true);
  usuario = await carregarPerfil(u.uid, u.email);
  if (usuario.semCadastro) await concluirPrimeiroAdmin(u);
  cb(usuario);
}

const CH_DONO = "opa_dono_pendente";
async function concluirPrimeiroAdmin(u) {
  let p = null;
  try { p = JSON.parse(localStorage.getItem(CH_DONO) || "null"); } catch {}
  if (!p || p.uid !== u.uid || (await temDono())) return;
  await gravarDono(u.uid, p.nome, u.email);
  localStorage.removeItem(CH_DONO);
  usuario = await carregarPerfil(u.uid, u.email);
}
async function gravarDono(uid, nome, email) {
  const t = agora();
  await banco.transacao(async (tx) => {
    tx.gravar("usuarios", uid, { nome, email: email.trim().toLowerCase(), perfil: "ADMIN", modulos: MODULOS, ativo: true, criado_em: t, criado_por: "primeiro acesso" });
    tx.gravar("config", "dono", { uid, em: t });
  });
}

/** Existe algum ADMIN? (sem nenhum, a tela de entrar oferece criar o primeiro, que vira o dono). */
export async function temDono() {
  try { return !!(await banco.obter("config", "dono")); } catch { return true; }
}

export async function entrar(email, senha) {
  email = paraEmailAuth(email);
  if (modoLocal()) {
    const conta = await banco.obter("contas_locais", sha1(email));
    if (!conta || conta.senha !== sha1(email + "|" + senha)) throw new Error("E-mail ou senha incorretos.");
    sessionStorage.setItem("opa_local_uid", conta.uid);
    usuario = await carregarPerfil(conta.uid, email);
    return usuario;
  }
  try { await mAuth.signInWithEmailAndPassword(auth, email, senha); } catch (e) { throw new Error(traduz(e)); }
}

export async function sair() {
  if (modoLocal()) { sessionStorage.removeItem("opa_local_uid"); usuario = null; return; }
  await mAuth.signOut(auth);
}

async function criarConta(email, senha, { naSessao = false } = {}) {
  email = paraEmailAuth(email);
  if ((senha || "").length < SENHA_MINIMA) throw new Error(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`);
  if (modoLocal()) {
    if (await banco.obter("contas_locais", sha1(email))) throw new Error("Já existe uma conta com este e-mail.");
    const uid = "L" + sha1(email + Date.now()).slice(0, 20);
    await banco.gravar("contas_locais", sha1(email), { uid, email, senha: sha1(email + "|" + senha) });
    return uid;
  }
  try {
    if (naSessao) return (await mAuth.createUserWithEmailAndPassword(auth, email, senha)).user.uid;
    // conta de OUTRA pessoa: usa uma segunda instância do Firebase para não derrubar a sessão do ADMIN
    const { initializeApp, getApps } = await import(fb("app"));
    const sec = getApps().find((a) => a.name === "cadastro") || initializeApp(FIREBASE_CONFIG, "cadastro");
    const a2 = mAuth.getAuth(sec);
    const cred = await mAuth.createUserWithEmailAndPassword(a2, email, senha);
    await mAuth.signOut(a2);
    return cred.user.uid;
  } catch (e) { throw new Error(traduz(e)); }
}

/** Primeiro acesso: cria a conta do dono (ADMIN). Só funciona enquanto não existir nenhum. */
export async function criarPrimeiroAdmin(nome, email, senha) {
  if (await temDono()) throw new Error("O portal já tem administrador. Peça a ele para criar o seu usuário.");
  nome = (nome || "").trim();
  if (!nome) throw new Error("Informe o seu nome.");
  if (modoLocal()) {
    const uid = await criarConta(email, senha, { naSessao: true });
    await gravarDono(uid, nome, email);
    await entrar(email, senha);
    return;
  }
  // nuvem: cria a conta, manda o link de confirmação e só grava o ADMIN depois de confirmado
  localStorage.setItem(CH_DONO, JSON.stringify({ nome, uid: null }));
  const uid = await criarConta(email, senha, { naSessao: true });
  localStorage.setItem(CH_DONO, JSON.stringify({ nome, uid }));
  await enviarConfirmacao();
}

/** ADMIN cria o acesso de outra pessoa. */
export async function criarUsuario({ nome, email, senha, perfil, modulos }) {
  if (!eAdmin()) throw new Error("Só o ADMIN cria usuários.");
  nome = (nome || "").trim();
  if (!nome) throw new Error("Informe o nome.");
  if (!PERFIS.includes(perfil)) throw new Error("Escolha o perfil.");
  const uid = await criarConta(email, senha);
  await banco.gravar("usuarios", uid, { nome, email: mostrarAcesso(paraEmailAuth(email)), perfil,
    modulos: perfil === "ADMIN" ? MODULOS : modulos.filter((m) => MODULOS.includes(m)), ativo: true,
    criado_em: agora(), criado_por: usuario.email || usuario.nome });
  await auditar("usuarios", uid, "criar", { nome, email, perfil });
  return uid;
}

export async function trocarMinhaSenha(atual, nova) {
  if ((nova || "").length < SENHA_MINIMA) throw new Error(`A senha precisa ter pelo menos ${SENHA_MINIMA} caracteres.`);
  if (modoLocal()) {
    const conta = (await banco.listar("contas_locais")).find((c) => c.uid === usuario.uid);
    if (!conta || conta.senha !== sha1(conta.email + "|" + atual)) throw new Error("Senha atual incorreta.");
    await banco.atualizar("contas_locais", conta._id, { senha: sha1(conta.email + "|" + nova) });
    return;
  }
  try {
    const u = auth.currentUser;
    await mAuth.reauthenticateWithCredential(u, mAuth.EmailAuthProvider.credential(u.email, atual));
    await mAuth.updatePassword(u, nova);
  } catch (e) { throw new Error(traduz(e)); }
}

export async function enviarRedefinicao(email) {
  if (modoLocal()) throw new Error("No modo de teste não há e-mail: peça ao ADMIN.");
  if (!(email || "").includes("@")) throw new Error("Quem entra com nome de usuário (sem e-mail) não recebe link: peça ao administrador um acesso novo.");
  try { await mAuth.sendPasswordResetEmail(auth, (email || "").trim()); } catch (e) { throw new Error(traduz(e)); }
}

/** Registro de quem fez o quê (como a auditoria do portal antigo). */
export async function auditar(entidade, id, acao, detalhe = {}) {
  try {
    await banco.adicionar("auditoria", { em: agora(), por: usuario ? (usuario.email || usuario.nome) : "", uid: usuario ? usuario.uid : "",
      entidade, id: String(id), acao, detalhe });
  } catch (e) { console.warn("auditoria", e); }
}

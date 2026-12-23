// Camada de dados do portal. As telas só usam estas funções; por baixo é o Firestore (nuvem) ou,
// no modo de teste, o armazenamento do próprio navegador. Documentos = objetos simples (sem Date: datas em texto).
import { FIREBASE_CONFIG, VERSAO_FIREBASE, modoLocal } from "./nuvem.js";

const fb = (m) => `https://www.gstatic.com/firebasejs/${VERSAO_FIREBASE}/firebase-${m}.js`;
const copia = (x) => (x === undefined ? undefined : JSON.parse(JSON.stringify(x)));

function filtrar(itens, filtros) {
  return itens.filter((d) => filtros.every(([campo, op, valor]) => {
    const v = d[campo];
    if (op === "==") return v === valor;
    if (op === "!=") return v !== valor;
    if (op === ">=") return v >= valor;
    if (op === "<=") return v <= valor;
    if (op === "in") return valor.includes(v);
    if (op === "array-contains") return Array.isArray(v) && v.includes(valor);
    if (op === "array-contains-any") return Array.isArray(v) && v.some((x) => valor.includes(x));
    throw new Error("filtro não suportado: " + op);
  }));
}

// ------------------------------------------------------------- modo de teste: navegador

class BancoLocal {
  constructor(prefixo = "opa_local:") { this.p = prefixo; this.memoria = null; }
  usarMemoria() { this.memoria = new Map(); return this; }   // testes automáticos: nada fica gravado
  _ler(k) { const t = this.memoria ? this.memoria.get(k) : localStorage.getItem(this.p + k); return t ? JSON.parse(t) : null; }
  _gravar(k, v) { const t = JSON.stringify(v); if (this.memoria) this.memoria.set(k, t); else localStorage.setItem(this.p + k, t); }
  _chaves(col) {
    const ini = col + "/";
    const todas = this.memoria ? [...this.memoria.keys()] : Object.keys(localStorage).filter((k) => k.startsWith(this.p)).map((k) => k.slice(this.p.length));
    return todas.filter((k) => k.startsWith(ini) && !k.slice(ini.length).includes("/"));
  }
  async obter(col, id) { const d = this._ler(`${col}/${id}`); return d; }
  async gravar(col, id, dados) { this._gravar(`${col}/${id}`, copia(dados)); }
  async atualizar(col, id, parcial) {
    const atual = this._ler(`${col}/${id}`);
    if (!atual) throw new Error(`Documento ${col}/${id} não existe.`);
    this._gravar(`${col}/${id}`, { ...atual, ...copia(parcial) });
  }
  async listar(col, filtros = []) {
    return filtrar(this._chaves(col).map((k) => ({ ...this._ler(k), _id: k.slice(col.length + 1) })), filtros);
  }
  async adicionar(col, dados) { const id = Date.now().toString(36) + Math.random().toString(36).slice(2, 8); await this.gravar(col, id, dados); return id; }
  /** fn(t): t.obter / t.gravar / t.atualizar — tudo ou nada (aqui: sequencial, um navegador só). */
  async transacao(fn) {
    const pend = [];
    const t = { obter: (c, i) => this.obter(c, i), gravar: (c, i, d) => pend.push(["g", c, i, d]), atualizar: (c, i, d) => pend.push(["a", c, i, d]) };
    const r = await fn(t);
    for (const [op, c, i, d] of pend) await (op === "g" ? this.gravar(c, i, d) : this.atualizar(c, i, d));
    return r;
  }
}

// ------------------------------------------------------------- nuvem: Firestore

class BancoFirestore {
  async iniciar(app) {
    const m = await import(fb("firestore"));
    this.m = m;
    this.db = m.initializeFirestore(app, { localCache: m.persistentLocalCache({ tabManager: m.persistentMultipleTabManager() }) });
    return this;
  }
  _ref(col, id) { return this.m.doc(this.db, col, String(id)); }
  async obter(col, id) { const s = await this.m.getDoc(this._ref(col, id)); return s.exists() ? s.data() : null; }
  async gravar(col, id, dados) { await this.m.setDoc(this._ref(col, id), copia(dados)); }
  async atualizar(col, id, parcial) { await this.m.updateDoc(this._ref(col, id), copia(parcial)); }
  async listar(col, filtros = []) {
    const { collection, query, where, getDocs } = this.m;
    const q = query(collection(this.db, col), ...filtros.map(([c, op, v]) => where(c, op, v)));
    return (await getDocs(q)).docs.map((d) => ({ ...d.data(), _id: d.id }));
  }
  async adicionar(col, dados) { const r = await this.m.addDoc(this.m.collection(this.db, col), copia(dados)); return r.id; }
  async transacao(fn) {
    return this.m.runTransaction(this.db, async (tx) => fn({
      obter: async (c, i) => { const s = await tx.get(this._ref(c, i)); return s.exists() ? s.data() : null; },
      gravar: (c, i, d) => tx.set(this._ref(c, i), copia(d)),
      atualizar: (c, i, d) => tx.update(this._ref(c, i), copia(d)),
    }));
  }
}

// ------------------------------------------------------------- escolha

export let banco = null;
export let appFirebase = null;

export async function iniciarBanco() {
  if (banco) return banco;
  if (modoLocal()) { banco = new BancoLocal(); return banco; }
  const { initializeApp } = await import(fb("app"));
  appFirebase = initializeApp(FIREBASE_CONFIG);
  banco = await new BancoFirestore().iniciar(appFirebase);
  return banco;
}

/** Só para os testes automáticos: banco em memória, nada fica gravado. */
export function usarBancoDeTeste() { banco = new BancoLocal("teste:").usarMemoria(); return banco; }

/** Próximo número de uma sequência (nº do fechamento etc.), sem repetir mesmo com dois computadores. */
export async function proximoNumero(nome) {
  return banco.transacao(async (t) => {
    const c = (await t.obter("contadores", nome)) || { ultimo: 0 };
    const n = (c.ultimo || 0) + 1;
    t.gravar("contadores", nome, { ultimo: n });
    return n;
  });
}

// Objeto grande (ex.: planilha da conciliação): vira texto JSON dividido em partes de 450 mil caracteres
// (o Firestore aceita até 1 MB por documento). Partes em {col}/{id}~1, ~2… e o começo em {col}/{id}.
const TAM_PARTE = 450_000;
export async function gravarGrande(col, id, obj, meta = {}) {
  const texto = JSON.stringify(obj);
  const partes = [];
  for (let i = 0; i < texto.length; i += TAM_PARTE) partes.push(texto.slice(i, i + TAM_PARTE));
  if (!partes.length) partes.push("");
  for (let i = 1; i < partes.length; i++) await banco.gravar(col, `${id}~${i}`, { texto: partes[i] });
  await banco.gravar(col, id, { ...meta, n_partes: partes.length, texto: partes[0] });
}
export async function lerGrande(col, id) {
  const d = await banco.obter(col, id);
  if (!d) return null;
  const partes = [d.texto];
  for (let i = 1; i < (d.n_partes || 1); i++) partes.push((await banco.obter(col, `${id}~${i}`)).texto);
  return JSON.parse(partes.join(""));
}

export const agora = () => {
  const d = new Date(), z = (n) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}:${z(d.getSeconds())}`;
};

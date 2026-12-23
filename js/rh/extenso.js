// Valor em reais por extenso, em português do Brasil (para recibos) — porta de rh/extenso.py.
// 100 → "um real"; 50 → "cinquenta centavos"; 72050 → "setecentos e vinte reais e cinquenta centavos".
const UNIDADES = ["zero", "um", "dois", "três", "quatro", "cinco", "seis", "sete", "oito", "nove", "dez", "onze", "doze",
  "treze", "quatorze", "quinze", "dezesseis", "dezessete", "dezoito", "dezenove"];
const DEZENAS = ["", "", "vinte", "trinta", "quarenta", "cinquenta", "sessenta", "setenta", "oitenta", "noventa"];
const CENTENAS = ["", "cento", "duzentos", "trezentos", "quatrocentos", "quinhentos", "seiscentos", "setecentos",
  "oitocentos", "novecentos"];
const ESCALAS = [["", ""], ["mil", "mil"], ["milhão", "milhões"], ["bilhão", "bilhões"]];

function ate999(n) {
  if (n === 100) return "cem";
  const partes = [];
  const c = Math.floor(n / 100), resto = n % 100;
  if (c) partes.push(CENTENAS[c]);
  if (resto) {
    if (resto < 20) partes.push(UNIDADES[resto]);
    else { const d = Math.floor(resto / 10), u = resto % 10; partes.push(DEZENAS[d] + (u ? ` e ${UNIDADES[u]}` : "")); }
  }
  return partes.join(" e ");
}

export function numeroPorExtenso(n) {
  if (n === 0) return "zero";
  const grupos = [];
  let i = 0;
  while (n) { const g = n % 1000; n = Math.floor(n / 1000); if (g) grupos.push([g, i]); i++; }
  grupos.reverse();
  const textos = grupos.map(([g, esc]) => {
    if (esc === 1 && g === 1) return "mil";
    if (esc === 0) return ate999(g);
    const [sing, plur] = ESCALAS[esc];
    return `${ate999(g)} ${g === 1 ? sing : plur}`;
  });
  if (textos.length === 1) return textos[0];
  const ultimo = grupos[grupos.length - 1][0];
  let saida = textos[0];
  for (let k = 1; k < textos.length; k++) {
    if (k === textos.length - 1 && (ultimo < 100 || ultimo % 100 === 0)) saida += " e " + textos[k];
    else if (grupos[k - 1][1] >= 2) saida += ", " + textos[k];
    else saida += " " + textos[k];
  }
  return saida;
}

export function reaisPorExtenso(centavos) {
  if (centavos < 0) throw new Error("valor negativo");
  const reais = Math.floor(centavos / 100), cents = centavos % 100;
  const partes = [];
  if (reais) {
    const de = reais >= 1_000_000 && reais % 1_000_000 === 0 ? " de" : "";
    partes.push(`${numeroPorExtenso(reais)}${de} ${reais === 1 ? "real" : "reais"}`);
  }
  if (cents) partes.push(`${numeroPorExtenso(cents)} ${cents === 1 ? "centavo" : "centavos"}`);
  return partes.length ? partes.join(" e ") : "zero real";
}

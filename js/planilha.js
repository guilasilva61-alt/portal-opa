// Lê um .xlsx com a biblioteca SheetJS (objeto global XLSX) e devolve as células no mesmo formato
// que o openpyxl entregava ao portal antigo:
//   - número → Number; texto → String; vazio → null
//   - data/hora → {tipo:"dt", data:"AAAA-MM-DD", hora:"HH:MM:SS"}; só hora → {tipo:"hora", hora:"HH:MM:SS"}
// As linhas começam na linha 1 e as colunas na A, mesmo que o arquivo comece mais para baixo.

const dois = (n) => String(n).padStart(2, "0");

function valorDaCelula(XLSX, cel) {
  if (!cel || cel.t === "z" || cel.v === undefined || cel.v === null) return null;
  if (cel.t === "b") return cel.v;
  if (cel.t === "e") return null;
  if (cel.t === "s" || cel.t === "str") return cel.v;
  if (cel.t === "d") {                       // só acontece se alguém ler com cellDates
    const d = cel.v;
    return { tipo: "dt", data: `${d.getFullYear()}-${dois(d.getMonth() + 1)}-${dois(d.getDate())}`,
      hora: `${dois(d.getHours())}:${dois(d.getMinutes())}:${dois(d.getSeconds())}` };
  }
  if (cel.t === "n") {
    const fmt = cel.z || "";
    if (fmt && XLSX.SSF.is_date(fmt)) {
      const p = XLSX.SSF.parse_date_code(cel.v);
      const hora = `${dois(p.H)}:${dois(p.M)}:${dois(Math.floor(p.S))}`;
      if (cel.v < 1) return { tipo: "hora", hora };
      return { tipo: "dt", data: `${p.y}-${dois(p.m)}-${dois(p.d)}`, hora };
    }
    return cel.v;
  }
  return cel.v;
}

/** ArrayBuffer do .xlsx → [{nome, linhas: [[...]], mesclas: {linha: {colIni: colFim}}}]
 * `xls: true` imita o xlrd (planilha .xls antiga): data fica como número e booleano como 1/0. */
export function lerPlanilha(XLSX, dados, { xls = false } = {}) {
  const wb = XLSX.read(dados, { type: "array", cellNF: true, cellDates: false, dense: false });
  if (xls) {
    return wb.SheetNames.map((nome) => {
      const ws = wb.Sheets[nome], linhas = [];
      if (ws["!ref"]) {
        const r = XLSX.utils.decode_range(ws["!ref"]);
        for (let l = 0; l <= r.e.r; l++) {
          const linha = new Array(r.e.c + 1).fill(null);
          for (let c = 0; c <= r.e.c; c++) {
            const cel = ws[XLSX.utils.encode_cell({ r: l, c })];
            if (!cel || cel.v === undefined || cel.v === null || cel.t === "z" || cel.t === "e") continue;
            linha[c] = cel.t === "b" ? (cel.v ? 1 : 0) : cel.v;
          }
          linhas.push(linha);
        }
      }
      return { nome, linhas, mesclas: {} };
    });
  }
  return wb.SheetNames.map((nome) => {
    const ws = wb.Sheets[nome];
    const linhas = [];
    const mesclas = {};
    if (ws["!ref"]) {
      const r = XLSX.utils.decode_range(ws["!ref"]);
      const ultCol = r.e.c, ultLin = r.e.r;
      for (let l = 0; l <= ultLin; l++) {
        const linha = new Array(ultCol + 1).fill(null);
        for (let c = 0; c <= ultCol; c++) linha[c] = valorDaCelula(XLSX, ws[XLSX.utils.encode_cell({ r: l, c })]);
        linhas.push(linha);
      }
    }
    for (const m of ws["!merges"] || []) {
      for (let l = m.s.r + 1; l <= m.e.r + 1; l++) (mesclas[l] ||= {})[m.s.c] = m.e.c;
    }
    return { nome, linhas, mesclas };
  });
}

export const letraColuna = (i) => {
  let s = "", n = i + 1;
  while (n > 0) { const r = (n - 1) % 26; s = String.fromCharCode(65 + r) + s; n = Math.floor((n - 1) / 26); }
  return s;
};

export function normalizarNome(valor) {
  return valor
    .normalize('NFD')
    .replace(/\p{Diacritic}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function mesDaData(data) {
  return data.slice(0, 7);
}

export function somarMeses(mes, quantidade) {
  const [ano, numeroMes] = mes.split('-').map(Number);
  const data = new Date(Date.UTC(ano, numeroMes - 1 + quantidade, 1));
  return `${data.getUTCFullYear()}-${String(data.getUTCMonth() + 1).padStart(2, '0')}`;
}

export function diferencaMeses(mes, outroMes) {
  const [ano, numeroMes] = mes.split('-').map(Number);
  const [outroAno, outroNumeroMes] = outroMes.split('-').map(Number);
  return (ano - outroAno) * 12 + numeroMes - outroNumeroMes;
}

export function dataHojeBrasil(agora = new Date()) {
  const partes = new Intl.DateTimeFormat('en-CA', {
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
    month: '2-digit',
    day: '2-digit'
  }).formatToParts(agora);
  const valores = Object.fromEntries(partes.map(({ type, value }) => [type, value]));
  return `${valores.year}-${valores.month}-${valores.day}`;
}

export function ajustarData(data, dias) {
  const [ano, mes, dia] = data.split('-').map(Number);
  const resultado = new Date(Date.UTC(ano, mes - 1, dia + dias));
  return resultado.toISOString().slice(0, 10);
}

export function valorEmCentavos(valor) {
  const separadorDecimal = valor.includes(',')
    ? ','
    : valor.includes(':')
      ? ':'
      : null;
  const normalizado = separadorDecimal
    ? valor.replace(/\./g, '').replace(separadorDecimal, '.')
    : /^\d{1,3}(?:\.\d{3})+$/.test(valor)
      ? valor.replace(/\./g, '')
      : valor;
  const numero = Number(normalizado);
  if (!Number.isFinite(numero)) return null;
  return Math.round(numero * 100);
}

export function distribuirParcelas(totalCentavos, quantidade) {
  const base = Math.floor(totalCentavos / quantidade);
  const sobras = totalCentavos % quantidade;
  return Array.from({ length: quantidade }, (_, indice) => (
    base + (indice < sobras ? 1 : 0)
  ));
}

export function primeiroMesDaFatura(dataCompra, diaFechamento) {
  const mes = mesDaData(dataCompra);
  const dia = Number(dataCompra.slice(8, 10));
  return dia <= diaFechamento ? mes : somarMeses(mes, 1);
}

export function mesPorExtenso(mes) {
  const [ano, numeroMes] = mes.split('-').map(Number);
  return new Intl.DateTimeFormat('pt-BR', {
    month: 'long',
    year: 'numeric',
    timeZone: 'UTC'
  }).format(new Date(Date.UTC(ano, numeroMes - 1, 1, 12)));
}

export function formatarDinheiro(centavos) {
  return new Intl.NumberFormat('pt-BR', {
    style: 'currency',
    currency: 'BRL'
  }).format(centavos / 100);
}

export function formatarData(data) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(data ?? '')) return 'data desconhecida';
  const [ano, mes, dia] = data.split('-');
  return `${dia}/${mes}/${ano}`;
}

export function formatarDataHora(data) {
  const instante = new Date(data);
  if (!Number.isFinite(instante.getTime())) return 'horário desconhecido';
  return new Intl.DateTimeFormat('pt-BR', {
    timeZone: 'America/Sao_Paulo',
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit'
  }).format(instante);
}

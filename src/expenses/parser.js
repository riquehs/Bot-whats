import { NOMES_CARTOES_COMUNS, NOMES_MESES } from './constants.js';
import {
  ajustarData,
  dataHojeBrasil,
  mesDaData,
  normalizarNome,
  somarMeses,
  valorEmCentavos
} from './utils.js';

function encontrarCartaoNoTexto(texto, cartoes) {
  const normalizado = ` ${normalizarNome(texto)} `;
  const cartoesConhecidos = [
    ...cartoes.map((cartao) => cartao.nome),
    ...NOMES_CARTOES_COMUNS
  ].sort((a, b) => normalizarNome(b).length - normalizarNome(a).length);
  const encontrado = cartoesConhecidos.find((nome) => (
    normalizado.includes(` ${normalizarNome(nome)} `)
  ));
  return encontrado
    ? cartoes.find((cartao) => cartao.chave === normalizarNome(encontrado))?.nome ?? encontrado
    : null;
}

function identificarPagamento(texto, cartoes) {
  const normalizado = normalizarNome(texto);
  const cartao = encontrarCartaoNoTexto(texto, cartoes);
  if (cartao) return { tipoPagamento: 'cartao', nomeCartao: cartao };
  if (/\bpix\b/i.test(normalizado)) return { tipoPagamento: 'pix' };
  if (/\bdinheiro\b|\bespecie\b/i.test(normalizado)) return { tipoPagamento: 'dinheiro' };
  if (/\bdebito\b|\ba vista\b|\bavista\b/i.test(normalizado)) {
    return { tipoPagamento: 'debito' };
  }
  if (/\bcredito\b/i.test(normalizado)) {
    return { tipoPagamento: 'cartao', nomeCartao: null };
  }
  if (/\bcartao\b/i.test(normalizado)) {
    return { tipoPagamento: 'cartao', nomeCartao: null };
  }
  return null;
}

function ehRegistroSimplificado(texto, cartoes) {
  const registro = texto.match(
    /^(.+?)\s+(?:R\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+)(?:[.,:]\d{1,2})?)(?:\s+reais?)?\s+(?:(?:via|no|na)\s+)?(.+)$/iu
  );
  return Boolean(
    registro?.[1].trim()
    && identificarPagamento(registro[3], cartoes)
  );
}

function identificarPessoa(texto) {
  const relacao = texto.match(
    /\b(minha|meu)\s+([\p{L}]+(?:\s+[\p{L}]+)?)\s+(?:fez|comprou)\b/iu
  );
  if (relacao) return `${relacao[1]} ${relacao[2]}`.toLowerCase();

  const pessoa = texto.match(/\b(?:compra|gasto)\s+(?:para|do|da)\s+([\p{L}]+)\b/iu);
  return pessoa?.[1] ? pessoa[1] : null;
}

function identificarDescricao(texto, cartoes) {
  let descricao = texto
    .replace(/\b(?:minha|meu)\s+[\p{L}]+(?:\s+[\p{L}]+)?\s+(?:fez|comprou)\s+uma\s+compra\b/giu, ' ')
    .replace(/\bfiz\s+(?:uma\s+)?compra\b/giu, ' ')
    .replace(/\b(?:gastei|comprei|comprando|compra|gasto)\b/giu, ' ')
    .replace(/\b(?:coloquei|abasteci|abastecimento)\b/giu, ' ')
    .replace(/\b(?:j[aá]\s+)?paguei\s+\d{1,2}(?:\s+de\s+\d{1,2})?\s+parcelas?\b/giu, ' ')
    .replace(/\b(?:faltam|restam)\s+\d{1,2}\s+parcelas?\b/giu, ' ')
    .replace(/\b(?:dividid[oa]\s+)?(?:para|em)\s+\d{1,2}\s*(?:vezes|x)(?:\s+de\s+(?:R\$\s*)?[\d.,]+)?/giu, ' ')
    .replace(/\b(?:vai\s+pagar|pagar\s+em)\s+\d{1,2}\s+vezes\b/giu, ' ')
    .replace(/\b(?:hoje|hj|agora|ontem|anteontem)\b/giu, ' ')
    .replace(/\b(?:foi|deu)\b/giu, ' ')
    .replace(/\b(?:e\s+)?vai\s+pagar\b/giu, ' ')
    .replace(/\b(?:pix|dinheiro|d[eé]bito|cr[eé]dito|à\s+vista|a\s+vista)\b/giu, ' ')
    .replace(/\b(?:meu|minha)\s+cart[aã]o\b/giu, ' ')
    .replace(/\bcart[aã]o\b/giu, ' ')
    .replace(/(?:R\$\s*)?\b(?:\d{1,3}(?:\.\d{3})+|\d+)(?:[.,:]\d{1,2})?\s*(?:reais?)?\b/giu, ' ');

  for (const nome of [...cartoes.map((cartao) => cartao.nome), ...NOMES_CARTOES_COMUNS]) {
    const escapar = nome.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    descricao = descricao.replace(new RegExp(`\\b${escapar}\\b`, 'giu'), ' ');
  }

  descricao = descricao
    .replace(/\b(?:para|em)\s+\d{1,2}\s*(?:vezes|x)(?:\s+de\s+(?:R\$\s*)?[\d.,]+)?/giu, ' ')
    .replace(/\b(?:no|na|do|da|de|para|com|em|o|a|e)\b/giu, (palavra, indice, original) => (
      indice === 0 || indice + palavra.length === original.length ? ' ' : palavra
    ))
    .replace(/[,.!?;:]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim()
    .replace(/^(?:(?:no|na|do|da|de|para|com|em|o|a|e)\s+)+/i, '')
    .replace(/(?:\s+(?:e|para|no|na|do|da|de|com|em))+$/i, '')
    .trim();

  return /^(?:no|na|do|da|de|para|com|em|o|a|e)$/i.test(descricao)
    ? 'Compra'
    : descricao || 'Compra';
}

function identificarDataCompra(texto, hoje) {
  if (/\banteontem\b/i.test(texto)) return ajustarData(hoje, -2);
  if (/\bontem\b/i.test(texto)) return ajustarData(hoje, -1);
  return hoje;
}

export function extrairRascunhoCompra(texto, estado, hoje) {
  const valorEncontrado = texto.match(
    /(?:R\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+)(?:[.,:]\d{1,2})?)(?:\s*reais?)?\b/i
  );
  if (!valorEncontrado) return { erro: 'valor' };

  const valorCentavos = valorEmCentavos(valorEncontrado[1]);
  if (!Number.isSafeInteger(valorCentavos) || valorCentavos <= 0) {
    return { erro: 'valor' };
  }

  const parcelaEncontrada = texto.match(
    /\b(?:(?:dividid[oa]\s+)?(?:para|em))\s+(\d{1,2})\s*(?:vezes|x)\b/i
  );
  const quantidadeParcelas = parcelaEncontrada ? Number(parcelaEncontrada[1]) : 1;
  if (quantidadeParcelas < 1 || quantidadeParcelas > 48) {
    return { erro: 'parcelas' };
  }

  const parcelasPagasEncontradas = texto.match(
    /\b(?:j[aá]\s+)?paguei\s+(\d{1,2})(?:\s+de\s+\d{1,2})?\s+parcelas?\b/i
  );
  const parcelasRestantesEncontradas = texto.match(
    /\b(?:faltam|restam)\s+(\d{1,2})\s+parcelas?\b/i
  );
  const parcelasPagasInformadas = parcelasPagasEncontradas
    ? Number(parcelasPagasEncontradas[1])
    : parcelasRestantesEncontradas
      ? quantidadeParcelas - Number(parcelasRestantesEncontradas[1])
      : 0;
  if (
    parcelasPagasInformadas < 0
    || parcelasPagasInformadas > quantidadeParcelas
    || (parcelasPagasEncontradas && parcelasRestantesEncontradas)
    || parcelasPagasInformadas === quantidadeParcelas
  ) {
    return { erro: 'parcelas_pagas' };
  }

  const pagamento = identificarPagamento(texto, estado.cartoes);
  if (parcelasPagasInformadas > 0 && pagamento?.tipoPagamento !== 'cartao') {
    return { erro: 'cartao_parcelas_pendentes' };
  }

  const valorParcelaInformado = texto.match(
    /\b\d{1,2}\s*vezes\s+de\s+(?:R\$\s*)?((?:\d{1,3}(?:\.\d{3})+|\d+)(?:[.,:]\d{1,2})?)/i
  );
  if (valorParcelaInformado) {
    const centavosParcela = valorEmCentavos(valorParcelaInformado[1]);
    if (
      !Number.isSafeInteger(centavosParcela)
      || Math.abs(centavosParcela * quantidadeParcelas - valorCentavos) > quantidadeParcelas
    ) {
      return { erro: 'parcelas_inconsistentes' };
    }
  }

  const pessoa = identificarPessoa(texto);
  return {
    compra: {
      data: identificarDataCompra(texto, hoje),
      valorCentavos,
      descricao: identificarDescricao(texto, estado.cartoes),
      quantidadeParcelas,
      parcelasPagas: parcelasPagasInformadas,
      pessoa,
      tipoPagamento: pagamento?.tipoPagamento ?? null,
      nomeCartao: pagamento?.nomeCartao ?? null
    }
  };
}

export function mesDoRelatorio(texto, hoje) {
  const chaveNormalizada = normalizarNome(texto);
  const mesISO = chaveNormalizada.match(/\b(20\d{2})\s+(\d{1,2})\b/);
  if (mesISO && Number(mesISO[2]) >= 1 && Number(mesISO[2]) <= 12) {
    return `${mesISO[1]}-${String(Number(mesISO[2])).padStart(2, '0')}`;
  }

  const mesRelativo = /\b(?:proximo mes|mes que vem)\b/.test(chaveNormalizada) ? 1 : 0;
  const nomeMes = NOMES_MESES.findIndex((nome) => chaveNormalizada.includes(normalizarNome(nome)));
  if (nomeMes >= 0) {
    const anoInformado = chaveNormalizada.match(/\b(20\d{2})\b/);
    const anoAtual = Number(hoje.slice(0, 4));
    const mesAtual = Number(hoje.slice(5, 7));
    const ano = anoInformado
      ? Number(anoInformado[1])
      : nomeMes + 1 < mesAtual ? anoAtual + 1 : anoAtual;
    return `${ano}-${String(nomeMes + 1).padStart(2, '0')}`;
  }
  return somarMeses(mesDaData(hoje), mesRelativo);
}

export function identificarConsulta(texto) {
  const normalizado = normalizarNome(texto);
  if (/^(?:fatura|minha fatura|quanto veio a fatura)\b/.test(normalizado)) {
    return 'fatura';
  }
  if (/^(?:gastos?|meus gastos|quanto (?:eu )?gastei|resumo dos gastos)\b/.test(normalizado)) {
    return 'gastos';
  }
  return null;
}

export function identificarConfiguracaoCartao(texto) {
  const configuracao = texto.match(
    /^(?:(?:meu|minha)\s+)?(.+?)\s+fecha(?:\s+todo)?\s+dia\s+(\d{1,2})$/i
  );
  if (!configuracao) return null;
  const nome = configuracao[1].trim();
  const dia = Number(configuracao[2]);
  if (!nome || dia < 1 || dia > 31) return { erro: 'dia_fechamento' };
  return { nome, dia };
}

export function ehRegistroDeCompra(texto, cartoes) {
  return /^(?:gastei|comprei|fiz\s+(?:uma\s+)?compra|minha\s+[\p{L}]+\s+fez\s+uma\s+compra)\b/iu.test(texto)
    || /^coloquei\s+(?:gasolina|combust[ií]vel|[aá]lcool|etanol|diesel)\b|^abasteci\b|^abastecimento\b/iu.test(texto)
    || ehRegistroSimplificado(texto, cartoes);
}

export function extrairCodigosRemocao(texto) {
  const correspondencia = texto.match(
    /^(?:remover|excluir|apagar)\s+(?:(?:gasto|compra)\s+)?(#?[a-f\d-]{8,36}(?:[\s,]+#?[a-f\d-]{8,36})*)$/i
  );
  if (!correspondencia) return null;
  return [...new Set(
    correspondencia[1]
      .split(/[\s,]+/)
      .map((codigo) => codigo.replace(/^#/, '').replace(/-/g, '').toLowerCase())
  )];
}

export function ehMensagemFinanceira(texto) {
  const mensagem = texto.trim();
  return Boolean(extrairCodigosRemocao(mensagem))
    || /^(?:remover|excluir|apagar)\b/i.test(mensagem)
    || /^(?:gastei|comprei|fiz\s+(?:uma\s+)?compra|minha\s+[\p{L}]+\s+fez\s+uma\s+compra|fatura|minha fatura|gastos?|meus gastos|quanto (?:eu )?gastei|resumo dos gastos|(?:meu|minha)?\s*.+\s+fecha(?:\s+todo)?\s+dia|desfazer|cancelar|pix|dinheiro|debito|credito|no\s+|na\s+|dia\s+\d)/iu.test(mensagem)
    || /^coloquei\s+(?:gasolina|combust[ií]vel|[aá]lcool|etanol|diesel)\b|^abasteci\b|^abastecimento\b/iu.test(mensagem)
    || ehRegistroSimplificado(mensagem, []);
}

export function meioPagamentoDaResposta(texto, cartoes) {
  const pagamento = identificarPagamento(texto, cartoes);
  if (pagamento) return pagamento;

  const nomeCartao = encontrarCartaoNoTexto(texto, cartoes);
  return nomeCartao ? { tipoPagamento: 'cartao', nomeCartao } : null;
}

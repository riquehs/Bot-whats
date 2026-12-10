import { randomUUID } from 'node:crypto';
import {
  armazenamentoGastos,
  criarArmazenamentoGastos
} from './storage.js';
import {
  ehMensagemFinanceira,
  ehRegistroDeCompra,
  extrairCodigosRemocao,
  extrairRascunhoCompra,
  identificarConsulta,
  identificarConfiguracaoCartao,
  meioPagamentoDaResposta,
  mesDoRelatorio
} from './parser.js';
import { formatarResumo } from './reports.js';
import {
  dataHojeBrasil,
  distribuirParcelas,
  formatarDinheiro,
  mesPorExtenso,
  normalizarNome,
  primeiroMesDaFatura
} from './utils.js';

export { armazenamentoGastos, criarArmazenamentoGastos, ehMensagemFinanceira };

function mensagemDeCompraPendente(pendente) {
  return `Ainda falta concluir o registro de ${formatarDinheiro(pendente.valorCentavos)}. Responda à pergunta anterior ou diga “cancelar”.`;
}

async function finalizarCompra(compra, pagamento, armazenamento, estado) {
  if (pagamento.tipoPagamento === 'cartao') {
    if (!pagamento.nomeCartao) {
      const pendente = { ...compra, aguardando: 'cartao' };
      await armazenamento.definirPendente(pendente);
      return 'Qual cartão você usou? Responda, por exemplo, “no Nubank”.';
    }

    const cartao = estado.cartoes.find(
      (item) => item.chave === normalizarNome(pagamento.nomeCartao)
    );
    if (!cartao) {
      const pendente = {
        ...compra,
        aguardando: 'fechamento',
        tipoPagamento: 'cartao',
        nomeCartao: pagamento.nomeCartao
      };
      await armazenamento.definirPendente(pendente);
      return `Ainda não tenho o fechamento do ${pagamento.nomeCartao}. Diga “${pagamento.nomeCartao} fecha dia 4” (com o dia correto) para cadastrar e concluir a compra.`;
    }

    compra = {
      ...compra,
      tipoPagamento: 'cartao',
      nomeCartao: cartao.nome,
      diaFechamento: cartao.diaFechamento
    };
  } else {
    compra = { ...compra, tipoPagamento: pagamento.tipoPagamento };
  }

  const compraFinal = { ...compra };
  delete compraFinal.aguardando;
  const registrada = await armazenamento.registrarCompra(compraFinal);
  const parcelas = distribuirParcelas(registrada.valorCentavos, registrada.quantidadeParcelas);
  const meio = registrada.tipoPagamento === 'cartao'
    ? `no ${registrada.nomeCartao}`
    : `via ${registrada.tipoPagamento}`;
  const parcela = registrada.quantidadeParcelas > 1
    ? ` em ${registrada.quantidadeParcelas}x de ${formatarDinheiro(parcelas[0])}`
    : '';
  const terceiro = registrada.pessoa ? ` (compra de ${registrada.pessoa})` : '';
  let resposta = `Anotado: ${formatarDinheiro(registrada.valorCentavos)} em ${registrada.descricao}${parcela} ${meio}${terceiro}.`;
  if (registrada.parcelasPagas > 0) {
    const restantes = registrada.quantidadeParcelas - registrada.parcelasPagas;
    resposta += ` As ${registrada.parcelasPagas} parcelas já pagas ficaram de fora; restam ${restantes}.`;
  }
  if (registrada.tipoPagamento === 'cartao') {
    const primeiroMes = primeiroMesDaFatura(registrada.data, registrada.diaFechamento);
    resposta += ` Primeira parcela na fatura com fechamento em ${mesPorExtenso(primeiroMes)}.`;
  }
  return resposta;
}

export async function processarMensagemFinanceira(
  texto,
  armazenamento = armazenamentoGastos,
  hoje = dataHojeBrasil()
) {
  const mensagem = texto.trim();
  if (!mensagem) return null;

  let estado = await armazenamento.obterEstado();
  if (/^(?:cancelar|cancela)$/i.test(mensagem) && estado.pendente) {
    await armazenamento.definirPendente(null);
    return 'Beleza, cancelei o registro pendente. Nenhum gasto foi salvo.';
  }

  const configuracao = identificarConfiguracaoCartao(mensagem);
  if (configuracao?.erro) {
    return 'O dia de fechamento precisa ser um número entre 1 e 31.';
  }
  if (configuracao) {
    const cartao = await armazenamento.configurarCartao(configuracao.nome, configuracao.dia);
    estado = await armazenamento.obterEstado();
    const pendente = estado.pendente;
    if (
      pendente?.aguardando === 'fechamento'
      && normalizarNome(pendente.nomeCartao) === cartao.chave
    ) {
      return finalizarCompra(pendente, {
        tipoPagamento: 'cartao',
        nomeCartao: cartao.nome
      }, armazenamento, estado);
    }
    return `Fechado, salvei ${cartao.nome}: a fatura fecha todo dia ${cartao.diaFechamento}.`;
  }

  const tipoConsulta = identificarConsulta(mensagem);
  if (tipoConsulta) {
    const mes = mesDoRelatorio(mensagem, hoje);
    return formatarResumo(estado, mes, tipoConsulta);
  }

  const codigosRemocao = extrairCodigosRemocao(mensagem);
  if (/^(?:remover|excluir|apagar)\b/i.test(mensagem) && !codigosRemocao) {
    return 'Use “pino remover <código> [código...]”. Consulte “pino gastos” para copiar os códigos.';
  }
  if (codigosRemocao) {
    const correspondencias = codigosRemocao.map((codigo) => ({
      codigo,
      compras: estado.compras.filter((compra) => (
        String(compra.id ?? '').replace(/-/g, '').toLowerCase().startsWith(codigo)
      ))
    }));
    const naoEncontrados = correspondencias
      .filter(({ compras }) => compras.length === 0)
      .map(({ codigo }) => `#${codigo}`);
    const ambiguos = correspondencias
      .filter(({ compras }) => compras.length > 1)
      .map(({ codigo }) => `#${codigo}`);
    if (naoEncontrados.length > 0 || ambiguos.length > 0) {
      const detalhes = [];
      if (naoEncontrados.length > 0) {
        detalhes.push(`Não encontrei: ${naoEncontrados.join(', ')}.`);
      }
      if (ambiguos.length > 0) {
        detalhes.push(`Ambíguos: ${ambiguos.join(', ')}.`);
      }
      return `${detalhes.join(' ')} Não removi nenhum gasto. Confira os códigos em “pino gastos”.`;
    }

    const ids = correspondencias.map(({ compras }) => compras[0].id);
    const removidas = await armazenamento.removerComprasPorIds(ids);
    if (!removidas) {
      return 'Um dos lançamentos mudou enquanto eu processava. Não removi nenhum gasto; consulte “pino gastos” e tente novamente.';
    }
    if (removidas.length === 1) {
      const [removida] = removidas;
      const parcelas = removida.quantidadeParcelas > 1
        ? ' A compra inteira e suas parcelas futuras também foram removidas.'
        : '';
      return `Removi ${removida.descricao}: ${formatarDinheiro(removida.valorCentavos)}.${parcelas}`;
    }
    const linhas = removidas.map((removida) => (
      `- ${removida.descricao}: ${formatarDinheiro(removida.valorCentavos)}`
    ));
    return `Removi ${removidas.length} gastos:\n${linhas.join('\n')}`;
  }

  if (/^desfazer(?:\s+(?:último|ultimo)\s+(?:gasto|compra))?$/i.test(mensagem)) {
    const removida = await armazenamento.desfazerUltimaCompra();
    return removida
      ? `Desfeito: removi ${formatarDinheiro(removida.valorCentavos)} em ${removida.descricao}.`
      : 'Ainda não há compras registradas para desfazer.';
  }

  if (estado.pendente) {
    if (ehRegistroDeCompra(mensagem, estado.cartoes)) {
      return mensagemDeCompraPendente(estado.pendente);
    }

    if (estado.pendente.aguardando === 'fechamento') {
      const diaInformado = mensagem.match(/^(?:fecha\s+)?(?:todo\s+)?dia\s+(\d{1,2})$/i);
      if (diaInformado) {
        const dia = Number(diaInformado[1]);
        if (dia < 1 || dia > 31) return 'O dia de fechamento precisa ser um número entre 1 e 31.';
        const cartao = await armazenamento.configurarCartao(estado.pendente.nomeCartao, dia);
        estado = await armazenamento.obterEstado();
        return finalizarCompra(estado.pendente, {
          tipoPagamento: 'cartao',
          nomeCartao: cartao.nome
        }, armazenamento, estado);
      }
    }

    if (estado.pendente.aguardando === 'pagamento' || estado.pendente.aguardando === 'cartao') {
      const pagamento = meioPagamentoDaResposta(mensagem, estado.cartoes);
      if (pagamento) return finalizarCompra(estado.pendente, pagamento, armazenamento, estado);
    }
  }

  if (!ehRegistroDeCompra(mensagem, estado.cartoes)) return null;
  if (estado.pendente) return mensagemDeCompraPendente(estado.pendente);

  const rascunho = extrairRascunhoCompra(mensagem, estado, hoje);
  if (rascunho.erro === 'valor') {
    return 'Não consegui identificar um valor válido. Exemplo: “pino comprei 32,50 no Pix”. Nada foi salvo.';
  }
  if (rascunho.erro === 'parcelas') {
    return 'Posso registrar de 1 a 48 parcelas. Nada foi salvo.';
  }
  if (rascunho.erro === 'parcelas_inconsistentes') {
    return 'O valor total não bate com o valor das parcelas. Confira os números e mande de novo; nada foi salvo.';
  }
  if (rascunho.erro === 'parcelas_pagas') {
    return 'Confira as parcelas: o número já pago precisa ser menor que o total e não pode ser informado junto com o número que falta. Nada foi salvo.';
  }
  if (rascunho.erro === 'cartao_parcelas_pendentes') {
    return 'Para cadastrar parcelas em andamento, informe o cartão usado, por exemplo: “comprei 1.200 em 12x no Nubank, já paguei 3 parcelas”. Nada foi salvo.';
  }

  const compra = {
    id: randomUUID(),
    criadaEm: new Date().toISOString(),
    ...rascunho.compra
  };
  if (!compra.tipoPagamento) {
    await armazenamento.definirPendente({ ...compra, aguardando: 'pagamento' });
    return 'Foi no Pix, dinheiro/débito ou em qual cartão? Ainda não salvei a compra.';
  }
  return finalizarCompra(compra, compra, armazenamento, estado);
}

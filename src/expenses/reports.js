import {
  diferencaMeses,
  distribuirParcelas,
  formatarData,
  formatarDataHora,
  formatarDinheiro,
  mesDaData,
  mesPorExtenso,
  primeiroMesDaFatura,
  somarMeses
} from './utils.js';

function mesDoFechamento(compra, indiceParcela) {
  const primeiroMes = primeiroMesDaFatura(compra.data, compra.diaFechamento);
  return somarMeses(primeiroMes, indiceParcela - (compra.parcelasPagas ?? 0));
}

function obterLancamentosDoMes(estado, mes, incluirNaoCartao) {
  const lancamentos = [];

  for (const compra of estado.compras) {
    if (compra.tipoPagamento === 'cartao') {
      const parcelas = distribuirParcelas(compra.valorCentavos, compra.quantidadeParcelas);
      const parcelasPagas = compra.parcelasPagas ?? 0;
      for (let indice = parcelasPagas; indice < parcelas.length; indice += 1) {
        if (mesDoFechamento(compra, indice) !== mes) continue;
        lancamentos.push({
          compra,
          valorCentavos: parcelas[indice],
          numeroParcela: indice + 1
        });
      }
    } else if (incluirNaoCartao && mesDaData(compra.data) === mes) {
      lancamentos.push({ compra, valorCentavos: compra.valorCentavos, numeroParcela: null });
    }
  }
  return lancamentos;
}

function resumirCompras(estado, mes, incluirNaoCartao) {
  const resumo = {
    totalCentavos: 0,
    proprioCentavos: 0,
    terceiros: new Map(),
    cartoes: new Map(),
    outrosMeiosCentavos: 0,
    saldoParceladoProprioCentavos: 0,
    parcelasPropriasRestantes: 0,
    saldoParceladoTerceiros: new Map()
  };

  function adicionar(valor, compra) {
    resumo.totalCentavos += valor;
    if (compra.pessoa) {
      resumo.terceiros.set(
        compra.pessoa,
        (resumo.terceiros.get(compra.pessoa) ?? 0) + valor
      );
    } else {
      resumo.proprioCentavos += valor;
    }
    if (compra.tipoPagamento === 'cartao') {
      const nome = compra.nomeCartao || 'Cartão';
      resumo.cartoes.set(nome, (resumo.cartoes.get(nome) ?? 0) + valor);
    } else {
      resumo.outrosMeiosCentavos += valor;
    }
  }

  for (const lancamento of obterLancamentosDoMes(estado, mes, incluirNaoCartao)) {
    adicionar(lancamento.valorCentavos, lancamento.compra);
  }

  for (const compra of estado.compras) {
    if (compra.tipoPagamento !== 'cartao' || compra.quantidadeParcelas <= 1) continue;

    const parcelas = distribuirParcelas(compra.valorCentavos, compra.quantidadeParcelas);
    const parcelasPagas = compra.parcelasPagas ?? 0;
    const primeiraParcela = primeiroMesDaFatura(compra.data, compra.diaFechamento);
    const mesesDecorridos = Math.max(0, diferencaMeses(mes, primeiraParcela));
    const primeiraParcelaAberta = Math.min(
      compra.quantidadeParcelas,
      parcelasPagas + mesesDecorridos
    );
    const parcelasAbertas = parcelas.slice(primeiraParcelaAberta);
    const saldoAbertoCentavos = parcelasAbertas.reduce((total, valor) => total + valor, 0);
    if (compra.pessoa) {
      const atual = resumo.saldoParceladoTerceiros.get(compra.pessoa)
        ?? { saldoCentavos: 0, quantidadeParcelas: 0 };
      resumo.saldoParceladoTerceiros.set(compra.pessoa, {
        saldoCentavos: atual.saldoCentavos + saldoAbertoCentavos,
        quantidadeParcelas: atual.quantidadeParcelas + parcelasAbertas.length
      });
    } else {
      resumo.saldoParceladoProprioCentavos += saldoAbertoCentavos;
      resumo.parcelasPropriasRestantes += parcelasAbertas.length;
    }
  }
  return resumo;
}

function codigoCurtoCompra(compra, compras) {
  const id = String(compra.id ?? '').replace(/-/g, '').toLowerCase();
  for (let tamanho = 8; tamanho <= id.length; tamanho += 1) {
    const codigo = id.slice(0, tamanho);
    const correspondencias = compras.filter((item) => (
      String(item.id ?? '').replace(/-/g, '').toLowerCase().startsWith(codigo)
    ));
    if (correspondencias.length === 1) return codigo;
  }
  return id;
}

function formatarFormaPagamento(compra) {
  if (compra.tipoPagamento === 'cartao') {
    return `cartão ${compra.nomeCartao || 'sem nome'}`;
  }
  const nomes = { pix: 'Pix', dinheiro: 'dinheiro', debito: 'débito' };
  return nomes[compra.tipoPagamento] ?? compra.tipoPagamento;
}

function formatarListaLancamentos(estado, mes) {
  const lancamentos = obterLancamentosDoMes(estado, mes, true);
  if (lancamentos.length === 0) return [];

  const linhas = ['Lançamentos detalhados:'];
  for (const lancamento of lancamentos) {
    const { compra, valorCentavos, numeroParcela } = lancamento;
    const parcela = numeroParcela
      ? `, parcela ${numeroParcela}/${compra.quantidadeParcelas}`
      : '';
    const pessoa = compra.pessoa ? `, de ${compra.pessoa}` : '';
    const adicionado = compra.criadaEm
      ? formatarDataHora(compra.criadaEm)
      : 'horário desconhecido';
    const codigo = codigoCurtoCompra(compra, estado.compras);
    linhas.push(
      `- #${codigo} ${compra.descricao || 'Compra'}: ${formatarDinheiro(valorCentavos)} (${formatarFormaPagamento(compra)}${parcela}${pessoa}); data considerada ${formatarData(compra.data)}; adicionado ao Pino ${adicionado}.`
    );
  }
  return linhas;
}

export function formatarResumo(estado, mes, tipoRelatorio) {
  const incluirNaoCartao = tipoRelatorio === 'gastos';
  const resumo = resumirCompras(estado, mes, incluirNaoCartao);
  const nomeMes = mesPorExtenso(mes);
  const linhas = [
    `${tipoRelatorio === 'fatura' ? 'Fatura com fechamento' : 'Gastos no período'} de ${nomeMes}:`,
    `Total: ${formatarDinheiro(resumo.totalCentavos)}`,
    `Seus gastos: ${formatarDinheiro(resumo.proprioCentavos)}`
  ];

  if (resumo.terceiros.size > 0) {
    linhas.push('De outras pessoas:');
    for (const [pessoa, valor] of resumo.terceiros) {
      linhas.push(`- ${pessoa}: ${formatarDinheiro(valor)}`);
    }
  }
  if (resumo.cartoes.size > 0) {
    linhas.push('Por cartão:');
    for (const [cartao, valor] of resumo.cartoes) {
      linhas.push(`- ${cartao}: ${formatarDinheiro(valor)}`);
    }
  }
  if (tipoRelatorio === 'fatura') {
    if (resumo.parcelasPropriasRestantes > 0) {
      linhas.push(
        `Saldo parcelado seu: ${formatarDinheiro(resumo.saldoParceladoProprioCentavos)} em ${resumo.parcelasPropriasRestantes} parcelas restantes.`
      );
    }
    if (resumo.saldoParceladoTerceiros.size > 0) {
      linhas.push('Saldo parcelado de terceiros:');
      for (const [pessoa, saldo] of resumo.saldoParceladoTerceiros) {
        linhas.push(
          `- ${pessoa}: ${formatarDinheiro(saldo.saldoCentavos)} em ${saldo.quantidadeParcelas} parcelas restantes.`
        );
      }
    }
  }
  if (incluirNaoCartao && resumo.outrosMeiosCentavos > 0) {
    linhas.push(`Pix/à vista: ${formatarDinheiro(resumo.outrosMeiosCentavos)}`);
  }
  if (incluirNaoCartao) linhas.push(...formatarListaLancamentos(estado, mes));
  if (resumo.totalCentavos === 0) {
    linhas.push('Não encontrei compras nesse período.');
  }
  return linhas.join('\n');
}

import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.ADMIN_JID = 'admin@s.whatsapp.net';
process.env.CHATS_PERMITIDOS = '';
process.env.PERMITIR_TODOS_CHATS = 'true';
process.env.APENAS_EU = 'false';

const {
  criarArmazenamentoGastos,
  ehMensagemFinanceira,
  processarMensagemFinanceira
} = await import('../src/expenses/index.js');
const { processarComando } = await import('../src/bot/commands.js');

test('pede a forma de pagamento e persiste o gasto localmente', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-gastos-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));

  const arquivo = path.join(diretorio, 'gastos.json');
  let armazenamento = criarArmazenamentoGastos(arquivo);
  const respostaPagamento = await processarMensagemFinanceira(
    'gastei 32,50 no mercado',
    armazenamento,
    '2026-12-10'
  );
  assert.match(respostaPagamento, /Foi no Pix/);
  assert.equal((await armazenamento.obterEstado()).compras.length, 0);

  armazenamento = criarArmazenamentoGastos(arquivo);
  const respostaRegistro = await processarMensagemFinanceira(
    'no Pix',
    armazenamento,
    '2026-12-10'
  );
  assert.match(respostaRegistro, /Anotado/);

  const estado = await armazenamento.obterEstado();
  assert.equal(estado.compras.length, 1);
  assert.equal(estado.compras[0].valorCentavos, 3250);
  assert.equal(estado.compras[0].descricao, 'mercado');
  assert.equal(estado.compras[0].tipoPagamento, 'pix');
});

test('interpreta ponto como separador de milhar em valores brasileiros', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-milhar-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));

  await processarMensagemFinanceira(
    'comprei 1.500 reais no Pix',
    armazenamento,
    '2026-12-10'
  );
  const estado = await armazenamento.obterEstado();
  assert.equal(estado.compras[0].valorCentavos, 150000);
});

test('remove vários gastos de uma vez e não altera nada se algum código não existir', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-remover-varios-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };
  const permissoes = { consultar: async () => null };
  const codigos = ['083a4e5d', '3668db87', 'e417493f'];

  for (const [indice, codigo] of codigos.entries()) {
    await armazenamento.registrarCompra({
      id: `${codigo}-0000-4000-8000-000000000000`,
      descricao: `Compra ${indice + 1}`,
      valorCentavos: 1000 * (indice + 1),
      quantidadeParcelas: 1
    });
  }

  const mensagem = (texto) => ({
    key: { remoteJid: 'admin@s.whatsapp.net', fromMe: false },
    message: { conversation: texto }
  });
  const remover = async (texto) => processarComando(
    socket,
    mensagem(texto),
    permissoes,
    armazenamento
  );

  assert.equal(ehMensagemFinanceira(`remover #${codigos.join(' #')}`), true);
  await remover(`pino remover #${codigos[0]} #deadbeef`);
  assert.match(respostas[0].conteudo.text, /Não removi nenhum gasto/);
  assert.equal((await armazenamento.obterEstado()).compras.length, 3);

  await remover(`pino remover #${codigos.join(' #')}`);
  assert.match(respostas[1].conteudo.text, /Removi 3 gastos/);
  assert.equal((await armazenamento.obterEstado()).compras.length, 0);
});

test('reconhece abastecimento e pede o meio de pagamento antes de salvar', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-abastecimento-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };
  const permissoes = { consultar: async () => null };

  const mensagem = (texto) => ({
    key: { remoteJid: 'admin@s.whatsapp.net', fromMe: false },
    message: { conversation: texto }
  });
  assert.equal(ehMensagemFinanceira('coloquei gasolina hj, foi 63,38'), true);

  await processarComando(
    socket,
    mensagem('pino coloquei gasolina hj, foi 63,38'),
    permissoes,
    armazenamento
  );
  assert.match(respostas[0].conteudo.text, /Foi no Pix/);
  assert.equal((await armazenamento.obterEstado()).compras.length, 0);

  await processarComando(socket, mensagem('pino no Pix'), permissoes, armazenamento);
  await processarMensagemFinanceira(
    'comprei 10 reais no mercado no Pix',
    armazenamento,
    '2026-12-10'
  );
  const gastos = await processarMensagemFinanceira('gastos', armazenamento, '2026-12-10');
  const linhaGasolina = gastos.split('\n').find((linha) => linha.includes('gasolina'));
  assert.match(linhaGasolina, /R\$\s*63,38/);
  assert.match(linhaGasolina, /adicionado ao Pino/);

  const codigo = linhaGasolina.match(/#([a-f\d]{8,32})/i)?.[1];
  assert.ok(codigo);
  assert.equal(ehMensagemFinanceira(`remover ${codigo}`), true);
  await processarComando(
    socket,
    mensagem(`pino remover ${codigo}`),
    permissoes,
    armazenamento
  );

  const estado = await armazenamento.obterEstado();
  assert.equal(estado.compras.length, 1);
  assert.equal(estado.compras[0].valorCentavos, 1000);
  assert.equal(estado.compras[0].descricao, 'mercado');
  assert.match(respostas[2].conteudo.text, /Removi gasolina/);
});

test('registra o formato curto de descrição, valor e pagamento e mostra o lembrete', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-formato-curto-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };
  const permissoes = { consultar: async () => null };
  const mensagem = (texto) => ({
    key: { remoteJid: 'admin@s.whatsapp.net', fromMe: false },
    message: { conversation: texto }
  });

  await processarMensagemFinanceira('meu Nubank fecha dia 15', armazenamento, '2026-12-10');
  assert.equal(ehMensagemFinanceira('comida 15,60 crédito'), true);
  assert.equal(ehMensagemFinanceira('gasolina 70:00 pix'), true);
  await processarComando(
    socket,
    mensagem('pino comida 15,60 crédito'),
    permissoes,
    armazenamento
  );
  assert.match(respostas[0].conteudo.text, /Qual cartão você usou/);
  await processarComando(socket, mensagem('pino no Nubank'), permissoes, armazenamento);
  await processarComando(
    socket,
    mensagem('pino gasolina 70:00 pix'),
    permissoes,
    armazenamento
  );
  await processarComando(
    socket,
    mensagem('pino besteira 70 pix'),
    permissoes,
    armazenamento
  );
  await processarComando(
    socket,
    mensagem('pino ajuda gastos'),
    permissoes,
    armazenamento
  );

  const estado = await armazenamento.obterEstado();
  assert.equal(estado.compras.length, 3);
  assert.deepEqual(
    estado.compras.map(({ descricao, valorCentavos }) => [descricao, valorCentavos]),
    [['comida', 1560], ['gasolina', 7000], ['besteira', 7000]]
  );
  assert.match(respostas[4].conteudo.text, /comida 15,60 Pix/);
  assert.match(respostas[4].conteudo.text, /ajuda gastos/);
});

test('fatura e gastos consultam o mês atual com comandos curtos', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-resumo-gastos-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));
  await processarMensagemFinanceira('meu Nubank fecha dia 15', armazenamento, '2026-12-10');
  await processarMensagemFinanceira('fiz uma compra hoje no Pix de 63,38', armazenamento, '2026-12-10');
  await processarMensagemFinanceira('comprei 14 reais no Nubank', armazenamento, '2026-12-10');
  await processarMensagemFinanceira(
    'minha irmã fez uma compra de 8 reais no Nubank',
    armazenamento,
    '2026-12-10'
  );

  const fatura = await processarMensagemFinanceira('fatura', armazenamento, '2026-12-10');
  const gastos = await processarMensagemFinanceira('gastos', armazenamento, '2026-12-10');

  assert.equal(ehMensagemFinanceira('fatura'), true);
  assert.equal(ehMensagemFinanceira('gastos'), true);
  assert.match(fatura, /Total: R\$\s*22,00/);
  assert.match(fatura, /Seus gastos: R\$\s*14,00/);
  assert.match(fatura, /minha irmã: R\$\s*8,00/);
  assert.match(gastos, /Total: R\$\s*85,38/);
  assert.match(gastos, /Pix\/à vista: R\$\s*63,38/);
});

test('importa parcelas em andamento e reduz saldo e quantidade a cada fatura', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-parcelas-pendentes-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));

  await processarMensagemFinanceira('meu Nubank fecha dia 15', armazenamento, '2026-12-10');
  const registro = await processarMensagemFinanceira(
    'comprei 1.200 em 12x no Nubank, já paguei 3 parcelas',
    armazenamento,
    '2026-12-10'
  );
  const estado = await armazenamento.obterEstado();
  assert.match(registro, /3 parcelas já pagas ficaram de fora; restam 9/);
  assert.equal(estado.compras[0].parcelasPagas, 3);
  assert.equal(estado.compras[0].descricao, 'Compra');

  const faturaDezembro = await processarMensagemFinanceira(
    'fatura dezembro',
    armazenamento,
    '2026-12-10'
  );
  const faturaJaneiro = await processarMensagemFinanceira(
    'fatura janeiro',
    armazenamento,
    '2026-12-10'
  );

  assert.match(faturaDezembro, /Total: R\$\s*100,00/);
  assert.match(faturaDezembro, /Saldo parcelado seu: R\$\s*900,00 em 9 parcelas restantes/);
  assert.match(faturaJaneiro, /Total: R\$\s*100,00/);
  assert.match(faturaJaneiro, /Saldo parcelado seu: R\$\s*800,00 em 8 parcelas restantes/);
});

test('calcula parcelas na fatura de fechamento e separa compra de terceiros', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-fatura-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));

  await processarMensagemFinanceira('meu Nubank fecha dia 4', armazenamento, '2026-12-10');
  await processarMensagemFinanceira('comprei 14 reais no Nubank', armazenamento, '2026-12-10');

  const aguardandoFechamento = await processarMensagemFinanceira(
    'comprei 105 para 5 vezes no Mercado Pago',
    armazenamento,
    '2026-12-10'
  );
  assert.match(aguardandoFechamento, /Ainda não tenho o fechamento/);
  await processarMensagemFinanceira(
    'Mercado Pago fecha dia 4',
    armazenamento,
    '2026-12-10'
  );

  await processarMensagemFinanceira(
    'minha irmã fez uma compra no meu cartão de 500 reais e vai pagar em 12 vezes',
    armazenamento,
    '2026-12-10'
  );
  await processarMensagemFinanceira('no Nubank', armazenamento, '2026-12-10');

  const resumo = await processarMensagemFinanceira(
    'fatura janeiro',
    armazenamento,
    '2026-12-10'
  );
  assert.match(resumo, /Total: R\$\s*76,67/);
  assert.match(resumo, /Seus gastos: R\$\s*35,00/);
  assert.match(resumo, /minha irmã: R\$\s*41,67/);

  const estado = await armazenamento.obterEstado();
  assert.equal(estado.compras.length, 3);
  assert.ok(estado.compras.every((compra) => !compra.aguardando));
  assert.equal(estado.compras[2].pessoa, 'minha irmã');
  assert.ok(estado.compras.every((compra) => compra.descricao === 'Compra'));
});

test('recusa registrar gastos em grupos mesmo se quem envia é o administrador', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-gastos-privados-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));
  const armazenamento = criarArmazenamentoGastos(path.join(diretorio, 'gastos.json'));
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };
  const permissoes = { consultar: async () => null };

  await processarComando(
    socket,
    {
      key: {
        remoteJid: 'grupo@g.us',
        participant: 'admin@s.whatsapp.net',
        fromMe: false
      },
      message: { conversation: 'pino comprei 10 reais no Pix' }
    },
    permissoes,
    armazenamento
  );

  assert.match(respostas[0].conteudo.text, /só funciona na conversa privada/);
  assert.equal((await armazenamento.obterEstado()).compras.length, 0);
});

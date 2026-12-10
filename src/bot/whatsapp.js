import {
  default as makeWASocket,
  DisconnectReason,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import qrcode from 'qrcode-terminal';
import { DIRETORIO_AUTENTICACAO, REGEX_CHAMADA } from '../config.js';
import { processarComando } from './commands.js';
import { extrairTexto, responder } from './messages.js';
import { criarDeduplicadorMensagens } from './message-deduplicator.js';
import { logger } from '../logger.js';

let temporizadorReconexao;
let socketAtual;
let encerrando = false;
let salvamentoCredenciaisPendente = Promise.resolve();
const mensagemJaProcessada = criarDeduplicadorMensagens();

export async function encerrarWhatsApp(sinal) {
  if (encerrando) return;
  encerrando = true;
  clearTimeout(temporizadorReconexao);
  console.log(`Encerrando o bot (${sinal}); preservando a sessão.`);

  socketAtual?.end(new Error(`Encerramento solicitado (${sinal}).`));
  await salvamentoCredenciaisPendente;
}

export async function conectarWhatsApp() {
  if (encerrando) return;

  console.log('Conectando ao WhatsApp...');
  const { version, isLatest } = await fetchLatestBaileysVersion();
  console.log(
    `Versão do WhatsApp Web: ${version.join('.')}${isLatest ? '' : ' (não é a mais recente)'}`
  );
  const { state, saveCreds } = await useMultiFileAuthState(DIRETORIO_AUTENTICACAO);
  const socket = makeWASocket({
    auth: state,
    version,
    logger,
    printQRInTerminal: false
  });
  const inicioSocketEmSegundos = Math.floor(Date.now() / 1000);
  socketAtual = socket;

  socket.ev.on('creds.update', () => {
    salvamentoCredenciaisPendente = saveCreds().catch((erro) => {
      console.error('Falha ao salvar as credenciais do WhatsApp:', erro);
    });
  });
  socket.ev.on('connection.update', ({ connection, lastDisconnect, qr }) => {
    if (qr) {
      console.log('Escaneie este QR Code pelo WhatsApp:');
      qrcode.generate(qr, { small: true });
    }

    if (connection === 'open') {
      console.log('WhatsApp conectado.');
      clearTimeout(temporizadorReconexao);
    }

    if (connection === 'close') {
      if (encerrando) return;

      const erro = lastDisconnect?.error;
      const codigo = erro?.output?.statusCode;
      if (codigo === DisconnectReason.loggedOut) {
        console.error('Sessão encerrada pelo WhatsApp. Apague auth_info e autentique novamente.');
        return;
      }

      console.warn('Conexão perdida; tentando reconectar em 3 segundos.', {
        codigo: codigo ?? 'desconhecido',
        motivo: erro?.message ?? 'sem detalhes'
      });
      clearTimeout(temporizadorReconexao);
      temporizadorReconexao = setTimeout(() => {
        conectarWhatsApp().catch((erro) => {
          console.error('Falha ao reconectar:', erro);
        });
      }, 3000);
    }
  });

  socket.ev.on('messages.upsert', async ({ messages, type }) => {
    if (type !== 'notify' && type !== 'append') {
      const contemChamada = messages.some((mensagem) => {
        const texto = extrairTexto(mensagem.message).trim().toLowerCase();
        return REGEX_CHAMADA.test(texto)
          || /^!s(?:\s|$)/i.test(texto)
          || texto === '!som'
          || texto === '!f';
      });
      if (contemChamada) {
        console.warn(`Comando ignorado: tipo de evento messages.upsert "${type}".`);
      }
      return;
    }

    const mensagensParaProcessar = type === 'append'
      ? messages.filter((msg) => (
        msg.key.fromMe === true
        && Number(msg.messageTimestamp ?? 0) >= inicioSocketEmSegundos - 10
      ))
      : messages;

    for (const msg of mensagensParaProcessar) {
      if (mensagemJaProcessada(msg)) {
        console.warn('Evento duplicado do WhatsApp ignorado.');
        continue;
      }
      try {
        await processarComando(socket, msg);
      } catch (erro) {
        const erroDeLimiteOpenRouter = erro instanceof Error
          && erro.message.includes('OpenRouter não retornou texto (finish_reason: length');
        const erroDoProvedorIa = erro instanceof Error
          && /OpenRouter|Gemini|OPENROUTER_API_KEY|GEMINI_API_KEY/i.test(erro.message);
        if (erroDeLimiteOpenRouter) {
          console.warn('OpenRouter atingiu o limite de geração sem retornar texto; revise OPENROUTER_MODEL se persistir.');
        } else {
          console.error('Erro ao processar mensagem:', erro);
        }
        if (msg.key?.remoteJid) {
          try {
            const mensagemErro = erroDoProvedorIa
              ? 'pino não conseguiu responder agora. Tente novamente mais tarde.'
              : erro instanceof Error
                ? `Não foi possível concluir o comando: ${erro.message}`
                : 'Não foi possível concluir o comando. Consulte o log do bot.';
            await responder(socket, msg, mensagemErro);
          } catch (erroResposta) {
            console.error('Também não foi possível enviar a mensagem de erro:', erroResposta);
          }
        }
      }
    }
  });
}

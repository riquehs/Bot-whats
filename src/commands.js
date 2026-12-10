import {
  ADMIN_JID,
  APENAS_EU,
  CHATS_PERMITIDOS,
  ESTILO_RESENHA,
  GEMINI_API_KEY,
  PERMITIR_TODOS_CHATS,
  PREFIXO,
  REGEX_CHAMADA
} from './config.js';
import { permissoesDeChats } from './chat-permissions.js';
import { consultarIA, transcreverAudio } from './ai.js';
import { downloadMediaMessage } from '@whiskeysockets/baileys';
import { criarFigurinha } from './stickers.js';
import { criarFigurinhaComSom } from './sound-sticker.js';
import { logger } from './logger.js';
import {
  extrairTexto,
  obterAudio,
  obterContexto,
  obterCitacaoComoMensagem,
  responder
} from './messages.js';

const LIMITE_AUDIO_TRANSCRICAO_BYTES = 14 * 1024 * 1024;

function remetenteEhAdministrador(msg) {
  if (!ADMIN_JID || ADMIN_JID.endsWith('@g.us')) return false;

  const jidsRemetente = msg.key.participant
    ? [msg.key.participant, msg.key.participantAlt]
    : [msg.key.remoteJid, msg.key.remoteJidAlt];

  return jidsRemetente.includes(ADMIN_JID);
}

export async function processarComando(socket, msg, armazenamentoPermissoes = permissoesDeChats) {
  const jid = msg.key.remoteJid;
  const texto = extrairTexto(msg.message);
  const requisicaoFigurinha = /^!s(?:\s|$)/i.test(texto.trim());
  const requisicaoFigurinhaComSom = /^!(?:som|f)$/i.test(texto.trim());
  const chamouBot = REGEX_CHAMADA.test(texto);

  if (
    texto.startsWith('🤥')
    || (!chamouBot && !requisicaoFigurinha && !requisicaoFigurinhaComSom)
  ) return;

  const corpo = texto
    .replace(new RegExp(REGEX_CHAMADA.source, 'gi'), ' ')
    .replace(/([,;:!?])\s*[,;:!?]+/g, '$1')
    .replace(/^[\s,;:!?—-]+|[\s,;:!?—-]+$/g, '')
    .trim();
  const comando = corpo.match(/^(\S+)/)?.[1]?.toLowerCase();
  const argumentosComando = corpo.match(/^\S+\s+([\s\S]+)$/)?.[1]?.trim() ?? '';

  if (comando === 'permitir' || comando === 'revogar') {
    if (!ADMIN_JID) {
      console.warn(`Comando "${comando}" ignorado: configure ADMIN_JID no .env.`);
      return;
    }
    if (!remetenteEhAdministrador(msg)) return;
    if (argumentosComando || typeof jid !== 'string' || jid.endsWith('@broadcast')) {
      await responder(
        socket,
        msg,
        `Use ${PREFIXO} ${comando} sem argumentos, dentro do chat que deseja alterar.`
      );
      return;
    }

    const alterado = comando === 'permitir'
      ? await armazenamentoPermissoes.permitir(jid)
      : await armazenamentoPermissoes.revogar(jid);
    const textoResposta = comando === 'permitir'
      ? alterado ? 'Este chat foi permitido.' : 'Este chat já estava permitido.'
      : alterado ? 'A permissão deste chat foi revogada.' : 'Este chat já estava revogado.';
    await responder(socket, msg, textoResposta);
    return;
  }

  const decisaoPersistida = await armazenamentoPermissoes.consultar(jid);
  const chatPermitido = decisaoPersistida !== 'bloqueado'
    && (
      decisaoPersistida === 'permitido'
      || PERMITIR_TODOS_CHATS
      || CHATS_PERMITIDOS.includes(jid)
    );
  console.log('Chamada do bot detectada.', {
    grupo: jid?.endsWith('@g.us') ?? false,
    enviadaPelaPropriaConta: msg.key.fromMe === true,
    chatPermitido
  });
  if (APENAS_EU && msg.key.fromMe !== true) return;
  if (!chatPermitido) {
    const textoSemNome = texto
      .replace(new RegExp(REGEX_CHAMADA.source, 'gi'), ' ')
      .replace(/^[\s,;:!?—-]+|[\s,;:!?—-]+$/g, '')
      .trim()
      .toLowerCase();
    if (textoSemNome === 'id') {
      console.log(`JID do chat não permitido: ${jid}`);
    }
    return;
  }

  const contexto = obterContexto(msg.message);
  const textoCitado = extrairTexto(contexto?.quotedMessage).trim();

  if (requisicaoFigurinha) {
    await criarFigurinha(socket, msg, contexto, texto);
    return;
  }
  if (requisicaoFigurinhaComSom) {
    await criarFigurinhaComSom(socket, msg, contexto);
    return;
  }

  switch (comando) {
    case 'menu':
    case 'ajuda':
      await responder(
        socket,
        msg,
        [
          'Comandos disponíveis:',
          `${PREFIXO} menu ou ${PREFIXO} ajuda — mostra esta lista`,
          `${PREFIXO} id — mostra o JID deste chat`,
          `${PREFIXO} permitir — permite este chat (somente administrador)`,
          `${PREFIXO} revogar — revoga a permissão deste chat (somente administrador)`,
          '!s [link] — transforma imagem/GIF/vídeo curto ou link público do TikTok, Instagram, YouTube e X em figurinha',
          '!som ou !f — transforma vídeo com áudio em figurinha animada com som',
          `${PREFIXO} transcrever — transcreve o áudio citado`,
          `${PREFIXO} resumir — resume a mensagem citada`,
          `${PREFIXO} [pergunta ou pedido] — conversa com a IA`
        ].join('\n')
      );
      break;

    case 'id':
      await responder(socket, msg, `JID deste chat: ${jid}`);
      break;

    case 'transcrever': {
      if (!GEMINI_API_KEY) {
        await responder(
          socket,
          msg,
          'Para transcrever áudio, configure GEMINI_API_KEY no .env. O comando envia o áudio ao Gemini.'
        );
        break;
      }

      const mensagemCitada = obterCitacaoComoMensagem(msg, contexto);
      const audioCitado = obterAudio(mensagemCitada?.message);
      if (!mensagemCitada || !audioCitado) {
        await responder(
          socket,
          msg,
          `Responda a uma mensagem de áudio com ${PREFIXO} transcrever.`
        );
        break;
      }

      const tamanhoAudio = Number(audioCitado.detalhe.fileLength ?? 0);
      if (tamanhoAudio > LIMITE_AUDIO_TRANSCRICAO_BYTES) {
        await responder(socket, msg, 'O áudio precisa ter no máximo 14 MiB para transcrição.');
        break;
      }

      const audio = await downloadMediaMessage(
        mensagemCitada,
        'buffer',
        {},
        { logger, reuploadRequest: socket.updateMediaMessage }
      );
      if (audio.length > LIMITE_AUDIO_TRANSCRICAO_BYTES) {
        await responder(socket, msg, 'O áudio precisa ter no máximo 14 MiB para transcrição.');
        break;
      }

      const transcricao = await transcreverAudio(
        audio,
        audioCitado.detalhe.mimetype
      );
      await responder(socket, msg, `Transcrição:\n${transcricao}`);
      break;
    }

    case 'resumir': {
      if (!textoCitado) {
        await responder(
          socket,
          msg,
          `Responda à mensagem que deseja resumir com ${PREFIXO} resumir.`
        );
        break;
      }

      const resposta = await consultarIA(
        textoCitado,
        `${ESTILO_RESENHA} Resuma em no máximo 4 tópicos curtos, mantendo as informações importantes.`
      );
      const topicos = resposta
        .split('\n')
        .map((linha) => linha.trim())
        .filter(Boolean)
        .slice(0, 4);
      await responder(socket, msg, topicos.join('\n'));
      break;
    }

    default:
      {
        const pergunta = corpo || textoCitado;
        if (!pergunta) {
          await responder(socket, msg, `Uso: ${PREFIXO} [pergunta ou pedido].`);
          break;
        }

        const resposta = await consultarIA(
          pergunta,
          `${ESTILO_RESENHA} Adapte a resposta ao pedido e explique com mais detalhes só se a pessoa pedir.`
        );
        await responder(socket, msg, resposta);
      }
      break;
  }
}

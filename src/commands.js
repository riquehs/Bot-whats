import {
  APENAS_EU,
  CHATS_PERMITIDOS,
  ESTILO_RESENHA,
  PERMITIR_TODOS_CHATS,
  PREFIXO,
  REGEX_CHAMADA
} from './config.js';
import { consultarIA } from './ai.js';
import { criarFigurinha } from './stickers.js';
import { criarFigurinhaComSom } from './sound-sticker.js';
import {
  apagarMemoriaDoUsuario,
  listarNomesMemorizados,
  obterContextoMemoria,
  obterMemoriaDoUsuario,
  salvarMemoriaDoUsuario
} from './memory.js';
import {
  extrairTexto,
  obterContexto,
  responder
} from './messages.js';

async function consultarComMemoria(pergunta, instrucaoSistema, chatJid, usuarioJid) {
  const contextoMemoria = await obterContextoMemoria(chatJid, usuarioJid);
  const instrucaoCompleta = [instrucaoSistema, contextoMemoria].filter(Boolean).join('\n\n');
  return consultarIA(pergunta, instrucaoCompleta);
}

export async function processarComando(socket, msg) {
  const jid = msg.key.remoteJid;
  const texto = extrairTexto(msg.message);
  const textoNormalizado = texto.trim().toLowerCase();
  const requisicaoFigurinha = textoNormalizado === '!s';
  const requisicaoFigurinhaComSom = textoNormalizado === '!som';
  const chamouBot = REGEX_CHAMADA.test(texto);

  if (
    texto.startsWith('🤥')
    || (!chamouBot && !requisicaoFigurinha && !requisicaoFigurinhaComSom)
  ) return;
  const chatPermitido = PERMITIR_TODOS_CHATS || CHATS_PERMITIDOS.includes(jid);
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
  const usuarioJid = msg.key.participant || jid;

  if (requisicaoFigurinha) {
    await criarFigurinha(socket, msg, contexto);
    return;
  }
  if (requisicaoFigurinhaComSom) {
    await criarFigurinhaComSom(socket, msg, contexto);
    return;
  }

  const corpo = texto
    .replace(new RegExp(REGEX_CHAMADA.source, 'gi'), ' ')
    .replace(/([,;:!?])\s*[,;:!?]+/g, '$1')
    .replace(/^[\s,;:!?—-]+|[\s,;:!?—-]+$/g, '')
    .trim();
  const correspondencia = corpo.match(/^(\S+)(?:\s+([\s\S]*))?$/);
  const comando = correspondencia?.[1].toLowerCase();
  const argumento = correspondencia?.[2]?.trim() ?? '';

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
          `${PREFIXO} lembrar [informação sobre você] — salva sua memória neste chat`,
          `${PREFIXO} memória — consulta sua memória salva`,
          `${PREFIXO} esquecer — apaga sua memória neste chat`,
          `${PREFIXO} nomes — lista quem optou por ser lembrado neste chat`,
          '!s — transforma imagem/GIF/vídeo curto em figurinha',
          '!som — transforma vídeo com áudio em figurinha animada com som',
          `${PREFIXO} resumir — resume o texto citado ou informado`,
          `${PREFIXO} [pergunta ou pedido] — conversa com a IA`
        ].join('\n')
      );
      break;

    case 'id':
      await responder(socket, msg, `JID deste chat: ${jid}`);
      break;

    case 'lembrar':
    case 'memorizar': {
      if (!argumento) {
        await responder(
          socket,
          msg,
          `Uso: ${PREFIXO} lembrar [informação sobre você]. Isso salva seu nome do WhatsApp e a informação neste chat.`
        );
        break;
      }

      await salvarMemoriaDoUsuario(jid, usuarioJid, msg.pushName, argumento);
      await responder(
        socket,
        msg,
        `Pronto, vou lembrar disso neste chat. Use ${PREFIXO} memória para consultar ou ${PREFIXO} esquecer para apagar.`
      );
      break;
    }

    case 'memória':
    case 'memoria': {
      const memoria = await obterMemoriaDoUsuario(jid, usuarioJid);
      if (!memoria || (!memoria.name && memoria.facts.length === 0)) {
        await responder(
          socket,
          msg,
          `Ainda não tenho uma memória sua neste chat. Use ${PREFIXO} lembrar [informação sobre você] para salvar.`
        );
        break;
      }

      const linhas = [];
      if (memoria.name) linhas.push(`Seu nome no WhatsApp: ${memoria.name}`);
      if (memoria.facts.length > 0) {
        linhas.push('Informações salvas:', ...memoria.facts.map((fato) => `- ${fato}`));
      }
      await responder(socket, msg, linhas.join('\n'));
      break;
    }

    case 'esquecer':
      {
        const apagou = await apagarMemoriaDoUsuario(jid, usuarioJid);
        await responder(
          socket,
          msg,
          apagou
            ? 'Apaguei sua memória deste chat.'
            : 'Não havia uma memória sua salva neste chat.'
        );
      }
      break;

    case 'nomes': {
      const nomes = await listarNomesMemorizados(jid);
      await responder(
        socket,
        msg,
        nomes.length > 0
          ? `Pessoas que optaram por ser lembradas neste chat: ${nomes.join(', ')}.`
          : `Ainda não há nomes salvos neste chat. Cada pessoa pode usar ${PREFIXO} lembrar [informação sobre você].`
      );
      break;
    }

    case 'resumir': {
      const textoParaResumir = argumento || textoCitado;
      if (!textoParaResumir) {
        await responder(
          socket,
          msg,
          `Uso: responda a uma mensagem com ${PREFIXO} resumir ou use ${PREFIXO} resumir [texto].`
        );
        break;
      }

      const resposta = await consultarComMemoria(
        textoParaResumir,
        `${ESTILO_RESENHA} Resuma em no máximo 4 tópicos curtos, mantendo as informações importantes.`,
        jid,
        usuarioJid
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

        const resposta = await consultarComMemoria(
          pergunta,
          `${ESTILO_RESENHA} Adapte a resposta ao pedido e explique com mais detalhes só se a pessoa pedir.`,
          jid,
          usuarioJid
        );
        await responder(socket, msg, resposta);
      }
      break;
  }
}

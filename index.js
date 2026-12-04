import 'dotenv/config';
import http from 'node:http';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import pino from 'pino';
import qrcode from 'qrcode-terminal';
import { GoogleGenAI } from '@google/genai';
import {
  default as makeWASocket,
  DisconnectReason,
  downloadMediaMessage,
  fetchLatestBaileysVersion,
  useMultiFileAuthState
} from '@whiskeysockets/baileys';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';

// Ajuste estas opções antes de iniciar o bot.
const PREFIXO = 'pino';
const PREFIXO_ESCAPADO = PREFIXO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
const REGEX_CHAMADA = new RegExp(`\\b${PREFIXO_ESCAPADO}\\b`, 'i');
const DIRETORIO_AUTENTICACAO = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  'auth_info'
);
const APENAS_EU = false;
const CHATS_PERMITIDOS = (process.env.CHATS_PERMITIDOS ?? '')
  .split(',')
  .map((jid) => jid.trim())
  .filter(Boolean);
const PERMITIR_TODOS_CHATS = process.env.PERMITIR_TODOS_CHATS?.trim().toLowerCase() === 'true';
const ESTILO_RESENHA = 'Fale em português do Brasil num estilo simples, descontraído e natural, como um robô resenha num grupo de amigos. Use gírias leves só quando couber, sem forçar. Seja direto, normalmente em 1 a 3 frases curtas; evite introduções genéricas, listas e textões, a menos que peçam mais detalhes. Não invente experiências pessoais e evite ofensas pesadas.';

const PORTA = Number(process.env.PORT) || 8000;
const contagensAvisosBaileys = {
  falhasDescriptografia: 0,
  transacoesRevertidas: 0,
  consultasUsyncSemResultado: 0
};
let temporizadorResumoDescriptografia;

function registrarAvisoBaileys(tipo) {
  contagensAvisosBaileys[tipo] += 1;
  if (temporizadorResumoDescriptografia) return;

  console.warn('Baileys: avisos repetidos de sessão/LID serão agrupados por 60 segundos.');
  temporizadorResumoDescriptografia = setTimeout(() => {
    const resumo = Object.entries(contagensAvisosBaileys)
      .filter(([, total]) => total > 0)
      .map(([tipoAviso, total]) => {
        const nomes = {
          falhasDescriptografia: 'falhas de descriptografia',
          transacoesRevertidas: 'transações revertidas',
          consultasUsyncSemResultado: 'consultas USync sem correspondência'
        };
        return `${total} ${nomes[tipoAviso]}`;
      });
    for (const tipoAviso of Object.keys(contagensAvisosBaileys)) {
      contagensAvisosBaileys[tipoAviso] = 0;
    }
    temporizadorResumoDescriptografia = undefined;
    console.warn(`Baileys: resumo dos últimos 60 segundos: ${resumo.join('; ')}.`);
  }, 60_000);
  temporizadorResumoDescriptografia.unref();
}

// libsignal escreve detalhes duplicados diretamente no console; o Baileys registra o erro resumido abaixo.
const consoleErrorOriginal = console.error;
console.error = (...args) => {
  const mensagem = args[0];
  if (
    mensagem === 'Failed to decrypt message with any known session...'
    || (typeof mensagem === 'string' && mensagem.startsWith('Session error:'))
  ) {
    return;
  }
  consoleErrorOriginal.apply(console, args);
};

const consoleInfoOriginal = console.info;
console.info = (...args) => {
  if (args[0] === 'Closing session') return;
  consoleInfoOriginal.apply(console, args);
};

const logger = pino({
  level: 'warn',
  hooks: {
    logMethod(args, method, level) {
      if (level === 50 && args[1] === 'failed to decrypt message') {
        registrarAvisoBaileys('falhasDescriptografia');
        return;
      }
      if (level === 50 && args[1] === 'transaction failed, rolling back') {
        registrarAvisoBaileys('transacoesRevertidas');
        return;
      }
      if (level === 40 && args[0] === 'USync fetch yielded no results for pending PNs') {
        registrarAvisoBaileys('consultasUsyncSemResultado');
        return;
      }
      method.apply(this, args);
    }
  }
});
const geminiApiKey = process.env.GEMINI_API_KEY?.trim();
const openRouterApiKey = process.env.OPENROUTER_API_KEY?.trim();
const openRouterModel = process.env.OPENROUTER_MODEL?.trim()
  || 'google/gemma-4-26b-a4b-it:free';
const gemini = geminiApiKey
  ? new GoogleGenAI({ apiKey: geminiApiKey })
  : null;

// Endpoint simples de saúde para plataformas que verificam se o serviço está ativo.
const servidor = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Bot Online');
});

servidor.listen(PORTA, '0.0.0.0', () => {
  console.log(`Servidor HTTP ativo na porta ${PORTA}.`);
});

servidor.on('error', (erro) => {
  console.error('Falha ao iniciar o servidor HTTP:', erro);
});

function desempacotarMensagem(mensagem = {}) {
  let conteudo = mensagem;
  const wrappers = [
    'ephemeralMessage',
    'viewOnceMessage',
    'viewOnceMessageV2',
    'viewOnceMessageV2Extension',
    'documentWithCaptionMessage'
  ];

  while (conteudo && typeof conteudo === 'object') {
    const wrapper = wrappers.find((chave) => conteudo[chave]?.message);
    if (!wrapper) break;
    conteudo = conteudo[wrapper].message;
  }

  return conteudo ?? {};
}

function extrairTexto(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  return conteudo.conversation
    ?? conteudo.extendedTextMessage?.text
    ?? conteudo.imageMessage?.caption
    ?? conteudo.videoMessage?.caption
    ?? conteudo.documentMessage?.caption
    ?? '';
}

function obterContexto(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  return Object.values(conteudo).find(
    (item) => item && typeof item === 'object' && item.contextInfo
  )?.contextInfo;
}

function obterMidia(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  if (conteudo.imageMessage) {
    return { conteudo: mensagem, tipo: 'image', detalhe: conteudo.imageMessage };
  }
  if (conteudo.videoMessage) {
    return { conteudo: mensagem, tipo: 'video', detalhe: conteudo.videoMessage };
  }
  return null;
}

function obterCitacaoComoMensagem(msg, contexto) {
  if (!contexto?.quotedMessage || !contexto.stanzaId) return null;

  return {
    key: {
      remoteJid: msg.key.remoteJid,
      id: contexto.stanzaId,
      participant: contexto.participant
    },
    message: contexto.quotedMessage
  };
}

async function responder(socket, msg, texto) {
  await socket.sendMessage(
    msg.key.remoteJid,
    { text: `🤥 ${texto}` },
    { quoted: msg }
  );
}

function erroApiTemporario(erro) {
  const codigo = erro?.status ?? erro?.code ?? erro?.error?.code;
  if ([429, 502, 503, 504].includes(Number(codigo))) return true;

  const mensagem = erro instanceof Error ? erro.message : String(erro);
  return /"code"\s*:\s*(429|502|503|504)|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(mensagem);
}

function extrairTextoOpenRouter(conteudo) {
  if (typeof conteudo === 'string') return conteudo.trim();
  if (Array.isArray(conteudo)) {
    return conteudo
      .map((parte) => (
        typeof parte === 'string'
          ? parte
          : typeof parte?.text === 'string'
            ? parte.text
            : ''
      ))
      .join('')
      .trim();
  }
  if (conteudo && typeof conteudo === 'object' && typeof conteudo.text === 'string') {
    return conteudo.text.trim();
  }
  return '';
}

async function consultarGemini(pergunta, instrucaoSistema) {
  if (!gemini) {
    throw new Error('GEMINI_API_KEY não está configurada no arquivo .env.');
  }

  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await gemini.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: pergunta,
        config: { systemInstruction: instrucaoSistema, maxOutputTokens: 220 }
      });

      return resposta.text?.trim() || 'Não consegui gerar uma resposta desta vez.';
    } catch (erro) {
      if (!erroApiTemporario(erro)) throw erro;
      if (tentativa === 3) {
        throw new Error(
          'O Gemini continua indisponível após 3 tentativas. Aguarde alguns minutos e tente novamente.',
          { cause: erro }
        );
      }

      const esperaMs = tentativa * 1500;
      console.warn(`Gemini temporariamente indisponível; nova tentativa em ${esperaMs} ms.`);
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
    }
  }

  throw new Error('Não foi possível obter uma resposta do Gemini.');
}

async function consultarOpenRouter(pergunta, instrucaoSistema) {
  if (!openRouterApiKey) {
    throw new Error('OPENROUTER_API_KEY não está configurada no arquivo .env.');
  }

  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${openRouterApiKey}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'http://localhost:8000',
          'X-Title': 'Bot WhatsApp Baileys'
        },
        body: JSON.stringify({
          model: openRouterModel,
          max_tokens: 2048,
          messages: [
            { role: 'system', content: instrucaoSistema },
            { role: 'user', content: pergunta }
          ]
        })
      });
      const dados = await resposta.json();

      if (!resposta.ok) {
        const erro = new Error(
          dados?.error?.message || `A API respondeu HTTP ${resposta.status}.`
        );
        erro.status = resposta.status;
        throw erro;
      }

      const escolha = dados?.choices?.[0];
      const mensagem = escolha?.message;
      const texto = extrairTextoOpenRouter(mensagem?.content)
        || (typeof mensagem?.refusal === 'string' ? mensagem.refusal.trim() : '');
      if (!texto) {
        const finalizacao = escolha?.finish_reason ?? 'não informada';
        throw new Error(
          `OpenRouter não retornou texto (finish_reason: ${finalizacao}; modelo: ${dados?.model ?? openRouterModel}).`
        );
      }
      return texto;
    } catch (erro) {
      if (!erroApiTemporario(erro)) throw erro;
      if (tentativa === 3) {
        const status = erro?.status ? `HTTP ${erro.status}: ` : '';
        const detalhe = erro instanceof Error ? erro.message : String(erro);
        throw new Error(
          `OpenRouter falhou após 3 tentativas. ${status}${detalhe}`,
          { cause: erro }
        );
      }

      const esperaMs = tentativa * 1500;
      console.warn(`OpenRouter temporariamente indisponível; nova tentativa em ${esperaMs} ms.`);
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
    }
  }

  throw new Error('Não foi possível obter uma resposta do OpenRouter.');
}

async function consultarIA(pergunta, instrucaoSistema) {
  if (openRouterApiKey) {
    return consultarOpenRouter(pergunta, instrucaoSistema);
  }
  return consultarGemini(pergunta, instrucaoSistema);
}

async function criarFigurinha(socket, msg, contexto) {
  const mensagemCitata = obterCitacaoComoMensagem(msg, contexto);
  const midiaCitada = obterMidia(mensagemCitata?.message);
  const midiaAtual = obterMidia(msg.message);
  const midia = midiaCitada ? mensagemCitata : midiaAtual ? msg : null;
  const detalhesMidia = midiaCitada ?? midiaAtual;

  if (!midia || !detalhesMidia) {
    await responder(
      socket,
      msg,
      'Envie uma imagem/GIF/vídeo curto com !s na legenda ou responda à mídia com !s.'
    );
    return;
  }

  if (
    detalhesMidia.tipo === 'video'
    && Number(detalhesMidia.detalhe.seconds) > 10
  ) {
    await responder(socket, msg, 'O vídeo precisa ter no máximo 10 segundos.');
    return;
  }

  const buffer = await downloadMediaMessage(
    midia,
    'buffer',
    {},
    { logger, reuploadRequest: socket.updateMediaMessage }
  );
  const figurinha = new Sticker(buffer, {
    pack: 'Pinoquio',
    author: 'Reliquia',
    type: StickerTypes.FULL,
    quality: 60
  });

  await socket.sendMessage(
    msg.key.remoteJid,
    await figurinha.toMessage(),
    { quoted: msg }
  );
}

async function processarComando(socket, msg) {
  const jid = msg.key.remoteJid;
  const texto = extrairTexto(msg.message);
  const textoNormalizado = texto.trim().toLowerCase();
  const requisicaoFigurinha = textoNormalizado === '!s';
  const chamouBot = REGEX_CHAMADA.test(texto);

  // Ignora mensagens comuns e respostas do bot, inclusive se a conta for a própria.
  if (texto.startsWith('🤥') || (!chamouBot && !requisicaoFigurinha)) return;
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

  if (requisicaoFigurinha) {
    await criarFigurinha(socket, msg, contexto);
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
          '!s — transforma imagem/GIF/vídeo curto em figurinha',
          `${PREFIXO} resumir — resume o texto citado ou informado`,
          `${PREFIXO} [pergunta ou pedido] — conversa com a IA`
        ].join('\n')
      );
      break;

    case 'id':
      await responder(socket, msg, `JID deste chat: ${jid}`);
      break;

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

      const resposta = await consultarIA(
        textoParaResumir,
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

let temporizadorReconexao;
let socketAtual;
let encerrando = false;
let salvamentoCredenciaisPendente = Promise.resolve();

async function encerrarAplicacao(sinal) {
  if (encerrando) return;
  encerrando = true;
  clearTimeout(temporizadorReconexao);
  console.log(`Encerrando o bot (${sinal}); preservando a sessão.`);

  servidor.close();
  socketAtual?.end(new Error(`Encerramento solicitado (${sinal}).`));
  await salvamentoCredenciaisPendente;
}

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.once(sinal, () => {
    encerrarAplicacao(sinal).catch((erro) => {
      console.error('Falha ao encerrar o bot corretamente:', erro);
      process.exitCode = 1;
    });
  });
}

async function conectarWhatsApp() {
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
          || texto === '!s';
      });
      if (contemChamada) {
        console.warn(`Comando ignorado: tipo de evento messages.upsert "${type}".`);
      }
      return;
    }

    // `append` pode incluir histórico; evita reexecutar comandos antigos ao iniciar.
    const mensagensParaProcessar = type === 'append'
      ? messages.filter((msg) => (
        msg.key.fromMe === true
        && Number(msg.messageTimestamp ?? 0) >= inicioSocketEmSegundos - 10
      ))
      : messages;

    for (const msg of mensagensParaProcessar) {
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
            await responder(
              socket,
              msg,
              mensagemErro
            );
          } catch (erroResposta) {
            console.error('Também não foi possível enviar a mensagem de erro:', erroResposta);
          }
        }
      }
    }
  });
}

conectarWhatsApp().catch((erro) => {
  console.error('Não foi possível iniciar a conexão do WhatsApp:', erro);
});

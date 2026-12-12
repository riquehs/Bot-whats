import assert from 'node:assert/strict';
import test from 'node:test';
import { obterAudio } from '../src/bot/messages.js';

test('reconhece mensagens de voz diretas e dentro de ephemeral', () => {
  const voz = { audioMessage: { mimetype: 'audio/ogg; codecs=opus' } };
  assert.equal(obterAudio(voz).detalhe.mimetype, 'audio/ogg; codecs=opus');
  assert.equal(
    obterAudio({ ephemeralMessage: { message: voz } }).detalhe.mimetype,
    'audio/ogg; codecs=opus'
  );
});

test('reconhece documentos de áudio e ignora documentos que não são áudio', () => {
  const documentoAudio = { documentMessage: { mimetype: 'audio/mpeg' } };
  const documentoOutro = { documentMessage: { mimetype: 'application/pdf' } };
  assert.equal(obterAudio(documentoAudio).detalhe.mimetype, 'audio/mpeg');
  assert.equal(obterAudio(documentoOutro), null);
});

test('pino ts orienta responder a uma mensagem de áudio', async () => {
  process.env.PERMITIR_TODOS_CHATS = 'true';
  process.env.APENAS_EU = 'false';
  process.env.GEMINI_API_KEY = 'test-key';
  process.env.OPENROUTER_API_KEY = 'test-openrouter-key';
  const { processarComando } = await import('../src/bot/commands.js');
  const { PREFIXO } = await import('../src/config.js');
  const enviadas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => enviadas.push({ jid, conteudo })
  };

  await processarComando(socket, {
    key: { remoteJid: 'teste@s.whatsapp.net', fromMe: false },
    message: { conversation: `${PREFIXO} ts` }
  });

  assert.match(enviadas[0].conteudo.text, /Responda a uma mensagem de áudio/);
});

test('exige pino para continuar e usa o histórico da conversa', async () => {
  const { processarComando } = await import('../src/bot/commands.js');
  const requisicoes = [];
  const fetchOriginal = globalThis.fetch;
  globalThis.fetch = async (_url, opcoes) => {
    requisicoes.push(JSON.parse(opcoes.body));
    return new Response(JSON.stringify({
      choices: [{ message: { content: 'Resposta que cria contexto' } }]
    }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  };
  const socket = { sendMessage: async () => {} };
  const jid = 'continuidade@s.whatsapp.net';

  try {
    await processarComando(socket, {
      key: { remoteJid: jid, fromMe: false },
      message: { conversation: 'pino explica a fotossíntese' }
    });
    await processarComando(socket, {
      key: { remoteJid: jid, fromMe: false },
      message: {
        extendedTextMessage: {
          text: 'e como isso funciona?',
          contextInfo: {
            stanzaId: 'resposta-do-bot',
            quotedMessage: { conversation: '🤥 Resposta que cria contexto' }
          }
        }
      }
    });
    await processarComando(socket, {
      key: { remoteJid: jid, fromMe: false },
      message: {
        extendedTextMessage: {
          text: 'pino e como isso funciona?',
          contextInfo: {
            stanzaId: 'resposta-do-bot',
            quotedMessage: { conversation: '🤥 Resposta que cria contexto' }
          }
        }
      }
    });
  } finally {
    globalThis.fetch = fetchOriginal;
  }

  assert.equal(requisicoes.length, 2);
  assert.deepEqual(requisicoes[1].messages.slice(1), [
    { role: 'user', content: 'explica a fotossíntese' },
    { role: 'assistant', content: 'Resposta que cria contexto' },
    { role: 'user', content: 'e como isso funciona' }
  ]);
});

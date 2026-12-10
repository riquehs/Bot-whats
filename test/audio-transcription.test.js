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

test('pino transcrever orienta responder a uma mensagem de áudio', async () => {
  process.env.PERMITIR_TODOS_CHATS = 'true';
  process.env.APENAS_EU = 'false';
  process.env.GEMINI_API_KEY = 'test-key';
  const { processarComando } = await import('../src/bot/commands.js');
  const { PREFIXO } = await import('../src/config.js');
  const enviadas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => enviadas.push({ jid, conteudo })
  };

  await processarComando(socket, {
    key: { remoteJid: 'teste@s.whatsapp.net', fromMe: false },
    message: { conversation: `${PREFIXO} transcrever` }
  });

  assert.match(enviadas[0].conteudo.text, /Responda a uma mensagem de áudio/);
});

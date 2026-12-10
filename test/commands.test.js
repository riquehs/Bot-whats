import assert from 'node:assert/strict';
import test from 'node:test';

test('!f é um atalho para !som', async () => {
  process.env.PERMITIR_TODOS_CHATS = 'true';
  process.env.APENAS_EU = 'false';
  const { processarComando } = await import('../src/bot/commands.js');
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };

  for (const comando of ['!som', '!f']) {
    await processarComando(socket, {
      key: { remoteJid: 'teste@s.whatsapp.net', fromMe: false },
      message: { conversation: comando }
    });
  }

  assert.equal(respostas.length, 2);
  assert.equal(respostas[0].conteudo.text, respostas[1].conteudo.text);
  assert.match(respostas[0].conteudo.text, /!som ou !f/);
});

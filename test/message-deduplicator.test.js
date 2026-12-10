import assert from 'node:assert/strict';
import test from 'node:test';
import { criarDeduplicadorMensagens } from '../src/bot/message-deduplicator.js';

test('processa a mesma mensagem uma vez, mesmo que chegue por eventos diferentes', () => {
  let instante = 1000;
  const mensagemJaProcessada = criarDeduplicadorMensagens(() => instante);
  const mensagem = {
    key: { remoteJid: 'chat@s.whatsapp.net', id: 'id-1' }
  };

  assert.equal(mensagemJaProcessada(mensagem), false);
  assert.equal(mensagemJaProcessada({ ...mensagem }), true);
  assert.equal(
    mensagemJaProcessada({
      key: { remoteJid: 'chat@s.whatsapp.net', id: 'id-2' }
    }),
    false
  );

  instante += 2 * 60 * 1000;
  assert.equal(mensagemJaProcessada(mensagem), false);
});

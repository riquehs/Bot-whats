import assert from 'node:assert/strict';
import test from 'node:test';
import {
  obterHistoricoConversa,
  registrarTrocaConversa
} from '../src/bot/conversation-context.js';

test('mantém contexto separado por chat e limita o histórico às últimas oito trocas', () => {
  for (let indice = 0; indice < 9; indice += 1) {
    registrarTrocaConversa('grupo-a@g.us', `pergunta ${indice}`, `resposta ${indice}`, indice);
  }
  registrarTrocaConversa('grupo-b@g.us', 'pergunta isolada', 'resposta isolada', 5);

  const historicoA = obterHistoricoConversa('grupo-a@g.us', 6);
  assert.equal(historicoA.length, 16);
  assert.equal(historicoA[0].content, 'pergunta 1');
  assert.equal(historicoA.at(-1).content, 'resposta 8');
  assert.equal(obterHistoricoConversa('grupo-b@g.us', 6)[0].content, 'pergunta isolada');
});

test('descarta histórico inativo e limita o tamanho das mensagens armazenadas', () => {
  const jid = 'inativo@s.whatsapp.net';
  registrarTrocaConversa(jid, 'x'.repeat(1500), 'resposta', 0);

  assert.equal(obterHistoricoConversa(jid, 1)[0].content.length, 1000);
  assert.deepEqual(obterHistoricoConversa(jid, 60 * 60 * 1000), []);
});

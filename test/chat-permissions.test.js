import assert from 'node:assert/strict';
import { mkdtemp, rm } from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';

process.env.ADMIN_JID = 'admin@s.whatsapp.net';
process.env.CHATS_PERMITIDOS = '';
process.env.PERMITIR_TODOS_CHATS = 'false';

const { criarArmazenamentoPermissoes } = await import('../src/bot/chat-permissions.js');
const { processarComando } = await import('../src/bot/commands.js');

test('permissões de chat persistem e revogações prevalecem', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-permissoes-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));

  const arquivo = path.join(diretorio, 'permissoes-chats.json');
  const permissoes = criarArmazenamentoPermissoes(arquivo);
  const jid = '123-456@g.us';

  assert.equal(await permissoes.consultar(jid), null);
  assert.equal(await permissoes.permitir(jid), true);
  assert.equal(await permissoes.consultar(jid), 'permitido');

  const recarregadas = criarArmazenamentoPermissoes(arquivo);
  assert.equal(await recarregadas.consultar(jid), 'permitido');
  assert.equal(await recarregadas.revogar(jid), true);
  assert.equal(await permissoes.consultar(jid), 'bloqueado');
  assert.equal(await permissoes.permitir(jid), true);
  assert.equal(await permissoes.consultar(jid), 'permitido');
});

test('somente o JID administrador pode permitir ou revogar o chat atual', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-comandos-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));

  const permissoes = criarArmazenamentoPermissoes(
    path.join(diretorio, 'permissoes-chats.json')
  );
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };
  const jidChat = '123-456@g.us';
  const mensagem = (remetente, texto) => ({
    key: { remoteJid: jidChat, participant: remetente },
    message: { conversation: texto }
  });

  await processarComando(socket, mensagem('outro@s.whatsapp.net', 'pino permitir'), permissoes);
  assert.equal(await permissoes.consultar(jidChat), null);
  assert.equal(respostas.length, 0);

  await processarComando(socket, mensagem('admin@s.whatsapp.net', 'pino permitir'), permissoes);
  assert.equal(await permissoes.consultar(jidChat), 'permitido');
  assert.match(respostas.at(-1).conteudo.text, /foi permitido/);

  await processarComando(socket, mensagem('admin@s.whatsapp.net', 'pino revogar'), permissoes);
  assert.equal(await permissoes.consultar(jidChat), 'bloqueado');
  assert.match(respostas.at(-1).conteudo.text, /revogada/);
});

test('o administrador pode permitir um chat privado enviando o comando pela própria conta', async (t) => {
  const diretorio = await mkdtemp(path.join(os.tmpdir(), 'pinobot-comandos-'));
  t.after(() => rm(diretorio, { recursive: true, force: true }));

  const permissoes = criarArmazenamentoPermissoes(
    path.join(diretorio, 'permissoes-chats.json')
  );
  const respostas = [];
  const socket = {
    sendMessage: async (jid, conteudo) => respostas.push({ jid, conteudo })
  };
  const jidChat = 'contato@s.whatsapp.net';
  const mensagem = {
    key: { remoteJid: jidChat, fromMe: true },
    message: { conversation: 'pino permitir' }
  };

  await processarComando(socket, mensagem, permissoes);

  assert.equal(await permissoes.consultar(jidChat), 'permitido');
  assert.match(respostas[0].conteudo.text, /foi permitido/);
});

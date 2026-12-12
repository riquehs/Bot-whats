const LIMITE_MENSAGENS = 16;
const LIMITE_CARACTERES = 1000;
const LIMITE_CHATS = 500;
const TEMPO_EXPIRACAO_MS = 60 * 60 * 1000;

const conversas = new Map();

function limparExpiradas(agora) {
  for (const [jid, conversa] of conversas) {
    if (agora - conversa.atualizadaEm >= TEMPO_EXPIRACAO_MS) {
      conversas.delete(jid);
    }
  }
}

export function obterHistoricoConversa(jid, agora = Date.now()) {
  if (typeof jid !== 'string' || !jid) return [];

  limparExpiradas(agora);
  return conversas.get(jid)?.mensagens.map((mensagem) => ({ ...mensagem })) ?? [];
}

export function registrarTrocaConversa(jid, pergunta, resposta, agora = Date.now()) {
  if (typeof jid !== 'string' || !jid) return;

  limparExpiradas(agora);
  const mensagens = conversas.get(jid)?.mensagens ?? [];
  mensagens.push(
    { role: 'user', content: pergunta.slice(0, LIMITE_CARACTERES) },
    { role: 'assistant', content: resposta.slice(0, LIMITE_CARACTERES) }
  );
  conversas.delete(jid);
  conversas.set(jid, {
    mensagens: mensagens.slice(-LIMITE_MENSAGENS),
    atualizadaEm: agora
  });

  while (conversas.size > LIMITE_CHATS) {
    conversas.delete(conversas.keys().next().value);
  }
}

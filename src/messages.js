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

export function extrairTexto(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  return conteudo.conversation
    ?? conteudo.extendedTextMessage?.text
    ?? conteudo.imageMessage?.caption
    ?? conteudo.videoMessage?.caption
    ?? conteudo.documentMessage?.caption
    ?? '';
}

export function obterContexto(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  return Object.values(conteudo).find(
    (item) => item && typeof item === 'object' && item.contextInfo
  )?.contextInfo;
}

export function obterMidia(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  if (conteudo.imageMessage) {
    return { conteudo: mensagem, tipo: 'image', detalhe: conteudo.imageMessage };
  }
  if (conteudo.videoMessage) {
    return { conteudo: mensagem, tipo: 'video', detalhe: conteudo.videoMessage };
  }
  return null;
}

export function obterAudio(mensagem = {}) {
  const conteudo = desempacotarMensagem(mensagem);
  if (conteudo.audioMessage) {
    return { conteudo: mensagem, detalhe: conteudo.audioMessage };
  }

  const documento = conteudo.documentMessage;
  if (typeof documento?.mimetype === 'string' && documento.mimetype.startsWith('audio/')) {
    return { conteudo: mensagem, detalhe: documento };
  }

  return null;
}

export function obterCitacaoComoMensagem(msg, contexto) {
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

export async function responder(socket, msg, texto) {
  await socket.sendMessage(
    msg.key.remoteJid,
    { text: `🤥 ${texto}` },
    { quoted: msg }
  );
}

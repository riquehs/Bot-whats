const TEMPO_DEDUPLICACAO_MS = 2 * 60 * 1000;
const LIMITE_IDS_MEMORIA = 5000;

export function criarDeduplicadorMensagens(agora = () => Date.now()) {
  const mensagensRecentes = new Map();

  return function mensagemJaProcessada(mensagem) {
    const jid = mensagem.key?.remoteJid;
    const id = mensagem.key?.id;
    if (typeof jid !== 'string' || typeof id !== 'string' || !id) return false;

    const instante = agora();
    for (const [chave, processadaEm] of mensagensRecentes) {
      if (instante - processadaEm < TEMPO_DEDUPLICACAO_MS) break;
      mensagensRecentes.delete(chave);
    }

    const chave = `${jid}:${mensagem.key?.participant ?? ''}:${id}`;
    const processadaEm = mensagensRecentes.get(chave);
    if (
      processadaEm !== undefined
      && instante - processadaEm < TEMPO_DEDUPLICACAO_MS
    ) {
      return true;
    }

    mensagensRecentes.set(chave, instante);
    while (mensagensRecentes.size > LIMITE_IDS_MEMORIA) {
      const primeiraChave = mensagensRecentes.keys().next().value;
      mensagensRecentes.delete(primeiraChave);
    }
    return false;
  };
}

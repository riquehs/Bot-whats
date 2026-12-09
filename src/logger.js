import pino from 'pino';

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

export const logger = pino({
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

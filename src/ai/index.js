import {
  INSTRUCAO_IDENTIDADE,
  OPENROUTER_API_KEY
} from '../config.js';
import { consultarGemini, transcreverAudio } from './gemini.js';
import { consultarOpenRouter } from './openrouter.js';

export { transcreverAudio };

export async function consultarIA(pergunta, instrucaoSistema, historico = []) {
  const instrucaoCompleta = `${instrucaoSistema}\n\n${INSTRUCAO_IDENTIDADE}`;
  if (OPENROUTER_API_KEY) {
    return consultarOpenRouter(pergunta, instrucaoCompleta, historico);
  }
  return consultarGemini(pergunta, instrucaoCompleta, historico);
}

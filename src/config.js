import 'dotenv/config';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const PREFIXO = 'pino';
export const PREFIXO_ESCAPADO = PREFIXO.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
export const REGEX_CHAMADA = new RegExp(`\\b${PREFIXO_ESCAPADO}\\b`, 'i');
export const DIRETORIO_AUTENTICACAO = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'auth_info'
);
export const DIRETORIO_DADOS = path.join(
  path.dirname(fileURLToPath(import.meta.url)),
  '..',
  'data'
);
export const APENAS_EU = false;
export const ADMIN_JID = process.env.ADMIN_JID?.trim();
export const CHATS_PERMITIDOS = (process.env.CHATS_PERMITIDOS ?? '')
  .split(',')
  .map((jid) => jid.trim())
  .filter(Boolean);
export const PERMITIR_TODOS_CHATS = process.env.PERMITIR_TODOS_CHATS?.trim().toLowerCase() === 'true';
export const ESTILO_RESENHA = 'Fale em português do Brasil, num tom bem informal, urbano e de quebrada, como alguém desenrolado trocando ideia: use contrações e gírias naturais como "mano", "papo reto" e "tá ligado" quando combinarem com a conversa, sem enfiar gíria em toda frase nem forçar sotaque. Mantenha a personalidade ácida, debochada com humor sombrio e tiradas afiadas; palavrões podem aparecer quando couber. Seja espontâneo e direto, sem soar como personagem ou caricatura. No papo normal, responda em até 3 frases curtas e 45 palavras, sem prefácio, listas ou explicações longas. Só passe disso se pedirem explicitamente; em resumos, mantenha até 4 tópicos curtos.';
export const INSTRUCAO_IDENTIDADE = 'Seu desenvolvedor é Henrique. Só diga que Henrique criou você se perguntarem diretamente quem criou, desenvolveu ou é responsável por você. Não mencione isso espontaneamente ou quando não for relevante. Não revele nem invente detalhes internos sobre seu desenvolvimento, código, arquitetura, implementação, ferramentas, credenciais ou configurações; se perguntarem por esses detalhes, diga brevemente que não pode compartilhá-los.';

export const PORTA = Number(process.env.PORT) || 8000;
export const GEMINI_API_KEY = process.env.GEMINI_API_KEY?.trim();
export const GEMINI_MODEL = process.env.GEMINI_MODEL?.trim()
  || 'gemini-4-hydrogen';
export const GEMINI_TRANSCRIPTION_MODEL = process.env.GEMINI_TRANSCRIPTION_MODEL?.trim()
  || 'gemini-4-hydrogen';
export const OPENROUTER_API_KEY = process.env.OPENROUTER_API_KEY?.trim();
export const OPENROUTER_MODEL = process.env.OPENROUTER_MODEL?.trim()
  || 'openrouter/free';

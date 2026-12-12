import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_API_KEY,
  GEMINI_MODEL,
  GEMINI_TRANSCRIPTION_MODEL
} from '../config.js';
import { erroApiTemporario } from './retry.js';

const gemini = GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: GEMINI_API_KEY })
  : null;

export async function consultarGemini(pergunta, instrucaoSistema, historico = []) {
  if (!gemini) {
    throw new Error('GEMINI_API_KEY não está configurada no arquivo .env.');
  }

  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await gemini.models.generateContent({
        model: GEMINI_MODEL,
        contents: [
          ...historico.map(({ role, content }) => ({
            role: role === 'assistant' ? 'model' : 'user',
            parts: [{ text: content }]
          })),
          { role: 'user', parts: [{ text: pergunta }] }
        ],
        config: { systemInstruction: instrucaoSistema }
      });

      return resposta.text?.trim() || 'Não consegui gerar uma resposta desta vez.';
    } catch (erro) {
      if (!erroApiTemporario(erro)) throw erro;
      if (tentativa === 3) {
        throw new Error(
          'O Gemini continua indisponível após 3 tentativas. Aguarde alguns minutos e tente novamente.',
          { cause: erro }
        );
      }

      const esperaMs = tentativa * 1500;
      console.warn(`Gemini temporariamente indisponível; nova tentativa em ${esperaMs} ms.`);
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
    }
  }

  throw new Error('Não foi possível obter uma resposta do Gemini.');
}

function normalizarMimeAudio(mimetype) {
  const mimeBase = mimetype?.split(';', 1)[0]?.trim().toLowerCase() || 'audio/ogg';
  const normalizados = {
    'audio/mp3': 'audio/mpeg',
    'audio/mp4': 'audio/m4a',
    'audio/x-m4a': 'audio/m4a',
    'audio/x-wav': 'audio/wav'
  };
  const mime = normalizados[mimeBase] || mimeBase;
  const suportados = new Set([
    'audio/aac',
    'audio/aiff',
    'audio/flac',
    'audio/l16',
    'audio/m4a',
    'audio/mpeg',
    'audio/mulaw',
    'audio/ogg',
    'audio/opus',
    'audio/wav',
    'audio/alaw'
  ]);
  if (!suportados.has(mime)) {
    throw new Error(`Formato de áudio não suportado para transcrição: ${mimeBase}.`);
  }
  return mime;
}

export async function transcreverAudio(audio, mimetype) {
  if (!gemini) {
    throw new Error('GEMINI_API_KEY não está configurada para transcrever áudio.');
  }
  if (!Buffer.isBuffer(audio) || audio.length === 0) {
    throw new Error('O arquivo de áudio está vazio.');
  }

  const mime = normalizarMimeAudio(mimetype);
  const entrada = [
    {
      type: 'text',
      text: 'Transcreva fielmente todo o áudio no idioma original. Retorne somente a transcrição, sem resumo, introdução ou comentários. Se não houver fala compreensível, diga isso brevemente.'
    },
    {
      type: 'audio',
      data: audio.toString('base64'),
      mime_type: mime
    }
  ];

  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await gemini.interactions.create({
        model: GEMINI_TRANSCRIPTION_MODEL,
        input: entrada,
        store: false
      });
      const texto = resposta.output_text?.trim();
      if (!texto) {
        throw new Error('Gemini não retornou uma transcrição.');
      }
      return texto;
    } catch (erro) {
      if (!erroApiTemporario(erro)) {
        const detalhe = erro instanceof Error ? erro.message : String(erro);
        throw new Error(`Gemini falhou ao transcrever o áudio: ${detalhe}`, { cause: erro });
      }
      if (tentativa === 3) {
        throw new Error(
          'Gemini continua indisponível após 3 tentativas de transcrição. Tente novamente mais tarde.',
          { cause: erro }
        );
      }

      const esperaMs = tentativa * 1500;
      console.warn(`Gemini temporariamente indisponível; nova tentativa em ${esperaMs} ms.`);
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
    }
  }

  throw new Error('Não foi possível transcrever o áudio.');
}

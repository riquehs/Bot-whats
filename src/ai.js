import { GoogleGenAI } from '@google/genai';
import {
  GEMINI_API_KEY,
  INSTRUCAO_IDENTIDADE,
  OPENROUTER_API_KEY,
  OPENROUTER_MODEL
} from './config.js';

const gemini = GEMINI_API_KEY
  ? new GoogleGenAI({ apiKey: GEMINI_API_KEY })
  : null;

function erroApiTemporario(erro) {
  const codigo = erro?.status ?? erro?.code ?? erro?.error?.code;
  if ([429, 502, 503, 504].includes(Number(codigo))) return true;

  const mensagem = erro instanceof Error ? erro.message : String(erro);
  return /"code"\s*:\s*(429|502|503|504)|UNAVAILABLE|RESOURCE_EXHAUSTED/i.test(mensagem);
}

function extrairTextoOpenRouter(conteudo) {
  if (typeof conteudo === 'string') return conteudo.trim();
  if (Array.isArray(conteudo)) {
    return conteudo
      .map((parte) => (
        typeof parte === 'string'
          ? parte
          : typeof parte?.text === 'string'
            ? parte.text
            : ''
      ))
      .join('')
      .trim();
  }
  if (conteudo && typeof conteudo === 'object' && typeof conteudo.text === 'string') {
    return conteudo.text.trim();
  }
  return '';
}

async function consultarGemini(pergunta, instrucaoSistema) {
  if (!gemini) {
    throw new Error('GEMINI_API_KEY não está configurada no arquivo .env.');
  }

  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await gemini.models.generateContent({
        model: 'gemini-3.8-flash',
        contents: pergunta,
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

async function consultarOpenRouter(pergunta, instrucaoSistema) {
  if (!OPENROUTER_API_KEY) {
    throw new Error('OPENROUTER_API_KEY não está configurada no arquivo .env.');
  }

  for (let tentativa = 1; tentativa <= 3; tentativa += 1) {
    try {
      const resposta = await fetch('https://openrouter.ai/api/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OPENROUTER_API_KEY}`,
          'Content-Type': 'application/json',
          'HTTP-Referer': 'http://localhost:8000',
          'X-Title': 'Bot WhatsApp Baileys'
        },
        body: JSON.stringify({
          model: OPENROUTER_MODEL,
          messages: [
            { role: 'system', content: instrucaoSistema },
            { role: 'user', content: pergunta }
          ]
        })
      });
      const dados = await resposta.json();

      if (!resposta.ok) {
        const erro = new Error(
          dados?.error?.message || `A API respondeu HTTP ${resposta.status}.`
        );
        erro.status = resposta.status;
        throw erro;
      }

      const escolha = dados?.choices?.[0];
      const mensagem = escolha?.message;
      const texto = extrairTextoOpenRouter(mensagem?.content)
        || (typeof mensagem?.refusal === 'string' ? mensagem.refusal.trim() : '');
      if (!texto) {
        const finalizacao = escolha?.finish_reason ?? 'não informada';
        throw new Error(
          `OpenRouter não retornou texto (finish_reason: ${finalizacao}; modelo: ${dados?.model ?? OPENROUTER_MODEL}).`
        );
      }
      return texto;
    } catch (erro) {
      if (!erroApiTemporario(erro)) throw erro;
      if (tentativa === 3) {
        const status = erro?.status ? `HTTP ${erro.status}: ` : '';
        const detalhe = erro instanceof Error ? erro.message : String(erro);
        throw new Error(
          `OpenRouter falhou após 3 tentativas. ${status}${detalhe}`,
          { cause: erro }
        );
      }

      const esperaMs = tentativa * 1500;
      console.warn(`OpenRouter temporariamente indisponível; nova tentativa em ${esperaMs} ms.`);
      await new Promise((resolve) => setTimeout(resolve, esperaMs));
    }
  }

  throw new Error('Não foi possível obter uma resposta do OpenRouter.');
}

export async function consultarIA(pergunta, instrucaoSistema) {
  const instrucaoCompleta = `${instrucaoSistema}\n\n${INSTRUCAO_IDENTIDADE}`;
  if (OPENROUTER_API_KEY) {
    return consultarOpenRouter(pergunta, instrucaoCompleta);
  }
  return consultarGemini(pergunta, instrucaoCompleta);
}

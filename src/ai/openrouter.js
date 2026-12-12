import {
  OPENROUTER_API_KEY,
  OPENROUTER_MODEL
} from '../config.js';
import { erroApiTemporario } from './retry.js';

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

export async function consultarOpenRouter(pergunta, instrucaoSistema, historico = []) {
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
            ...historico,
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
      console.log('OpenRouter respondeu.', {
        modelo: dados?.model ?? OPENROUTER_MODEL,
        mensagensDeContexto: historico.length
      });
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

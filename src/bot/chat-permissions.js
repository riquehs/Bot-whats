import { mkdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DIRETORIO_DADOS } from '../config.js';

const ARQUIVO_PERMISSOES = path.join(DIRETORIO_DADOS, 'permissoes-chats.json');

function validarPermissoes(valor) {
  if (!valor || typeof valor !== 'object' || Array.isArray(valor)) {
    throw new Error('O arquivo de permissões de chats precisa conter um objeto JSON.');
  }

  for (const chave of ['permitidos', 'bloqueados']) {
    if (!Array.isArray(valor[chave]) || valor[chave].some((jid) => typeof jid !== 'string')) {
      throw new Error(`A lista "${chave}" no arquivo de permissões de chats é inválida.`);
    }
  }

  return {
    permitidos: [...new Set(valor.permitidos)],
    bloqueados: [...new Set(valor.bloqueados)]
  };
}

async function lerPermissoes(arquivo) {
  let conteudo;
  try {
    conteudo = await readFile(arquivo, 'utf8');
  } catch (erro) {
    if (erro?.code === 'ENOENT') {
      return { permitidos: [], bloqueados: [] };
    }
    throw erro;
  }

  return validarPermissoes(JSON.parse(conteudo));
}

async function gravarPermissoes(arquivo, permissoes) {
  await mkdir(path.dirname(arquivo), { recursive: true });
  await writeFile(arquivo, `${JSON.stringify(permissoes, null, 2)}\n`, {
    encoding: 'utf8',
    mode: 0o600
  });
}

export function criarArmazenamentoPermissoes(arquivo = ARQUIVO_PERMISSOES) {
  return {
    async consultar(jid) {
      const permissoes = await lerPermissoes(arquivo);
      if (permissoes.bloqueados.includes(jid)) return 'bloqueado';
      if (permissoes.permitidos.includes(jid)) return 'permitido';
      return null;
    },

    async permitir(jid) {
      const permissoes = await lerPermissoes(arquivo);
      const jaPermitido = permissoes.permitidos.includes(jid)
        && !permissoes.bloqueados.includes(jid);
      if (jaPermitido) return false;

      permissoes.permitidos = [...new Set([...permissoes.permitidos, jid])];
      permissoes.bloqueados = permissoes.bloqueados.filter((item) => item !== jid);
      await gravarPermissoes(arquivo, permissoes);
      return true;
    },

    async revogar(jid) {
      const permissoes = await lerPermissoes(arquivo);
      const jaBloqueado = permissoes.bloqueados.includes(jid)
        && !permissoes.permitidos.includes(jid);
      if (jaBloqueado) return false;

      permissoes.permitidos = permissoes.permitidos.filter((item) => item !== jid);
      permissoes.bloqueados = [...new Set([...permissoes.bloqueados, jid])];
      await gravarPermissoes(arquivo, permissoes);
      return true;
    }
  };
}

export const permissoesDeChats = criarArmazenamentoPermissoes();

import { randomUUID } from 'node:crypto';
import { mkdir, readFile, rename, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { DIRETORIO_DADOS } from '../config.js';
import { normalizarNome } from './utils.js';

const ARQUIVO_GASTOS = path.join(DIRETORIO_DADOS, 'gastos.json');

function estadoVazio() {
  return { versao: 1, cartoes: [], compras: [], pendente: null };
}

function validarEstado(estado) {
  if (
    !estado
    || typeof estado !== 'object'
    || Array.isArray(estado)
    || !Array.isArray(estado.cartoes)
    || !Array.isArray(estado.compras)
    || !(estado.pendente === null || typeof estado.pendente === 'object')
  ) {
    throw new Error('O arquivo de gastos está inválido; os dados não foram alterados.');
  }
  return estado;
}

export function criarArmazenamentoGastos(arquivo = ARQUIVO_GASTOS) {
  let fila = Promise.resolve();

  function serializar(operacao) {
    const resultado = fila.then(operacao);
    fila = resultado.then(() => undefined, () => undefined);
    return resultado;
  }

  async function lerEstado() {
    let conteudo;
    try {
      conteudo = await readFile(arquivo, 'utf8');
    } catch (erro) {
      if (erro?.code === 'ENOENT') return estadoVazio();
      throw erro;
    }
    return validarEstado(JSON.parse(conteudo));
  }

  async function gravarEstado(estado) {
    await mkdir(path.dirname(arquivo), { recursive: true });
    const temporario = `${arquivo}.${process.pid}.${randomUUID()}.tmp`;
    await writeFile(temporario, `${JSON.stringify(estado, null, 2)}\n`, {
      encoding: 'utf8',
      mode: 0o600
    });
    await rename(temporario, arquivo);
  }

  async function alterarEstado(operacao) {
    return serializar(async () => {
      const estado = await lerEstado();
      const resultado = await operacao(estado);
      await gravarEstado(estado);
      return resultado;
    });
  }

  return {
    obterEstado() {
      return serializar(lerEstado);
    },

    configurarCartao(nome, diaFechamento) {
      return alterarEstado((estado) => {
        const chave = normalizarNome(nome);
        let cartao = estado.cartoes.find((item) => item.chave === chave);
        if (!cartao) {
          cartao = { chave, nome: nome.trim(), diaFechamento };
          estado.cartoes.push(cartao);
        } else {
          cartao.nome = nome.trim();
          cartao.diaFechamento = diaFechamento;
        }
        return { ...cartao };
      });
    },

    definirPendente(pendente) {
      return alterarEstado((estado) => {
        estado.pendente = pendente;
      });
    },

    registrarCompra(compra) {
      return alterarEstado((estado) => {
        const registrada = { id: randomUUID(), criadaEm: new Date().toISOString(), ...compra };
        estado.compras.push(registrada);
        estado.pendente = null;
        return { ...registrada };
      });
    },

    desfazerUltimaCompra() {
      return alterarEstado((estado) => {
        const removida = estado.compras.pop() ?? null;
        return removida ? { ...removida } : null;
      });
    },

    removerCompraPorId(id) {
      return alterarEstado((estado) => {
        const indice = estado.compras.findIndex((compra) => compra.id === id);
        if (indice < 0) return null;
        const [removida] = estado.compras.splice(indice, 1);
        return { ...removida };
      });
    },

    removerComprasPorIds(ids) {
      return alterarEstado((estado) => {
        const idsUnicos = new Set(ids);
        const removidas = estado.compras.filter((compra) => idsUnicos.has(compra.id));
        if (removidas.length !== idsUnicos.size) return null;
        estado.compras = estado.compras.filter((compra) => !idsUnicos.has(compra.id));
        return removidas.map((compra) => ({ ...compra }));
      });
    }
  };
}

export const armazenamentoGastos = criarArmazenamentoGastos();

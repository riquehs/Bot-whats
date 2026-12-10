import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import {
  downloadMediaMessage,
  generateWAMessageFromContent,
  getMediaKeys,
  prepareWAMessageMedia,
  proto
} from '@whiskeysockets/baileys';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { logger } from './logger.js';
import { prepararVideoFigurinha } from './sticker-resize.js';
import {
  obterCitacaoComoMensagem,
  obterMidia,
  responder
} from './messages.js';

const DURACAO_MAXIMA_SEGUNDOS = 10;
const TAMANHO_BLOCO_SIDECAR = 64 * 1024;
const MARCADOR_FIGURINHA_COM_SOM = Symbol.for('pino.sound-sticker.wrapper');

class ErroFfmpeg extends Error {
  constructor(codigo, stderr) {
    super(`FFmpeg terminou com código ${codigo}: ${stderr.trim() || 'sem detalhes'}`);
    this.name = 'ErroFfmpeg';
    this.stderr = stderr;
  }
}

function executarFfmpeg(argumentos) {
  return new Promise((resolve, reject) => {
    const processo = spawn(ffmpegPath || 'ffmpeg', argumentos, {
      windowsHide: true,
      stdio: ['ignore', 'ignore', 'pipe']
    });
    let stderr = '';

    processo.stderr.setEncoding('utf8');
    processo.stderr.on('data', (trecho) => {
      stderr += trecho;
      if (stderr.length > 16_000) stderr = stderr.slice(-16_000);
    });
    processo.once('error', reject);
    processo.once('close', (codigo) => {
      if (codigo === 0) {
        resolve();
      } else {
        reject(new ErroFfmpeg(codigo, stderr));
      }
    });
  });
}

async function extrairAudioOpus(video, duracaoSegundos) {
  const diretorioTemporario = await mkdtemp(join(tmpdir(), 'pino-som-'));
  const caminhoVideo = join(diretorioTemporario, 'entrada');
  const caminhoAudio = join(diretorioTemporario, 'audio.ogg');

  try {
    await writeFile(caminhoVideo, video);
    await executarFfmpeg([
      '-hide_banner',
      '-loglevel', 'error',
      '-nostdin',
      '-y',
      '-i', caminhoVideo,
      '-t', String(duracaoSegundos),
      '-map', '0:a:0?',
      '-vn',
      '-sn',
      '-dn',
      '-ac', '1',
      '-ar', '48000',
      '-c:a', 'libopus',
      '-b:a', '64k',
      '-application', 'audio',
      '-map_metadata', '-1',
      '-f', 'ogg',
      caminhoAudio
    ]);

    const audio = await readFile(caminhoAudio);
    return audio.length > 0 ? audio : null;
  } catch (erro) {
    if (
      erro instanceof ErroFfmpeg
      && /does not contain any stream|matches no streams|stream map .* matches no streams/i.test(erro.stderr)
    ) {
      return null;
    }
    throw erro;
  } finally {
    await rm(diretorioTemporario, { recursive: true, force: true });
  }
}

function codificarVarint(valor) {
  const bytes = [];
  do {
    let byte = valor % 128;
    valor = Math.floor(valor / 128);
    if (valor) byte |= 0x80;
    bytes.push(byte);
  } while (valor);
  return Buffer.from(bytes);
}

function campoLengthDelimited(numeroCampo, conteudo) {
  return Buffer.concat([
    codificarVarint(numeroCampo * 8 + 2),
    codificarVarint(conteudo.length),
    conteudo
  ]);
}

export function montarEnvelopeFigurinhaSonora(figurinha, audio) {
  const figurinhaComAudio = Buffer.concat([
    proto.Message.StickerMessage.encode(figurinha).finish(),
    campoLengthDelimited(26, proto.Message.AudioMessage.encode(audio).finish())
  ]);
  const mensagemInterna = campoLengthDelimited(26, figurinhaComAudio);
  return campoLengthDelimited(1, mensagemInterna);
}

let encoderFigurinhaSonoraInstalado = false;

export function instalarEncoderFigurinhaSonora() {
  if (encoderFigurinhaSonoraInstalado) return;

  const encoderOriginal = proto.Message.encode;
  proto.Message.encode = function encode(mensagem, writer) {
    const envelope = mensagem?.[MARCADOR_FIGURINHA_COM_SOM];
    if (!envelope) return encoderOriginal.call(proto.Message, mensagem, writer);

    const mensagemSemFigurinha = { ...mensagem };
    delete mensagemSemFigurinha.stickerMessage;
    const resultado = encoderOriginal.call(proto.Message, mensagemSemFigurinha, writer);
    resultado.uint32(134 * 8 + 2).bytes(envelope);
    return resultado;
  };
  encoderFigurinhaSonoraInstalado = true;
}

async function criarSidecarAudio(audio, mediaKey, fileEncSha256) {
  const { iv, cipherKey, macKey } = await getMediaKeys(Buffer.from(mediaKey), 'audio');
  if (!iv || !cipherKey || !macKey) {
    throw new Error('Não foi possível derivar as chaves do áudio da figurinha.');
  }

  const cifrador = createCipheriv('aes-256-cbc', cipherKey, iv);
  const audioCifrado = Buffer.concat([cifrador.update(audio), cifrador.final()]);
  const mac = createHmac('sha256', macKey)
    .update(iv)
    .update(audioCifrado)
    .digest()
    .subarray(0, 10);
  const hashCifrado = createHash('sha256')
    .update(audioCifrado)
    .update(mac)
    .digest();
  const hashEsperado = Buffer.from(fileEncSha256);

  if (
    hashCifrado.length !== hashEsperado.length
    || !timingSafeEqual(hashCifrado, hashEsperado)
  ) {
    throw new Error('O áudio cifrado não corresponde ao arquivo enviado ao WhatsApp.');
  }

  const partes = [];
  for (let inicio = 0; inicio < audioCifrado.length; inicio += TAMANHO_BLOCO_SIDECAR) {
    const anterior = inicio === 0
      ? iv
      : audioCifrado.subarray(inicio - 16, inicio);
    const bloco = audioCifrado.subarray(inicio, inicio + TAMANHO_BLOCO_SIDECAR);
    partes.push(
      createHmac('sha256', macKey)
        .update(anterior)
        .update(bloco)
        .digest()
        .subarray(0, 10)
    );
  }
  return Buffer.concat(partes);
}

async function prepararAudio(socket, audio, duracaoSegundos) {
  const preparado = await prepareWAMessageMedia(
    {
      audio,
      mimetype: 'audio/ogg; codecs=opus',
      seconds: duracaoSegundos
    },
    {
      upload: socket.waUploadToServer,
      mediaUploadTimeoutMs: 60_000
    }
  );
  const mensagemAudio = preparado.audioMessage;
  if (!mensagemAudio?.mediaKey || !mensagemAudio.fileEncSha256) {
    throw new Error('Não foi possível preparar o áudio da figurinha.');
  }

  mensagemAudio.streamingSidecar = await criarSidecarAudio(
    audio,
    mensagemAudio.mediaKey,
    mensagemAudio.fileEncSha256
  );
  return mensagemAudio;
}

export async function enviarFigurinhaSonora(socket, jid, {
  sticker,
  audio,
  duracaoSegundos,
  citado
}) {
  if (!socket.user?.id) throw new Error('O WhatsApp ainda não está autenticado.');

  const [preparado, mensagemAudio] = await Promise.all([
    prepareWAMessageMedia(
      {
        sticker,
        isAnimated: true,
        width: 512,
        height: 512
      },
      {
        upload: socket.waUploadToServer,
        mediaUploadTimeoutMs: 60_000
      }
    ),
    prepararAudio(socket, audio, duracaoSegundos)
  ]);

  if (!preparado.stickerMessage) {
    throw new Error('Não foi possível preparar a animação da figurinha.');
  }
  mensagemAudio.seconds = duracaoSegundos;

  const mensagem = generateWAMessageFromContent(jid, preparado, {
    userJid: socket.user.id,
    quoted: citado
  });
  const conteudo = mensagem.message;
  if (!conteudo?.stickerMessage || !mensagem.key.id) {
    throw new Error('Não foi possível montar a figurinha sonora.');
  }

  conteudo.stickerMessage.isAnimated = true;
  Object.defineProperty(conteudo, MARCADOR_FIGURINHA_COM_SOM, {
    value: montarEnvelopeFigurinhaSonora(conteudo.stickerMessage, mensagemAudio),
    enumerable: true
  });
  instalarEncoderFigurinhaSonora();
  await socket.relayMessage(jid, conteudo, { messageId: mensagem.key.id });
}

export async function converterVideoParaFigurinhaSonora(video, duracaoSegundos) {
  const audio = await extrairAudioOpus(video, duracaoSegundos);
  if (!audio) return null;

  const videoPreparado = await prepararVideoFigurinha(video, duracaoSegundos);
  const figurinha = await new Sticker(videoPreparado, {
    pack: 'Pinoquio',
    author: 'Reliquia',
    type: StickerTypes.DEFAULT,
    quality: 90,
    maxDuration: duracaoSegundos,
    maxSize: 1_000_000
  }).toMessage();

  if (!figurinha.isAnimated) {
    throw new Error('O vídeo não foi convertido em uma figurinha animada.');
  }
  return { sticker: figurinha.sticker, audio };
}

export async function criarFigurinhaComSom(socket, msg, contexto) {
  const mensagemCitata = obterCitacaoComoMensagem(msg, contexto);
  const midiaCitada = obterMidia(mensagemCitata?.message);
  const midiaAtual = obterMidia(msg.message);
  const midia = midiaCitada ? mensagemCitata : midiaAtual ? msg : null;
  const detalhesMidia = midiaCitada ?? midiaAtual;

  if (!midia || !detalhesMidia || detalhesMidia.tipo !== 'video') {
    await responder(
      socket,
      msg,
      'Envie um vídeo com áudio usando !som ou !f na legenda ou responda ao vídeo com um desses comandos.'
    );
    return;
  }

  const duracaoInformada = Number(detalhesMidia.detalhe.seconds);
  if (duracaoInformada > DURACAO_MAXIMA_SEGUNDOS) {
    await responder(
      socket,
      msg,
      `Para figurinha com som, o vídeo precisa ter no máximo ${DURACAO_MAXIMA_SEGUNDOS} segundos.`
    );
    return;
  }
  const duracaoSegundos = Number.isFinite(duracaoInformada) && duracaoInformada > 0
    ? Math.max(1, Math.ceil(duracaoInformada))
    : DURACAO_MAXIMA_SEGUNDOS;

  const video = await downloadMediaMessage(
    midia,
    'buffer',
    {},
    { logger, reuploadRequest: socket.updateMediaMessage }
  );
  const midias = await converterVideoParaFigurinhaSonora(video, duracaoSegundos);
  if (!midias) {
    await responder(socket, msg, 'Esse vídeo não tem áudio para colocar na figurinha.');
    return;
  }

  await enviarFigurinhaSonora(socket, msg.key.remoteJid, {
    sticker: midias.sticker,
    audio: midias.audio,
    duracaoSegundos,
    citado: msg
  });
}

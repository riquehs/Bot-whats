import { createCipheriv, createHash, createHmac, timingSafeEqual } from 'node:crypto';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';
import { getMediaKeys, prepareWAMessageMedia } from '@whiskeysockets/baileys';

const TAMANHO_BLOCO_SIDECAR = 64 * 1024;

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

export async function extrairAudioOpus(video, duracaoSegundos) {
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

export async function prepararAudio(socket, audio, duracaoSegundos) {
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

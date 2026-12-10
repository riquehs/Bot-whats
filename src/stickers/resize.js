import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawn } from 'node:child_process';
import ffmpegPath from 'ffmpeg-static';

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
        reject(new Error(`FFmpeg não conseguiu redimensionar a figurinha: ${stderr.trim() || `código ${codigo}`}`));
      }
    });
  });
}

export async function prepararImagemFigurinha(buffer) {
  return converter(buffer, 'saida.png', (entrada, saida) => [
    '-hide_banner',
    '-loglevel', 'error',
    '-nostdin',
    '-y',
    '-i', entrada,
    '-map', '0:v:0',
    '-frames:v', '1',
    '-vf', 'scale=512:512:flags=lanczos',
    '-an',
    '-c:v', 'png',
    '-f', 'image2',
    saida
  ]);
}

export async function prepararVideoFigurinha(buffer, duracaoMaxima) {
  return converter(buffer, 'saida.mp4', (entrada, saida) => [
    '-hide_banner',
    '-loglevel', 'error',
    '-nostdin',
    '-y',
    '-i', entrada,
    '-map', '0:v:0',
    '-vf', 'scale=512:512:flags=lanczos',
    '-an',
    '-sn',
    '-dn',
    '-t', String(duracaoMaxima),
    '-c:v', 'libx264',
    '-preset', 'veryfast',
    '-crf', '18',
    '-pix_fmt', 'yuv420p',
    '-movflags', '+faststart',
    '-f', 'mp4',
    saida
  ]);
}

async function converter(buffer, nomeSaida, criarArgumentos) {
  const diretorioTemporario = await mkdtemp(join(tmpdir(), 'pino-sticker-resize-'));
  const caminhoEntrada = join(diretorioTemporario, 'entrada');
  const caminhoSaida = join(diretorioTemporario, nomeSaida);

  try {
    await writeFile(caminhoEntrada, buffer);
    await executarFfmpeg(criarArgumentos(caminhoEntrada, caminhoSaida));
    return await readFile(caminhoSaida);
  } finally {
    await rm(diretorioTemporario, { recursive: true, force: true });
  }
}

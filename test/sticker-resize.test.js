import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import ffmpegPath from 'ffmpeg-static';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import {
  prepararImagemFigurinha,
  prepararVideoFigurinha
} from '../src/stickers/resize.js';

function dimensoesWebp(buffer) {
  assert.equal(buffer.toString('ascii', 0, 4), 'RIFF');
  assert.equal(buffer.toString('ascii', 8, 12), 'WEBP');
  assert.equal(buffer.toString('ascii', 12, 16), 'VP8X');
  return {
    largura: buffer.readUIntLE(24, 3) + 1,
    altura: buffer.readUIntLE(27, 3) + 1
  };
}

async function gerarVideo(largura, altura) {
  const diretorio = await mkdtemp(join(tmpdir(), 'pino-resize-teste-'));
  const caminho = join(diretorio, 'teste.mp4');
  try {
    const resultado = spawnSync(
      ffmpegPath || 'ffmpeg',
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', `testsrc=size=${largura}x${altura}:rate=15`,
        '-t', '1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        caminho
      ],
      { windowsHide: true }
    );
    assert.equal(resultado.status, 0, resultado.stderr.toString());
    return await readFile(caminho);
  } finally {
    await rm(diretorio, { recursive: true, force: true });
  }
}

test('preenche imagem em retrato até 512×512', async () => {
  const imagem = spawnSync(
    ffmpegPath || 'ffmpeg',
    [
      '-hide_banner', '-loglevel', 'error',
      '-f', 'lavfi', '-i', 'testsrc=size=320x480',
      '-frames:v', '1',
      '-f', 'image2pipe', '-vcodec', 'png',
      'pipe:1'
    ],
    { windowsHide: true }
  );
  assert.equal(imagem.status, 0, imagem.stderr.toString());

  const preparado = await prepararImagemFigurinha(imagem.stdout);
  assert.equal(preparado.toString('ascii', 1, 4), 'PNG');
  assert.equal(preparado.readUInt32BE(16), 512);
  assert.equal(preparado.readUInt32BE(20), 512);
  const figurinha = await new Sticker(preparado, {
    type: StickerTypes.DEFAULT,
    quality: 90
  }).toMessage();

  assert.deepEqual(dimensoesWebp(figurinha.sticker), {
    largura: 512,
    altura: 512
  });
});

test('preenche vídeo menor até 512×512', async () => {
  const video = await gerarVideo(320, 240);
  const preparado = await prepararVideoFigurinha(video, 1);
  const figurinha = await new Sticker(preparado, {
    type: StickerTypes.DEFAULT,
    quality: 90
  }).toMessage();

  assert.deepEqual(dimensoesWebp(figurinha.sticker), {
    largura: 512,
    altura: 512
  });
});

test('redimensiona vídeo maior para 512×512', async () => {
  const video = await gerarVideo(640, 480);
  const preparado = await prepararVideoFigurinha(video, 1);
  const figurinha = await new Sticker(preparado, {
    type: StickerTypes.DEFAULT,
    quality: 90
  }).toMessage();

  assert.deepEqual(dimensoesWebp(figurinha.sticker), {
    largura: 512,
    altura: 512
  });
});

import assert from 'node:assert/strict';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';
import test from 'node:test';
import ffmpegPath from 'ffmpeg-static';
import { proto } from '@whiskeysockets/baileys';
import {
  converterVideoParaFigurinhaSonora,
  enviarFigurinhaSonora,
  instalarEncoderFigurinhaSonora,
  montarEnvelopeFigurinhaSonora
} from '../src/stickers/sound/index.js';

function lerVarint(bytes, estado) {
  let valor = 0;
  let deslocamento = 0;
  let byte;
  do {
    byte = bytes[estado.posicao];
    estado.posicao += 1;
    valor += (byte & 0x7f) * (2 ** deslocamento);
    deslocamento += 7;
  } while (byte & 0x80);
  return valor;
}

function lerCampo(bytes, campoProcurado) {
  const estado = { posicao: 0 };
  while (estado.posicao < bytes.length) {
    const tag = lerVarint(bytes, estado);
    const campo = Math.floor(tag / 8);
    const tipo = tag % 8;
    if (tipo === 0) {
      const valor = lerVarint(bytes, estado);
      if (campo === campoProcurado) return valor;
    } else if (tipo === 2) {
      const tamanho = lerVarint(bytes, estado);
      const valor = bytes.subarray(estado.posicao, estado.posicao + tamanho);
      estado.posicao += tamanho;
      if (campo === campoProcurado) return valor;
    } else if (tipo === 1) {
      estado.posicao += 8;
    } else if (tipo === 5) {
      estado.posicao += 4;
    } else {
      throw new Error(`Tipo protobuf não esperado: ${tipo}`);
    }
  }
  return null;
}

function lerDuracoesDosQuadrosWebp(bytes) {
  const duracoes = [];
  for (let offset = 12; offset + 8 <= bytes.length;) {
    const nome = bytes.toString('ascii', offset, offset + 4);
    const tamanho = bytes.readUInt32LE(offset + 4);
    const inicio = offset + 8;
    if (nome === 'ANMF' && tamanho >= 16) {
      duracoes.push(bytes.readUIntLE(inicio + 12, 3));
    }
    offset = inicio + tamanho + (tamanho % 2);
  }
  return duracoes;
}

test('encapsula sticker e áudio no campo sonoro sem alterar mensagens comuns', () => {
  const mensagemComum = { conversation: 'teste' };
  const bytesComunsAntes = proto.Message.encode(mensagemComum).finish();
  instalarEncoderFigurinhaSonora();
  const bytesComunsDepois = proto.Message.encode(mensagemComum).finish();
  assert.deepEqual(bytesComunsDepois, bytesComunsAntes);

  const envelope = montarEnvelopeFigurinhaSonora(
    { isAnimated: true },
    { seconds: 5 }
  );
  const mensagemInterna = lerCampo(envelope, 1);
  const stickerEAudio = lerCampo(mensagemInterna, 26);
  const figurinha = proto.Message.StickerMessage.decode(stickerEAudio);
  const audio = proto.Message.AudioMessage.decode(lerCampo(stickerEAudio, 26));

  assert.equal(figurinha.isAnimated, true);
  assert.equal(audio.seconds, 5);

  const conteudo = proto.Message.create({ stickerMessage: { isAnimated: true } });
  Object.defineProperty(conteudo, Symbol.for('pino.sound-sticker.wrapper'), {
    value: envelope,
    enumerable: true
  });
  const mensagemCodificada = proto.Message.encode(conteudo).finish();
  assert.deepEqual(lerCampo(mensagemCodificada, 134), envelope);
  assert.equal(proto.Message.decode(mensagemCodificada).stickerMessage, null);
});

test('converte vídeo com áudio em WebP animado e Ogg/Opus', async () => {
  const diretorio = await mkdtemp(join(tmpdir(), 'pino-som-teste-'));
  const caminhoVideo = join(diretorio, 'teste.mp4');

  try {
    const resultado = spawnSync(
      ffmpegPath || 'ffmpeg',
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=15',
        '-f', 'lavfi', '-i', 'sine=frequency=880:sample_rate=48000',
        '-t', '2',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        '-c:a', 'aac', '-movflags', '+faststart',
        caminhoVideo
      ],
      { encoding: 'utf8', windowsHide: true }
    );
    assert.equal(resultado.status, 0, resultado.stderr);

    const video = await readFile(caminhoVideo);
    const midias = await converterVideoParaFigurinhaSonora(video, 2);

    assert.ok(midias);
    assert.equal(midias.sticker.toString('ascii', 0, 4), 'RIFF');
    assert.equal(midias.sticker.toString('ascii', 8, 12), 'WEBP');
    assert.equal(midias.sticker.toString('ascii', 12, 16), 'VP8X');
    assert.equal(midias.sticker.readUIntLE(24, 3) + 1, 512);
    assert.equal(midias.sticker.readUIntLE(27, 3) + 1, 512);
    assert.ok(midias.sticker.includes(Buffer.from('ANMF')));
    const duracoesDosQuadros = lerDuracoesDosQuadrosWebp(midias.sticker);
    assert.ok(duracoesDosQuadros.length > 1);
    assert.ok(duracoesDosQuadros.every((duracao) => duracao > 0));
    const duracaoAnimacaoMs = duracoesDosQuadros
      .reduce((total, duracao) => total + duracao, 0);
    assert.ok(duracaoAnimacaoMs >= 1800 && duracaoAnimacaoMs <= 2100);
    assert.equal(midias.audio.toString('ascii', 0, 4), 'OggS');

    let uploads = 0;
    let mensagemEnviada;
    const socket = {
      user: { id: '123456789@s.whatsapp.net' },
      waUploadToServer: async () => {
        uploads += 1;
        return {
          mediaUrl: 'https://mmg.whatsapp.net/test',
          directPath: '/test'
        };
      },
      relayMessage: async (jid, conteudo, opcoes) => {
        mensagemEnviada = { jid, conteudo, opcoes };
      }
    };
    await enviarFigurinhaSonora(socket, '123456789@s.whatsapp.net', {
      ...midias,
      duracaoSegundos: 2
    });

    assert.equal(uploads, 2);
    assert.equal(mensagemEnviada.jid, '123456789@s.whatsapp.net');
    const encoded = proto.Message.encode(mensagemEnviada.conteudo).finish();
    const envelope = lerCampo(encoded, 134);
    const stickerEAudio = lerCampo(lerCampo(envelope, 1), 26);
    const mensagemAudio = proto.Message.AudioMessage.decode(lerCampo(stickerEAudio, 26));
    assert.ok(mensagemAudio.streamingSidecar.length > 0);
  } finally {
    await rm(diretorio, { recursive: true, force: true });
  }
});

test('recusa vídeo sem faixa de áudio como figurinha sonora', async () => {
  const diretorio = await mkdtemp(join(tmpdir(), 'pino-som-teste-'));
  const caminhoVideo = join(diretorio, 'sem-audio.mp4');

  try {
    const resultado = spawnSync(
      ffmpegPath || 'ffmpeg',
      [
        '-hide_banner', '-loglevel', 'error', '-y',
        '-f', 'lavfi', '-i', 'color=c=blue:s=320x240:r=15',
        '-t', '1',
        '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
        caminhoVideo
      ],
      { encoding: 'utf8', windowsHide: true }
    );
    assert.equal(resultado.status, 0, resultado.stderr);

    const video = await readFile(caminhoVideo);
    assert.equal(await converterVideoParaFigurinhaSonora(video, 1), null);
  } finally {
    await rm(diretorio, { recursive: true, force: true });
  }
});

import { downloadMediaMessage, generateWAMessageFromContent, prepareWAMessageMedia } from '@whiskeysockets/baileys';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { logger } from '../../logger.js';
import { prepararVideoFigurinha } from '../resize.js';
import {
  obterCitacaoComoMensagem,
  obterMidia,
  responder
} from '../../bot/messages.js';
import { extrairAudioOpus, prepararAudio } from './audio.js';
import {
  instalarEncoderFigurinhaSonora,
  MARCADOR_FIGURINHA_COM_SOM,
  montarEnvelopeFigurinhaSonora
} from './envelope.js';

const DURACAO_MAXIMA_SEGUNDOS = 10;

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

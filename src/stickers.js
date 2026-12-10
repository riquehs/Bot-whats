import {
  downloadMediaMessage
} from '@whiskeysockets/baileys';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { logger } from './logger.js';
import {
  prepararImagemFigurinha,
  prepararVideoFigurinha
} from './sticker-resize.js';
import { baixarVideoDoLink, extrairLinkVideo } from './video-links.js';
import {
  obterCitacaoComoMensagem,
  obterMidia,
  responder
} from './messages.js';

export async function criarFigurinha(socket, msg, contexto, texto = '') {
  const linkVideo = extrairLinkVideo(texto);
  if (linkVideo) {
    const buffer = await baixarVideoDoLink(linkVideo);
    const entradaFigurinha = await prepararVideoFigurinha(buffer, 10);
    await enviarFigurinha(socket, msg, entradaFigurinha);
    return;
  }

  const mensagemCitata = obterCitacaoComoMensagem(msg, contexto);
  const midiaCitada = obterMidia(mensagemCitata?.message);
  const midiaAtual = obterMidia(msg.message);
  const midia = midiaCitada ? mensagemCitata : midiaAtual ? msg : null;
  const detalhesMidia = midiaCitada ?? midiaAtual;

  if (!midia || !detalhesMidia) {
    await responder(
      socket,
      msg,
      'Envie uma imagem/GIF/vídeo curto com !s na legenda, responda à mídia com !s ou use !s seguido de um link público do TikTok, Instagram, YouTube ou X.'
    );
    return;
  }

  if (
    detalhesMidia.tipo === 'video'
    && Number(detalhesMidia.detalhe.seconds) > 10
  ) {
    await responder(socket, msg, 'O vídeo precisa ter no máximo 10 segundos.');
    return;
  }

  const buffer = await downloadMediaMessage(
    midia,
    'buffer',
    {},
    { logger, reuploadRequest: socket.updateMediaMessage }
  );
  const entradaFigurinha = detalhesMidia.tipo === 'video'
    ? await prepararVideoFigurinha(buffer, 10)
    : await prepararImagemFigurinha(buffer);
  await enviarFigurinha(socket, msg, entradaFigurinha);
}

async function enviarFigurinha(socket, msg, entradaFigurinha) {
  const figurinha = new Sticker(entradaFigurinha, {
    pack: 'Pinoquio',
    author: 'Reliquia',
    type: StickerTypes.DEFAULT,
    quality: 90
  });

  await socket.sendMessage(
    msg.key.remoteJid,
    await figurinha.toMessage(),
    { quoted: msg }
  );
}

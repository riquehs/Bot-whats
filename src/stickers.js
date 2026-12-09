import {
  downloadMediaMessage
} from '@whiskeysockets/baileys';
import { Sticker, StickerTypes } from 'wa-sticker-formatter';
import { logger } from './logger.js';
import {
  obterCitacaoComoMensagem,
  obterMidia,
  responder
} from './messages.js';

export async function criarFigurinha(socket, msg, contexto) {
  const mensagemCitata = obterCitacaoComoMensagem(msg, contexto);
  const midiaCitada = obterMidia(mensagemCitata?.message);
  const midiaAtual = obterMidia(msg.message);
  const midia = midiaCitada ? mensagemCitata : midiaAtual ? msg : null;
  const detalhesMidia = midiaCitada ?? midiaAtual;

  if (!midia || !detalhesMidia) {
    await responder(
      socket,
      msg,
      'Envie uma imagem/GIF/vídeo curto com !s na legenda ou responda à mídia com !s.'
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
  const figurinha = new Sticker(buffer, {
    pack: 'Pinoquio',
    author: 'Reliquia',
    type: StickerTypes.FULL,
    quality: 60
  });

  await socket.sendMessage(
    msg.key.remoteJid,
    await figurinha.toMessage(),
    { quoted: msg }
  );
}

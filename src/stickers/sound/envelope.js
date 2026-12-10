import { proto } from '@whiskeysockets/baileys';

export const MARCADOR_FIGURINHA_COM_SOM = Symbol.for('pino.sound-sticker.wrapper');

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

import { execFile } from 'node:child_process';
import { mkdtemp, readdir, readFile, rm, stat } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import ffmpegPath from 'ffmpeg-static';
import ytdlp from 'youtube-dl-exec';

const TAMANHO_MAXIMO_BYTES = 32 * 1024 * 1024;
const DURACAO_MAXIMA_SEGUNDOS = 10;

const PLATAFORMAS = [
  { nome: 'TikTok', dominios: ['tiktok.com'] },
  { nome: 'Instagram', dominios: ['instagram.com', 'instagr.am'] },
  { nome: 'YouTube', dominios: ['youtube.com', 'youtu.be'] },
  { nome: 'X', dominios: ['x.com', 'twitter.com'] }
];

function dominioCorrespondente(hostname, dominio) {
  return hostname === dominio || hostname.endsWith(`.${dominio}`);
}

function linkDeVideoValido(valor) {
  let url;
  try {
    url = new URL(valor);
  } catch {
    return null;
  }

  if (
    url.protocol !== 'https:'
    || url.username
    || url.password
    || (url.port && url.port !== '443')
  ) return null;

  const plataforma = PLATAFORMAS.find(({ dominios }) => (
    dominios.some((dominio) => dominioCorrespondente(url.hostname, dominio))
  ));
  if (!plataforma || url.pathname === '/') return null;

  if (plataforma.nome === 'Instagram' && !/^\/(?:p|reel|reels|tv|share)\//i.test(url.pathname)) {
    return null;
  }
  if (
    plataforma.nome === 'YouTube'
    && url.hostname.endsWith('youtu.be')
    && !/^\/[\w-]{11}\/?$/.test(url.pathname)
  ) return null;
  if (
    plataforma.nome === 'YouTube'
    && !url.hostname.endsWith('youtu.be')
    && !(
      (/^\/(?:shorts|live|embed)\/[\w-]{11}\/?$/i.test(url.pathname))
      || (url.pathname === '/watch' && /^[\w-]{11}$/.test(url.searchParams.get('v') ?? ''))
    )
  ) return null;
  if (
    plataforma.nome === 'X'
    && !/^\/[\w]+\/status\/\d+\/?$/i.test(url.pathname)
  ) return null;

  return { url: url.toString(), plataforma: plataforma.nome };
}

export function extrairLinkVideo(texto) {
  const links = texto.match(/https:\/\/[^\s<>"']+/giu) ?? [];
  for (const trecho of links) {
    const candidato = trecho.replace(/[),.!;]+$/u, '');
    const encontrado = linkDeVideoValido(candidato);
    if (encontrado) return encontrado;
  }
  return null;
}

function executarYtDlp(url, diretorio) {
  const argumentos = [
    '--no-playlist',
    '--no-warnings',
    '--quiet',
    '--no-progress',
    '--max-filesize', `${TAMANHO_MAXIMO_BYTES}`,
    '--format', 'best[height<=480]/best',
    '--download-sections', `*0-${DURACAO_MAXIMA_SEGUNDOS}`,
    '--force-keyframes-at-cuts',
    '--ffmpeg-location', ffmpegPath || 'ffmpeg',
    '--output', 'video.%(ext)s',
    '--',
    url
  ];

  return new Promise((resolve, reject) => {
    execFile(
      ytdlp.constants.YOUTUBE_DL_PATH,
      argumentos,
      {
        cwd: diretorio,
        windowsHide: true,
        timeout: 120_000,
        killSignal: 'SIGKILL',
        maxBuffer: 2 * 1024 * 1024
      },
      (erro, _stdout, stderr) => {
        if (!erro) {
          resolve();
          return;
        }

        if (/max-filesize|larger than/i.test(stderr)) {
          reject(new Error('O vídeo é grande demais para virar figurinha.'));
          return;
        }
        if (erro.killed) {
          reject(new Error('O download demorou demais. Tente novamente com outro link.'));
          return;
        }
        reject(new Error(
          `Não consegui baixar o vídeo do link. Confirme se ele é público e tente novamente. (${String(stderr || erro.message).trim().slice(-300)})`,
          { cause: erro }
        ));
      }
    );
  });
}

export async function baixarVideoDoLink(link) {
  const diretorio = await mkdtemp(join(tmpdir(), 'pino-link-video-'));
  try {
    await executarYtDlp(link.url, diretorio);
    const arquivo = (await readdir(diretorio)).find((nome) => (
      nome.startsWith('video.') && !nome.endsWith('.part')
    ));
    if (!arquivo) {
      throw new Error(`O ${link.plataforma} não retornou um arquivo de vídeo.`);
    }

    const caminho = join(diretorio, arquivo);
    const { size } = await stat(caminho);
    if (!size) throw new Error('O vídeo baixado está vazio.');
    if (size > TAMANHO_MAXIMO_BYTES) {
      throw new Error('O vídeo é grande demais para virar figurinha.');
    }
    return await readFile(caminho);
  } finally {
    await rm(diretorio, { recursive: true, force: true });
  }
}

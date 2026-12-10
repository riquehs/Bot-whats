import assert from 'node:assert/strict';
import test from 'node:test';
import { extrairLinkVideo } from '../src/stickers/video-links.js';

test('identifica links públicos do TikTok, Instagram, YouTube e Shorts', () => {
  assert.deepEqual(
    extrairLinkVideo('!s https://www.tiktok.com/@pino/video/123'),
    { url: 'https://www.tiktok.com/@pino/video/123', plataforma: 'TikTok' }
  );
  assert.deepEqual(
    extrairLinkVideo('!s https://www.instagram.com/reel/ABC123/'),
    { url: 'https://www.instagram.com/reel/ABC123/', plataforma: 'Instagram' }
  );
  assert.deepEqual(
    extrairLinkVideo('!s https://www.youtube.com/shorts/abcdefghijk'),
    { url: 'https://www.youtube.com/shorts/abcdefghijk', plataforma: 'YouTube' }
  );
  assert.deepEqual(
    extrairLinkVideo('!s https://youtu.be/abcdefghijk?t=12'),
    { url: 'https://youtu.be/abcdefghijk?t=12', plataforma: 'YouTube' }
  );
  assert.deepEqual(
    extrairLinkVideo('!s https://x.com/pino/status/123456789'),
    { url: 'https://x.com/pino/status/123456789', plataforma: 'X' }
  );
});

test('ignora domínios falsos, links inseguros e páginas que não são vídeos', () => {
  assert.equal(extrairLinkVideo('!s https://youtube.com.evil.example/watch?v=abc'), null);
  assert.equal(extrairLinkVideo('!s http://youtube.com/shorts/abcdefghijk'), null);
  assert.equal(extrairLinkVideo('!s https://youtube.com/watch?v=abc'), null);
  assert.equal(extrairLinkVideo('!s https://instagram.com/usuario/'), null);
  assert.equal(extrairLinkVideo('!s https://user@youtube.com/shorts/abcdefghijk'), null);
});

import http from 'node:http';
import { PORTA } from './src/config.js';
import { conectarWhatsApp, encerrarWhatsApp } from './src/bot/whatsapp.js';

const servidor = http.createServer((_req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/plain; charset=utf-8' });
  res.end('Bot Online');
});

servidor.listen(PORTA, '0.0.0.0', () => {
  console.log(`Servidor HTTP ativo na porta ${PORTA}.`);
});

servidor.on('error', (erro) => {
  console.error('Falha ao iniciar o servidor HTTP:', erro);
});

let encerrando = false;

async function encerrarAplicacao(sinal) {
  if (encerrando) return;
  encerrando = true;
  servidor.close();
  await encerrarWhatsApp(sinal);
}

for (const sinal of ['SIGINT', 'SIGTERM']) {
  process.once(sinal, () => {
    encerrarAplicacao(sinal).catch((erro) => {
      console.error('Falha ao encerrar o bot corretamente:', erro);
      process.exitCode = 1;
    });
  });
}

conectarWhatsApp().catch((erro) => {
  console.error('Não foi possível iniciar a conexão do WhatsApp:', erro);
});

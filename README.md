# PinoBot

Bot de WhatsApp em Node.js com Baileys. Conecta por QR Code e oferece comandos de IA, figurinhas e controle pessoal de gastos.

## Requisitos

- Node.js 20.9 ou superior e internet.
- FFmpeg para figurinhas de vídeo. O projeto inclui `ffmpeg-static` nas plataformas suportadas; no Termux, instale pelo sistema.
- Para figurinhas por link, `npm install` instala `yt-dlp`; no Linux, instale também Python 3.11 ou superior.

## Instalação e execução

No Windows, abra o terminal na pasta do projeto:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd install
npm.cmd start
```

No Termux:

```sh
pkg install nodejs-lts ffmpeg python
if [ ! -f .env ]; then cp .env.example .env; fi
nano .env
npm install
npm start
```

Para executar com Docker, crie e configure o `.env`, depois rode:

```powershell
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
docker compose up --build --watch
```

Escaneie o QR Code em **WhatsApp → Aparelhos conectados → Conectar aparelho**. O servidor de saúde responde em `http://localhost:8000`. Encerre com `Ctrl+C` ou `docker compose down`. O Compose guarda a sessão e os dados em volumes; não use `docker compose down -v` se quiser preservá-los. Mudanças no `.env` exigem recriar o serviço.

## Configuração

Edite o `.env`:

| Variável | Uso |
| --- | --- |
| `OPENROUTER_API_KEY` | Sua chave secreta da API OpenRouter, obtida em [openrouter.ai/keys](https://openrouter.ai/keys). |
| `OPENROUTER_MODEL` | Identificador do modelo; `openrouter/free` escolhe aleatoriamente entre modelos gratuitos disponíveis, então as respostas podem variar entre mensagens. |
| `GEMINI_API_KEY` | Chave Google AI Studio; necessária para transcrever áudio. Também atende conversas quando não há chave OpenRouter. |
| `GEMINI_MODEL` | Modelo de conversa Gemini; padrão `gemini-4-hydrogen`. |
| `GEMINI_TRANSCRIPTION_MODEL` | Modelo de transcrição; padrão `gemini-4-hydrogen`. |
| `ADMIN_JID` | JID individual do administrador (`@s.whatsapp.net` ou `@lid`), usado para permitir ou revogar chats e controlar gastos. |
| `CHATS_PERMITIDOS` | JIDs autorizados, separados por vírgula. Pode ficar vazio para liberar chats com `pino permitir`. |
| `PERMITIR_TODOS_CHATS` | Use `true` para liberar todos os chats; o padrão `false` é mais seguro. |
| `PORT` | Porta do servidor de saúde; padrão `8000`. |

Se as chaves OpenRouter e Gemini estiverem preenchidas, OpenRouter é usado para conversas e resumos. A transcrição sempre usa Gemini. Nunca publique o `.env` nem a pasta `auth_info/`.

## Permissões dos chats

Para liberar chats pelo comando, configure `ADMIN_JID`, mantenha `CHATS_PERMITIDOS` vazio e `PERMITIR_TODOS_CHATS=false`. Envie `pino permitir` dentro de cada chat que deseja liberar; use `pino revogar` para bloqueá-lo. As permissões ficam salvas junto aos dados do bot. Uma lista `CHATS_PERMITIDOS` também pode ser preenchida diretamente no `.env`.

## Comandos

Mencione `pino` em cada mensagem para chamar a IA; responder a uma mensagem do bot, por si só, não aciona uma resposta. O bot usa até oito trocas recentes do mesmo chat como contexto e tenta manter o assunto principal. O histórico fica apenas na memória e é apagado após uma hora sem atividade ou ao reiniciar. Como `openrouter/free` pode escolher um modelo diferente a cada chamada, a qualidade da continuidade também varia; o terminal mostra o modelo selecionado e a quantidade de mensagens de contexto enviadas. Para os comandos de mídia, envie o comando na legenda ou responda à mídia:

| Comando | Ação |
| --- | --- |
| `pino menu` ou `pino ajuda` | Mostra os comandos. |
| `pino permitir` / `pino revogar` | Libera ou bloqueia o chat atual; só o administrador. |
| `pino id` | Mostra o JID do chat. |
| `pino ts` | Transcreve o áudio respondido; requer `GEMINI_API_KEY` e aceita até 14 MiB. |
| `pino resumir` | Resume a mensagem respondida. |
| `!s` ou `!s <link>` | Cria figurinha sem som de imagem, GIF, vídeo curto ou link público compatível. |
| `!som` ou `!f` | Cria figurinha animada com som a partir de vídeo de até 10 segundos. |
| `pino fatura` / `pino gastos` | Mostra o resumo ou os lançamentos do mês. |
| `pino ajuda gastos` | Mostra exemplos para registrar compras. |
| `pino remover <código> [código...]` | Remove compras pelos códigos de `pino gastos`. |
| `pino desfazer` | Remove a última compra registrada. |
| `pino <descrição> <valor> <pagamento>` | Registra uma compra; exemplo: `pino almoço 25 Pix`. |

Figurinhas são preenchidas em 512×512 e podem ficar esticadas. Links aceitos incluem TikTok, Instagram, YouTube e X; o vídeo precisa estar público.

## Dados e privacidade

O controle de gastos funciona somente na conversa privada autorizada do administrador. Os registros são processados localmente e persistem em `data/` (no Docker, no volume `bot_data`). Áudios enviados a `pino ts` são processados pelo Google Gemini. Conversas com IA consomem a cota do provedor configurado.

A sessão do WhatsApp fica em `auth_info/`; não compartilhe nem publique essa pasta. Mensagens antigas sincronizadas ao conectar não são executadas como comandos.

## Solução de problemas

- **IA não responde:** confirme a chave do provedor no `.env`; com OpenRouter, verifique a disponibilidade e a cota do modelo gratuito.
- **Transcrição falha:** configure `GEMINI_API_KEY`, responda à mensagem de áudio com `pino ts` e verifique o erro no terminal.
- **Figurinha falha:** confirme que FFmpeg está disponível; para links, verifique se o vídeo é público e se `yt-dlp` está instalado.
- **WhatsApp desconectou:** autentique novamente pelo QR Code. Não apague `auth_info/` sem precisar refazer o pareamento.
- **Servidor de saúde:** acesse `http://localhost:8000`; a resposta esperada é `Bot Online`.

## Testes e créditos

Execute `npm.cmd test` no Windows ou `npm test` no Termux.

Baileys é uma integração não oficial com o WhatsApp e pode oferecer risco de restrições à conta. A figurinha sonora adapta o projeto [`whatsapp-figurinhas-com-som`](https://github.com/coelhobugado/whatsapp-figurinhas-com-som), sob licença MIT; consulte [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).

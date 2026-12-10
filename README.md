# Bot de WhatsApp com Baileys

Bot em Node.js que conecta ao WhatsApp Web pelo Baileys e QR Code, sem navegador ou Puppeteer.

## Estrutura do projeto

O bot não precisa ficar em um único arquivo. O `index.js` inicia o servidor de saúde e coordena o encerramento; os módulos em `src/` separam as responsabilidades:

```text
index.js
src/
  config.js       # configurações e variáveis de ambiente
  logger.js       # logs do Baileys
  ai/
    index.js      # seleção do provedor
    gemini.js     # geração e transcrição com Gemini
    openrouter.js # conversas pelo OpenRouter
    retry.js      # classificação de erros temporários
  bot/
    commands.js   # despachante de comandos
    whatsapp.js   # conexão, eventos e reconexão
    messages.js   # leitura e envio de mensagens
    chat-permissions.js
    message-deduplicator.js
  stickers/
    index.js      # criação de figurinhas
    resize.js     # preparação de imagens e vídeos
    video-links.js
    sound/
      index.js    # ponto de entrada das figurinhas sonoras
      audio.js    # extração e preparação de áudio
      envelope.js # codificação da mensagem WhatsApp
      media.js    # conversão e envio
  expenses/
    index.js      # coordenação do controle de gastos
    storage.js    # persistência dos gastos
    parser.js     # interpretação de mensagens financeiras
    reports.js    # faturas e listas detalhadas
    utils.js      # cálculos e formatação
    constants.js  # nomes de cartões e meses
auth_info/        # sessão local do WhatsApp
```

Os módulos são agrupados por domínio; `bot/commands.js` continua como o despachante central. Configuração e logger ficam no nível comum, sem pastas artificiais para módulos pequenos.

## Requisitos

- Node.js 20.9 ou superior.
- Uma conexão estável com a internet.
- FFmpeg para converter vídeos. O projeto inclui `ffmpeg-static` nas plataformas suportadas; no Termux, instale FFmpeg pelo sistema.
- `yt-dlp` para criar figurinhas a partir de links públicos do TikTok, Instagram, YouTube e X. O `npm install` baixa o executável; em Linux, instale também Python 3.11 ou superior. No Windows, o executável já inclui Python.
- Uma chave OpenRouter ou Google Gemini para conversar com a IA usando o prefixo `pino`.

## Instalação pelo terminal do VS Code (Windows)

Abra o terminal integrado com **Ctrl+`** e execute:

```powershell
cd C:\Users\yotelecom\Documents\bot-whatsapp
if (-not (Test-Path .env)) { Copy-Item .env.example .env }
npm.cmd install
npm.cmd start
```

O comando `npm.cmd` funciona no PowerShell mesmo quando a execução de scripts está bloqueada. Configure `OPENROUTER_API_KEY` ou `GEMINI_API_KEY` no arquivo `.env`. Se as duas estiverem preenchidas, o bot usa OpenRouter. Nunca compartilhe esse arquivo ou as chaves.

Para criar uma chave OpenRouter, acesse [openrouter.ai/keys](https://openrouter.ai/keys) e adicione-a a `OPENROUTER_API_KEY` no `.env`. O modelo padrão é `google/gemma-4-26b-a4b-it:free`; você pode alterá-lo em `OPENROUTER_MODEL`. Modelos gratuitos e seus limites podem mudar; confira o [catálogo de modelos gratuitos](https://openrouter.ai/models?max_price=0).

No Termux, instale Node.js e FFmpeg e use `npm install` e `npm start`:

```sh
pkg install nodejs-lts ffmpeg python
if [ ! -f .env ]; then cp .env.example .env; fi
nano .env
npm install
npm start
```

## Executar com Docker

Instale e inicie o Docker Desktop. Na pasta do projeto, crie o `.env` local a partir do exemplo e preencha as configurações necessárias:

```powershell
Copy-Item .env.example .env
```

Edite `.env` e execute:

```powershell
docker compose up --build --watch
```

Mantenha esse terminal aberto: além dos logs, ele observa os arquivos do projeto. O QR Code aparece no terminal; escaneie-o pelo WhatsApp em **Aparelhos conectados → Conectar aparelho**. O serviço de saúde fica disponível apenas neste computador em `http://localhost:8000`.

Alterações em `index.js` e `src/` são sincronizadas e reiniciam o bot automaticamente. Mudanças em `Dockerfile`, `package.json` ou `package-lock.json` reconstroem a imagem. Alterações no `.env` exigem recriar o serviço: pare com `docker compose down` e rode novamente `docker compose up --build --watch`.

O Compose mantém a sessão do WhatsApp e as permissões de chat em volumes Docker, fora da imagem. Para parar o bot, use `Ctrl+C` ou `docker compose down`. **Não use `docker compose down -v`** se quiser preservar a sessão e as permissões. Para executar sem observação automática em segundo plano, use `docker compose up --build -d`.

O `.env` é lido pelo Compose localmente e não é copiado para a imagem. As chaves de IA, se usadas, são passadas ao container como variáveis de ambiente; não publique nem compartilhe o `.env`.

## Conectar ao WhatsApp

1. Inicie o bot e aguarde o QR Code no terminal.
2. No celular, abra **WhatsApp → Aparelhos conectados → Conectar aparelho**.
3. Escaneie o QR Code mais recente.
4. Aguarde `WhatsApp conectado.` no terminal.

Mantenha o terminal aberto para o bot continuar ativo. Use **Ctrl+C** para encerrá-lo com segurança. A sessão fica na pasta `auth_info`, ao lado de `index.js`, independentemente da pasta atual do terminal; não compartilhe nem publique essa pasta. Se o WhatsApp encerrar a sessão, autentique novamente com um novo QR.
Mensagens antigas sincronizadas ao conectar não são reexecutadas como comandos; o bot responde às mensagens novas.

## Comandos do bot

Mencione `pino` em qualquer parte da mensagem para chamar a IA; pode ser no começo, no meio ou no final. O bot remove o nome e a pontuação ao redor antes de enviar o texto à IA. Os comandos especiais são:

| Comando | O que faz |
| --- | --- |
| `pino menu` ou `pino ajuda` | Exibe a lista de comandos. |
| `pino id` | Exibe o JID do chat atual. Em chats não permitidos, mostra o JID apenas no terminal, sem responder à conversa. |
| `pino permitir` | Permite o chat atual; somente o administrador configurado pode usar. |
| `pino revogar` | Revoga a permissão do chat atual; somente o administrador configurado pode usar. |
| `!s` ou `!s <link>` | Converte imagem, GIF ou vídeo curto em figurinha sem áudio, preenchendo 512×512 sem cortar; isso estica a imagem e pode alterar suas proporções. Envie `!s` na legenda da mídia ou responda à mídia com `!s`. Também aceita links públicos do TikTok, Instagram, YouTube (incluindo Shorts) e X; dos links, são usados os primeiros 10 segundos. |
| `!som` ou `!f` | Converte um vídeo com áudio de até 10 segundos em figurinha animada com som, preenchendo 512×512 sem cortar; isso estica a imagem e pode alterar suas proporções. Envie qualquer um dos comandos na legenda ou responda ao vídeo com ele. O suporte depende da versão do WhatsApp que recebe. |
| `pino transcrever` | Respondendo a uma mensagem de áudio ou a um arquivo de áudio, transcreve a fala. Requer `GEMINI_API_KEY`; o áudio é enviado ao Gemini para processamento e pode ter até 14 MiB. |
| `pino resumir` | Respondendo a uma mensagem, resume o conteúdo citado em até 4 tópicos curtos. |
| `pino fatura` | Resume a fatura do mês, separando seus gastos dos gastos de terceiros. |
| `pino gastos` | Lista os lançamentos do mês com descrição, valor, meio de pagamento, datas e código; também mostra o resumo total. |
| `pino ajuda gastos` | Envia exemplos curtos para registrar compras. |
| `pino remover <código> [código...]` | Remove um ou mais lançamentos pelos códigos mostrados em `pino gastos`, incluindo as compras inteiras e suas parcelas futuras. |
| `pino desfazer` | Remove a última compra registrada. |

Exemplos de conversa com a IA: `pino, o que é fotossíntese?`, `me explica isso, pino` ou `faz uma piada sobre café, pino`. O estilo é informal, urbano e de quebrada, com gírias usadas naturalmente, além de ácido, debochado e de humor sombrio. As respostas normalmente têm até 3 frases curtas e 45 palavras, sem imitar personagens nem partir para ataques pessoais.

## Controle de gastos pessoal

Na conversa privada autorizada, registre compras no formato curto `pino descrição valor pagamento`, por exemplo `pino comida 15,60 Pix`, `pino gasolina 70,00 Pix` ou `pino besteira 70 Pix`. Também é possível usar texto natural, como `pino coloquei gasolina hoje, foi 63,38`. No crédito, informe o cartão se o bot perguntar; cadastre o dia de fechamento com uma mensagem como `pino meu Nubank fecha dia 4`. Para repetir os exemplos, use `pino ajuda gastos`. Uma compra parcelada entra nas faturas seguintes, distribuída em centavos, e compras depois do fechamento entram na fatura seguinte. Para importar uma compra antiga que ainda está sendo paga, informe o total, o número total de parcelas, quantas já pagou e o cartão, por exemplo `pino comprei 1.200 em 12x no Nubank, já paguei 3 parcelas`. Só as parcelas restantes entram nas próximas faturas; `pino fatura` mostra o valor do mês e o saldo/quantidade de parcelas restantes, calculados automaticamente conforme o mês consultado. `pino gastos` lista cada lançamento com descrição, datas, valor, pagamento e código; use `pino remover <código> [código...]` para apagar uma ou mais compras inteiras e suas parcelas futuras, ou `pino desfazer` para retirar o último registro. Compras antigas sem descrição aparecem como `Compra`, pois o item não foi informado no registro original. Se uma compra for de outra pessoa, diga quem é, por exemplo `minha irmã fez uma compra...`; os relatórios mostram esse valor separado do seu. Também é possível indicar outro mês, como em `pino fatura janeiro`.

Os registros são interpretados e calculados localmente, sem enviar valores ao Gemini ou OpenRouter, e persistem em `/app/data/gastos.json` no volume Docker `bot_data`. O recurso só aceita mensagens privadas do administrador configurado em `ADMIN_JID`; o chat privado também precisa estar autorizado na configuração de chats.

Os comandos de conversa e resumo precisam de `OPENROUTER_API_KEY` ou `GEMINI_API_KEY` configurada no `.env`. Se ambas estiverem preenchidas, OpenRouter tem prioridade para esses comandos. A transcrição usa a API Gemini e requer `GEMINI_API_KEY`, mesmo quando a conversa usa OpenRouter. O modelo de transcrição pode ser alterado em `GEMINI_TRANSCRIPTION_MODEL`.

## Restrições de segurança

- `APENAS_EU = false`: membros dos chats autorizados podem usar o bot.
- Configure `CHATS_PERMITIDOS` no `.env`, separando os JIDs por vírgula. Exemplo: `CHATS_PERMITIDOS=JID_DO_GRUPO@g.us,JID_DA_CONVERSA@s.whatsapp.net`.
- Por segurança, uma lista vazia bloqueia todos os chats. Só defina `PERMITIR_TODOS_CHATS=true` se quiser liberar qualquer chat.
- Configure `ADMIN_JID` no `.env` com o JID individual do administrador (`@s.whatsapp.net` ou `@lid`), nunca com o JID de um grupo. Em uma conversa privada com o bot, `pino id` mostra o JID necessário. O administrador pode então usar `pino permitir` ou `pino revogar` no chat que deseja alterar.
- As decisões desses comandos são salvas em `/app/data/permissoes-chats.json` e prevalecem sobre `CHATS_PERMITIDOS`. Uma revogação também bloqueia o chat quando `PERMITIR_TODOS_CHATS=true`.

- `PREFIXO = 'pino'`: mensagens sem esse nome são ignoradas, exceto os comandos `!s`, `!som` e `!f`.
- Respostas que começam com `🤖` são ignoradas para evitar loops.

Como `APENAS_EU` está desativado, qualquer membro de um chat autorizado pode acionar os comandos de IA, que consomem a cota da chave configurada.

## Verificação do servidor

O bot também inicia um servidor HTTP na porta `PORT` (8000 por padrão). Acesse `http://localhost:8000`; a resposta esperada é `Bot Online`.

## Solução de problemas

- **O QR não aparece ou ocorre erro 405:** verifique se há internet e reinicie o bot. A conexão consulta automaticamente a versão atual do WhatsApp Web; o terminal também exibe o código e o motivo de uma queda.
- **A sessão foi encerrada:** autentique novamente pelo QR. Não apague `auth_info` a menos que precise refazer o pareamento.
- **`No session found`, `Bad MAC` ou avisos `USync`:** o Baileys pode não ter as chaves de sessão ou o mapeamento PN/LID necessário para processar aquela mensagem. Falhas repetidas de descriptografia, transações revertidas e consultas USync sem correspondência são agrupadas no console. Não apague `auth_info` só para ocultar o log.
- **Figurinha de vídeo falha:** instale FFmpeg e tente com um vídeo de até 10 segundos. `!s` cria a versão sem som; `!som` ou `!f` tenta enviar a versão sonora.
- **Link não vira figurinha:** confirme que o vídeo está público e que o `yt-dlp` está atualizado; reinstale as dependências com `npm.cmd install` no Windows ou `npm install` no Linux/Termux.
- **Figurinha sonora não toca:** confirme que o vídeo tem áudio e dura até 10 segundos. O envio usa um formato de protocolo não documentado; atualize o WhatsApp no aparelho que recebe. A compatibilidade pode variar.
- **IA não responde:** confirme que a chave do provedor selecionado está preenchida no `.env`, verifique se o modelo OpenRouter escolhido está disponível e reinicie o bot. Se aparecer `finish_reason: length`, o modelo pode ter truncado a resposta; experimente outro em `OPENROUTER_MODEL`.
- **OpenRouter retorna HTTP 429:** a cota do modelo gratuito pode ter acabado. O erro técnico fica no terminal; no chat, o bot responde apenas que a IA está indisponível. Aguarde a renovação da cota ou use outro modelo/provedor.

Baileys é uma integração não oficial com o WhatsApp. O uso pode estar sujeito às regras do WhatsApp e pode oferecer risco de restrições à conta.

## Testes

Execute `npm.cmd test` no Windows ou `npm test` no Termux para verificar o envelope da figurinha sonora e a conversão local de vídeo.

A implementação do protocolo sonoro foi adaptada de [`whatsapp-figurinhas-com-som`](https://github.com/coelhobugado/whatsapp-figurinhas-com-som), sob licença MIT. Consulte [THIRD_PARTY_NOTICES.md](./THIRD_PARTY_NOTICES.md).
# PinoBot

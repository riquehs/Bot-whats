# Bot de WhatsApp com Baileys

Bot em Node.js que conecta ao WhatsApp Web pelo Baileys e QR Code, sem navegador ou Puppeteer.

## Requisitos

- Node.js 20.9 ou superior.
- Uma conexão estável com a internet.
- FFmpeg para converter vídeos em figurinhas. Imagens não precisam dele.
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
pkg install nodejs-lts ffmpeg
if [ ! -f .env ]; then cp .env.example .env; fi
nano .env
npm install
npm start
```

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
| `!s` | Converte imagem, GIF ou vídeo curto em figurinha. Envie `!s` na legenda da mídia ou responda à mídia com `!s`. Vídeos precisam ter até 10 segundos. |
| `pino resumir texto` | Resume o texto informado em até 4 tópicos. Também pode ser usado respondendo a uma mensagem. |

Exemplos de conversa com a IA: `pino, o que é fotossíntese?`, `me explica isso, pino` ou `faz uma piada leve sobre café, pino`. O estilo padrão é simples, descontraído e curto, como um robô resenha, sem exagerar nas gírias.

Os comandos de IA precisam de `OPENROUTER_API_KEY` ou `GEMINI_API_KEY` configurada no `.env`. Se ambas estiverem preenchidas, OpenRouter tem prioridade.

## Restrições de segurança

- `APENAS_EU = false`: membros dos chats autorizados podem usar o bot.
- Configure `CHATS_PERMITIDOS` no `.env`, separando os JIDs por vírgula. Exemplo: `CHATS_PERMITIDOS=JID_DO_GRUPO@g.us,JID_DA_CONVERSA@s.whatsapp.net`.
- Por segurança, uma lista vazia bloqueia todos os chats. Só defina `PERMITIR_TODOS_CHATS=true` se quiser liberar qualquer chat.

- `PREFIXO = 'pino'`: mensagens sem esse nome são ignoradas, exceto o comando `!s`.
- Respostas que começam com `🤖` são ignoradas para evitar loops.

Como `APENAS_EU` está desativado, qualquer membro de um chat autorizado pode acionar os comandos de IA, que consomem a cota da chave configurada.

## Verificação do servidor

O bot também inicia um servidor HTTP na porta `PORT` (8000 por padrão). Acesse `http://localhost:8000`; a resposta esperada é `Bot Online`.

## Solução de problemas

- **O QR não aparece ou ocorre erro 405:** verifique se há internet e reinicie o bot. A conexão consulta automaticamente a versão atual do WhatsApp Web; o terminal também exibe o código e o motivo de uma queda.
- **A sessão foi encerrada:** autentique novamente pelo QR. Não apague `auth_info` a menos que precise refazer o pareamento.
- **`No session found`, `Bad MAC` ou avisos `USync`:** o Baileys pode não ter as chaves de sessão ou o mapeamento PN/LID necessário para processar aquela mensagem. Falhas repetidas de descriptografia, transações revertidas e consultas USync sem correspondência são agrupadas no console. Não apague `auth_info` só para ocultar o log.
- **Figurinha de vídeo falha:** instale FFmpeg e tente com um vídeo de até 10 segundos.
- **IA não responde:** confirme que a chave do provedor selecionado está preenchida no `.env`, verifique se o modelo OpenRouter escolhido está disponível e reinicie o bot. Se aparecer `finish_reason: length`, o limite de saída foi aumentado para 2048 tokens; se persistir, experimente outro modelo em `OPENROUTER_MODEL`.
- **OpenRouter retorna HTTP 429:** a cota do modelo gratuito pode ter acabado. O erro técnico fica no terminal; no chat, o bot responde apenas que a IA está indisponível. Aguarde a renovação da cota ou use outro modelo/provedor.

Baileys é uma integração não oficial com o WhatsApp. O uso pode estar sujeito às regras do WhatsApp e pode oferecer risco de restrições à conta.
# Bot-whats

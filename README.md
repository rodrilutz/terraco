# Terraço

O Terraço é um bate-papo por salas. Na versão local, basta escolher um apelido para conversar.

## Iniciar no Windows

Use Node.js 22.13.0 ou superior. Você pode conferir a versão com `node --version`. O servidor usa o SQLite incluído no Node e dispensa a instalação de pacotes.

Dê um duplo clique em `terraco.cmd` para iniciar o chat e abrir o saguão no navegador. Para iniciar pelo PowerShell, execute o comando abaixo na pasta que contém este README.

```powershell
node scripts/local.mjs
```

Abra o [saguão do Terraço](http://127.0.0.1:4173/) no navegador deste computador. Mantenha o terminal aberto enquanto usa o chat. Para encerrar o servidor, pressione `Ctrl+C` no terminal.

## Testar uma conversa

1. No saguão, escolha uma sala com vaga, digite um apelido e clique em **Entrar na sala**.
2. Clique em **Chamar pra roda** e copie o endereço que aparece no convite.
3. Abra o endereço em uma janela anônima no mesmo computador e entre com outro apelido.
4. Envie uma mensagem na primeira janela. Quando ela aparecer na segunda, responda por lá e confira se a resposta chegou à primeira.

## Rodar os testes automatizados

Em um terminal na pasta `terraco`, execute o comando abaixo. Os testes usam um banco em memória e podem rodar com o servidor ligado ou desligado.

```powershell
node scripts/chat.test.mjs
```

Para consultar as regras das salas, da moderação e do histórico, veja [Retomar o Terraço](RETOMAR-TERRACO.md).

## Gerar o pacote de publicação

Na raiz do projeto, execute `npm ci` para instalar o Rollup e depois `npm run build`. O pacote em `dist/` inclui o Worker, a configuração de hospedagem e as migrações do banco.

Antes de ativar o Worker atualizado, aplique as migrações pendentes em ordem no banco D1, até `0012_explicit_leave_clock.sql` (remove os gatilhos de saída que liam o relógio do SQLite; a saída agora usa o relógio da API). O servidor local aplica essas migrações automaticamente ao iniciar.

### Sessões e limites da API

O cookie anônimo tem assinatura verificada pelo servidor e expira após 30 dias. A migração gera uma chave por banco, compartilhada pelas instâncias da aplicação. Na primeira visita após a atualização, quem tem um cookie antigo recebe outra identidade. Suas rodas anteriores continuam disponíveis por convite, mas deixam de aparecer em “Minhas rodas”.

A API aceita até 8 KiB por pedido. Cada visitante pode enviar 30 mensagens, fazer 60 consultas de presença, fazer 60 consultas de leitura, criar 10 pedidos de abertura de roda e registrar 12 pedidos de denúncia por minuto. Continua valendo o limite de cinco rodas abertas. Pessoas na mesma rede (IPv4 ou prefixo IPv6 `/64`) compartilham um teto de 1.200 pedidos por minuto, com limites de 60 novas sessões, 600 consultas de presença/leitura, 300 envios, 60 pedidos de criação e 100 denúncias. Ao atingir um limite, a API responde com HTTP 429 e informa o tempo de espera no cabeçalho `Retry-After`.

Os desenhos da barra de emojis são do [Twemoji](https://github.com/jdecked/twemoji), de Twitter, Inc. e colaboradores, sob a licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Dez ícones foram reunidos em um único arquivo SVG para uso local.

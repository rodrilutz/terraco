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

Os desenhos da barra de emojis são do [Twemoji](https://github.com/jdecked/twemoji), de Twitter, Inc. e colaboradores, sob a licença [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/). Dez ícones foram reunidos em um único arquivo SVG para uso local.

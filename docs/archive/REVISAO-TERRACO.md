# Revisão do Terraço

## 20 de dezembro de 2026 — segurança de rede, presença, moderação de rodas e saguão 3 × 3

- **Saguão inicial `3 × 3`:** a vitrine inicial exibe até nove salas disponíveis, priorizando até três “Salas em alta” (quando há movimento recorrente) e preenchendo as demais vagas em ordem decrescente de participantes ativos.
- **Proteção da API e IPv6 `/64`:** endereços IPv6 passam a ser agrupados por prefixo `/64` (aceitando também sufixo de interface `%zona` em LAN) tanto na cota de cinco rodas quanto nos limites de frequência por rede, com teto de 60 novas sessões e 600 consultas de presença/leitura por minuto, verificação `Sec-Fetch-Site` e cabeçalhos `Content-Security-Policy`, `X-Content-Type-Options: nosniff` e `Referrer-Policy: no-referrer`. No servidor local, pedidos acima de 8 KiB drenam o fluxo antes do fechamento para entregar HTTP 413 sem `ECONNRESET`.
- **Banco, abas e moderação de rodas:** a migração `0011_presence_and_moderation.sql` indexa `presence(room, seen)` e adiciona `room_reviews` e `room_moderation_queue`. A limpeza periódica remove presenças inativas de salas fixas após dois minutos sem duplicar saídas. O cliente coordena abas na mesma sala ou em salas distintas (`BroadcastChannel` + `heartbeat` na API), libera a vaga em `pagehide`, restaura a rota ao voltar do *bfcache* (`pageshow`), aplica *backoff* respeitando `Retry-After` e reconcilia criação de roda quando a resposta inicial se perde. O CLI `scripts/moderar.mjs` agora lista e arquiva/encerra rodas denunciadas.

Na pasta do projeto, a suíte automatizada (`npm test`) e o empacotamento (`npm run build`) concluíram sem falhas.

## 16 de dezembro de 2026 — emojis e menções

A lista de emojis começa recolhida. Escolher um emoji insere o símbolo no cursor, fecha a lista e devolve o foco ao campo. Enquanto a busca por um apelido mostra “Ninguém encontrado”, Enter e o botão Enviar preservam o rascunho. “Usar como texto” permite continuar com o trecho digitado e o destinatário indicado na tela.

No Chrome para Windows, com uma sala simulada, o campo e o botão Enviar ficaram na mesma linha nas larguras de 320, 390 e 844 px CSS. O ensaio confirmou a inserção do emoji no meio do texto e o bloqueio de envio com e sem destinatário anterior. Depois de escolher “Usar como texto”, o envio explícito manteve o texto e o destinatário esperados.

Falta repetir no Safari do iPhone e no Chrome do Android com o teclado virtual aberto, em retrato e paisagem e com texto ampliado. Também falta conferir os anúncios e o retorno do foco com VoiceOver e TalkBack.

## Auditoria de UX/UI para iPhone e Android

O primeiro ajuste recomendado é dar prioridade à escrita com o teclado aberto. Em seguida, convém tratar a tentativa de mencionar uma pessoa quando a busca não encontra ninguém. Essa combinação afeta o fluxo principal de uma sala movimentada.

### Evidência por tamanho de tela

As medidas abaixo foram calculadas a partir de `public/style.css`, com o teclado fechado e a altura dinâmica igual à altura indicada. São perfis de viewport em pixels CSS. A renderização no Edge foi interrompida por acesso negado no Windows. Não houve medição visual no Safari ou no Chrome móvel.

| Viewport | Altura calculada do histórico | Emojis | Enviar | Participantes |
|---|---:|---|---|---|
| 320 × 568 | 256 px | 2 linhas | Abaixo do campo | Painel recolhível |
| 360 × 800 | 360 px | 2 linhas | Abaixo do campo | Painel recolhível |
| 375 × 667 | 300 px | 2 linhas | Abaixo do campo | Painel recolhível |
| 390 × 844 | 380 px | 2 linhas | Ao lado do campo | Painel recolhível |
| 412 × 915 | 412 px | 2 linhas | Ao lado do campo | Painel recolhível |
| 844 × 390, paisagem | 220 px | 1 linha | Ao lado do campo | Lateral permanente |

### Achados e critérios de aceite

| Prioridade | O que acontece hoje | Mudança recomendada e como conferir |
|---|---|---|
| Alta | Até 520 px, a faixa dos dez emojis reserva pelo menos 95 px antes de escrever. Até 380 px, o botão Enviar ocupa outra linha. A mensagem de falha e o destinatário também ocupam espaço nessa área. A posição final com teclado depende do navegador. | Recolher os emojis atrás de um botão “Emojis”. Manter campo e envio juntos quando couberem, permitindo a quebra com texto ampliado. No Safari e no Chrome, escrever, mencionar e repetir um envio com o teclado aberto. A última mensagem, o campo e a ação de envio devem continuar alcançáveis sem fechar o teclado. [Comportamento do viewport no Chrome Android](https://developer.chrome.com/blog/viewport-resize-behavior/) |
| Alta | No teste com controles simulados, depois de selecionar Ana e digitar outro `@apelido` sem resultado, apareceu “Ninguém encontrado”. Enter continuou disponível para a submissão normal e Ana permaneceu selecionada. O texto digitado pode sugerir um destinatário diferente do efetivo. | Enquanto a sugestão estiver aberta e vazia, impedir que Enter envie por engano. Oferecer uma saída clara para manter o trecho como texto comum. Testar com e sem destinatário anterior, incluindo a tecla de ação do teclado virtual e o botão Enviar. |
| Média | Em paisagem a partir de 761 px de largura, o painel de participantes se torna permanente. A 844 × 390, o histórico ainda ocupa no mínimo 220 px, além do cabeçalho, das ações e do campo. | Manter a lista recolhível em celulares de pouca altura. Girar o aparelho com uma menção e um rascunho ativos. Ambos devem sobreviver à rotação, com o campo e a conversa acessíveis. |
| Média | O menu de moderação tem mínimo de 32 × 28 px, remover o destinatário mede 32 × 32 px e fechar um diálogo mede 40 × 40 px. A lista de participantes já oferece linhas com pelo menos 44 px de altura. | Ampliar a área de toque dos três controles, preservando o tamanho visual dos ícones. Como meta do produto, usar 44–48 px CSS e validar toques próximos à borda. A WCAG 2.2 usa 24 × 24 px CSS no critério mínimo, com exceções de espaçamento. As dimensões atuais, por si sós, não demonstram falha nesse critério. [WCAG sobre tamanho dos alvos](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html) |
| Média | Ao focar a busca do saguão, o campo usa `0.94rem`, cerca de 15 px com a configuração padrão. Em “Criar sala”, o foco automático no primeiro campo também pode abrir o teclado antes da leitura da explicação. | Testar o foco e o zoom no Safari com a busca a 1 rem. No diálogo, conferir que o título, o campo ativo e a ação final ficam alcançáveis com texto ampliado. Preservar o zoom do navegador. [WCAG sobre reorganização do conteúdo](https://www.w3.org/WAI/WCAG22/Understanding/reflow.html) |

### O que preservar

- No saguão em retrato, os cartões ficam em uma coluna, a busca ocupa a linha inteira e Favoritas permanece junto ao título. O contraste calculado entre o texto branco e o fundo azul de “Ver todas as salas” é de 8,43:1.
- Na sala, selecionar a segunda de duas pessoas chamadas Ana conservou o rascunho e devolveu o foco ao campo no ensaio com controles simulados. O destinatário aparece com o aviso “Visível para a sala”. O contraste calculado do texto “Mencionar” sobre o painel é de 8,04:1.
- O histórico só acompanha automaticamente as mensagens recebidas quando a pessoa já está perto do fim. Preservar essa regra permite reler uma conversa sem perder a posição.

### Validação em aparelhos

1. **Safari no iPhone e Chrome no Android.** Percorrer saguão, busca, favoritas, entrada por apelido, menção na lista e envio. Repetir com teclado aberto, em paisagem e com o tamanho de texto aumentado. Verificar rolagem horizontal a 320 px CSS e no zoom equivalente.
2. **VoiceOver e TalkBack.** Entrar em Participantes, distinguir dois apelidos iguais, selecionar uma pessoa, ouvir o destinatário e voltar à escrita. Depois remover a menção e verificar o anúncio.
3. **Convite e moderação.** Compartilhar o convite por HTTPS, cancelar e retornar à sala. Abrir o menu de uma mensagem e cancelar a denúncia. Conferir que o foco retorna a um controle visível e que o rascunho é mantido.

Os 19 testes automatizados do projeto passaram. O ensaio de menções usou controles simulados. Teclados virtuais, leitura por voz, compartilhamento nativo e enquadramento visual continuam pendentes em aparelhos físicos.

## 14 de dezembro de 2026 — envio de mensagens e conexão

| Achado | Correção e evidência |
|---|---|
| O mesmo aviso cobria uma tentativa sem rede e a perda da resposta após a gravação. | Se o navegador informa que está offline, o formulário preserva texto e destinatário e explica que a mensagem não foi enviada. Se a requisição já saiu, o aviso explica a incerteza. No teste com SQLite em memória, perder a resposta depois da gravação e reenviar com o mesmo identificador produziu uma única mensagem. |
| Uma consulta de presença ou do saguão podia ficar pendente e impedir as próximas atualizações. | As chamadas à API agora têm prazo de 15 segundos, inclusive para ler o corpo da resposta. Um teste com servidor HTTP local deixou o corpo incompleto, verificou o cancelamento e concluiu a consulta seguinte. |
| A faixa de emojis separava o aviso do campo de mensagem. | O aviso passou para junto do campo, que o referencia por `aria-describedby`. Os testes com controles simulados verificaram o texto do aviso, o estado do botão e a possibilidade de editar após falha. |

Na pasta `terraco`, `npm test` passou nos 16 testes e `npm run build` concluiu. Dois testes antigos passavam o endereço de rede na posição errada. Outro esperava que uma atualização de presença trocasse o apelido durante a visita. As expectativas agora acompanham a assinatura da API e a regra de apelido da sala.

Chrome e Edge encerraram antes da renderização por acesso negado no Windows. A disposição em telas pequenas, o foco real e a leitura do aviso com tecnologia assistiva continuam sem validação em navegador.

## Revisão anterior

**13 de dezembro de 2026.** O limite de cinco rodas e os prazos de encerramento passaram nos ensaios. Eu priorizaria a recuperação de conexão, a validação da identidade do visitante e os limites de uso da API antes da abertura ao público. A revisão cobre o código disponível no workspace. A aplicação e o banco de conversas do usuário foram preservados.

## Problemas por prioridade

| Prioridade | Achado e evidência | Correção sugerida e critério de aceite |
|---|---|---|
| Alta | **Uma conexão pendente paralisa as atualizações.** No teste da função de presença, três ciclos com a primeira resposta pendente resultaram em uma única requisição. O saguão usa o mesmo tipo de trava. A criação também pode ficar com o botão desabilitado aguardando a resposta. [Consulta do saguão](public/app.js#L147) · [Presença](public/app.js#L275) · [Criação](public/app.js#L600) | Aplicar prazos às consultas e retomar com espera progressiva. Na criação, conferir as rodas do visitante antes de oferecer nova tentativa. Aceite quando o status orientar a pessoa e a tela se recuperar sem recarregar. |
| Alta para publicação | **Faltam limites de consumo na API da aplicação.** O servidor local corta o corpo em 8 KiB. O Worker passa a requisição para leitura integral do JSON. A regra de cinco rodas limita criação simultânea, enquanto envios, consultas de presença e denúncias ficam sem limite de frequência no código revisado. A consulta de presença também faz gravações. Regras externas da hospedagem são desconhecidas. [Servidor local](scripts/local.mjs#L33) · [Worker](scripts/build.mjs#L12) · [API](api.mjs#L123) | Aplicar limite de bytes antes da leitura integral e limites por operação. Validar em homologação o retorno controlado de 413 e 429 e preservar o uso normal de pessoas na mesma rede. [OWASP API4](https://api-security.owasp.org/editions/2023/en/0xa4-unrestricted-resource-consumption/) |
| Média | **O servidor aceita um identificador de visitante pelo formato.** O cookie emitido tem proteções e validade de 30 dias no navegador. A API não verifica emissão nem vencimento no servidor ao receber o valor. O identificador participa da atribuição de autoria, presença e propriedade das rodas. Achado de código. [Identidade](api.mjs#L71) | Reconhecer um identificador opaco registrado no servidor ou validar assinatura e expiração. Um valor desconhecido ou vencido deve receber uma identidade nova. Prever a transição dos visitantes com rodas abertas. [OWASP sobre sessões](https://cheatsheetseries.owasp.org/cheatsheets/Session_Management_Cheat_Sheet.html#session-id-generation-and-verification-permissive-and-strict-session-management) |
| Média | **Duas abas disputam a presença da mesma pessoa.** No ensaio com a mesma sessão em duas salas, consultas alternadas produziram “entrou, saiu, entrou” em uma delas. O banco reserva uma presença por visitante. Cada aba acredita que continua na sua sala. Isso também altera a contagem usada para expirar rodas. [Presença no banco](api.mjs#L183) · [Atualização das abas](public/app.js#L655) | Se a regra for uma sala por visitante, transferir a sessão na entrada confirmada e avisar a aba anterior. Uma consulta periódica antiga deve ser incapaz de desfazer a transferência. |
| Média | **Um envio antigo pode voltar como mensagem nova.** O ensaio confirmou que, depois da limpeza de duas horas, repetir o mesmo identificador gera outro ID de mensagem. O rascunho pendente guarda texto e identificador, sem a hora da primeira tentativa. Quem leu a original pode receber outra publicação. [Rascunho e envio](public/app.js#L364) · [Limpeza](api.mjs#L46) | Guardar a hora da primeira tentativa. Depois da janela de deduplicação, mostrar quando o envio foi tentado e pedir confirmação explícita para publicar de novo. |
| Média | **Uma falha no saguão esconde salas já carregadas.** No teste da função real, a falha descartou a contagem anterior. O filtro de vagas então elimina todos os cartões no saguão normal. A pessoa vê um aviso, mas perde o catálogo que já estava na tela. [Filtro](public/app.js#L56) · [Tratamento da falha](public/app.js#L173) | Manter a última lista, marcar a ocupação como desatualizada e oferecer nova consulta. A API continua decidindo a disponibilidade na entrada. Distinguir primeira abertura sem dados de queda após o carregamento. |
| Média | **A limpeza deixa registros antigos de presença em salas fixas.** Um registro de três horas continuou no banco após a rotina agendada. Inclui identificador e apelido. O plano SQLite para contar visitantes ativos mostrou varredura da tabela inteira. A API já deixa de exibir visitantes recentes após dois minutos. [Limpeza](api.mjs#L46) · [Consulta](api.mjs#L202) | Remover presenças vencidas depois de registrar a saída e indexar as consultas por sala e horário. Verificar que a limpeza preserva um único evento de saída e o prazo da roda. |
| Média | **O teste de histórico contradiz a regra de apelido durante a visita.** Na mesma entrada, o teste envia Lia e depois Bia. Ele espera “Bia saiu”. A API preserva Lia até a saída, e a interface orienta a mudar o apelido no saguão. A asserção interrompe as verificações subsequentes desse teste. [Teste](scripts/chat.test.mjs#L119) · [API](api.mjs#L189) · [Interface](public/app.js#L194) | Manter a regra exibida ao usuário, esperar Lia nessa saída e verificar Bia na visita seguinte. Rodar o teste inteiro até o fim. |
| Baixa | **Uma aba em segundo plano perde a vaga sem aviso antecipado.** A aplicação suspende as consultas quando a página está oculta. Após 35 segundos sem sinal, o servidor pode liberar a vaga. A pessoa pode apenas estar em outra aba, inclusive com internet funcionando. Achado de mesa. [Visibilidade](public/app.js#L655) · [Janela de presença](api.mjs#L9) | Ao voltar à aba, mostrar “Verificando sua vaga…” até confirmar a readmissão e explicar se a sala lotou ou expirou. |
| Baixa | **A API local da Capi continua ativa depois da retirada da tela.** O servidor ainda encaminha perguntas ao modelo local quando disponível. O guia do modelo também menciona o limite antigo de uma roda. [Rota](api.mjs#L55) · `scripts/capi-local.mjs` (arquivo citado na revisão anterior) | Se a Capi saiu do produto, retirar a rota e a integração da distribuição. Se houver um consumidor previsto, habilitá-la explicitamente e atualizar o guia. |

## Testes executados

O ambiente usou Windows, Node 22.23.4 e SQLite. Os testes adicionais usaram uma cópia temporária com banco descartável ou banco em memória. As verificações do Worker executaram o pacote gerado com uma interface local compatível com as chamadas utilizadas. A configuração real da hospedagem continua pendente de homologação.

| Área | Ensaio | Resultado |
|---|---|---|
| Suíte do projeto | Na pasta `terraco`, executar `node scripts/chat.test.mjs` | 13 aprovados e 1 falha de apelido, detalhada acima. Entre os aprovados estão nome duplicado, concorrência na última vaga, cotas, moderação, menções e separação das conversas. |
| Build | Executar `node scripts/build.mjs` na cópia, verificar a sintaxe do Worker e dos 12 arquivos JavaScript de origem | Passou. O Worker gerado serviu o HTML, emitiu cookie seguro em HTTPS e criou uma roda com SQLite em memória. |
| HTTP e controles defensivos | Dois visitantes emitidos pelo servidor, troca de mensagem, reenvio com o mesmo identificador, consulta em outra sala | A mesma mensagem apareceu uma vez. O segundo visitante recebeu o texto sem o recibo do autor. A outra sala manteve o histórico separado. |
| Validação de entrada | Origem divergente, tipo de conteúdo incorreto, mensagem vazia e mensagem de 601 caracteres | Quatro recusas com HTTP 400. As respostas de sessão verificadas incluíram `no-store`, `HttpOnly` e `SameSite=Strict`. |
| Criação e expiração | Cinco rodas sem entrada, relógio em 29 min 59,999 s e depois em 30 min exatos | A sexta foi recusada antes do limite. Cinco novas rodas foram aceitas no instante da expiração. |
| Perda da última presença | Interromper os sinais e consultar o convite imediatamente antes e no prazo final | HTTP 200 até 30 min 34,999 s desde o último sinal. HTTP 410 em 30 min 35 s. |
| Interface de envio | Executar o manipulador da aplicação com controles simulados e uma falha de transporte. Reenviar e confirmar | Preservou o texto, informou “Envio sem confirmação”, reutilizou o mesmo identificador e limpou o campo após sucesso. Também foram verificados aviso de recusa explícita, botão durante envio e recibo tardio. |
| Interface de criação | Enviar o formulário com nome e apelido usando o manipulador real e uma resposta simulada de sucesso | Salvou o apelido, fechou o formulário e encaminhou para a roda criada. O caminho de criação abre a conversa diretamente. |
| Estrutura da interface | Inspecionar o HTML servido, seletores, rótulos e referências ARIA | 76 IDs únicos. As referências verificadas apontam para elementos existentes. As 100 sugestões de nome são distintas e têm até três palavras. |

## Testes de mesa de UX

| Situação da pessoa | O que o fluxo oferece hoje | Avaliação |
|---|---|---|
| Abrir um convite, desistir ou confirmar a entrada | O convite abre um diálogo com a sala e o apelido. A confirmação abre a conversa. Cancelar volta ao diretório. | Fluxo coerente por leitura do código. O foco após cancelar e o anúncio pelo leitor de tela precisam de validação em navegador. |
| Voltar ao saguão durante a conversa | A navegação pede confirmação. Cancelar restaura o endereço da sala. Confirmar envia a saída e retorna. | Confirmar e cancelar são caminhos distintos. Quando a rede falha durante a saída, o desaparecimento da presença depende do prazo do servidor. |
| Perder a resposta de criação | O servidor pode ter criado a roda. Ao tentar de novo, a pessoa pode receber “já existe uma sala com esse nome”; o saguão pode recuperar o link da roda na próxima atualização. | Reconciliar pelo resultado da primeira tentativa e mostrar “Sua roda foi criada” com o link no próprio fluxo. [Formulário](public/app.js#L598) |
| Entender se alguém recebeu a mensagem | A confirmação atual indica que o servidor aceitou o envio. O aviso de incerteza distingue falha de transporte de recusa explícita. | Adequado para publicação em sala. O produto não dispõe de recibo de leitura individual. |
| Voltar a uma roda fechada pelo tempo | O servidor responde 410. A interface mostra o motivo e o saguão. O tratamento do aviso mantém o endereço do convite expirado. | A mensagem explica o fechamento. Atualizar a página nesse estado volta a consultar o mesmo convite. [Aviso de sala](public/app.js#L405) |
| Atingir cinco rodas em uma rede compartilhada | O servidor também conta as rodas abertas pelo IP. Quando o visitante tem menos de cinco, mas a rede atingiu cinco, há um aviso específico para a conexão. | A distinção é importante para casas, empresas e escolas que compartilham um IP. [Aviso da cota](public/app.js#L142) |

## Cobertura visual e de publicação

Chrome e Edge em modo headless encerraram antes de renderizar a página. O ambiente Windows negou acesso durante a inicialização de processos internos. Os testes de interface acima verificam estrutura e comportamento de funções. Continuam pendentes a inspeção visual em 320 px e desktop, zoom de 200%, navegação integral por teclado, foco em diálogos, leitor de tela e teclado virtual de celular.

O aceite da hospedagem ainda requer dois navegadores independentes no endereço público, banco D1 real, quedas e recuperação do serviço, verificação do agendamento de limpeza e restauração de backup em homologação. A revisão de segurança incluiu inspeção de código e verificações defensivas locais. Capacidade sob tráfego de produção e regras externas de proteção dependem desse ambiente.

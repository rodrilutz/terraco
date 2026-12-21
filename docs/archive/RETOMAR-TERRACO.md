# Retomar o Terraço

## Objetivo

Continuar o projeto de bate-papo Terraço, inspirado no Chat Terra, e disponibilizá-lo para visitantes sem exigir login no ChatGPT.

## Regra de negócio 1 — Acesso sem conta

Qualquer visitante pode abrir o saguão ou um convite sem cadastro e sem login, inclusive no ChatGPT. Para entrar em uma sala e conversar, basta escolher um apelido.

O critério de aceite é que dois visitantes sem sessão iniciada, em navegadores independentes, consigam abrir o site publicado, um pelo saguão e o outro pelo convite, escolher apelidos e trocar mensagens na mesma sala sem passar por uma tela de autenticação.

## Regra de negócio 2 — Lotação das salas

Cada sala fixa ou roda comporta 30 visitantes ativos. Os cartões mostram a ocupação, por exemplo “29/30 pessoas”. Ao atingir 30/30, a sala sai do saguão, inclusive da busca e das categorias. Em Favoritas, a sala salva continua visível com “Sala cheia”. Os participantes presentes continuam conversando. O servidor libera a vaga quando recebe a saída ou quando se completam 35 segundos desde o último sinal do visitante. A sala volta a ser elegível para exibição na próxima atualização.

## Estado atual

### Moderação das mensagens e das rodas

Em salas fixas e rodas, o menu ⋯ de uma mensagem recebida permite silenciar o participante naquele navegador e naquela sala ou denunciar a mensagem por assédio ou ofensa, spam ou outro motivo. “Silenciados” permite voltar a ouvir a pessoa. Em rodas, “Denunciar convite” registra denúncias sobre o tema/nome da roda. As denúncias entram em filas privadas agrupadas por mensagem (`moderation_queue`) e por roda (`room_moderation_queue`), onde cada visitante conta uma vez.

Durante o piloto, a pessoa designada pela equipe para moderar precisa ter acesso ao banco e acompanhar a fila enquanto o chat estiver aberto. O texto original das mensagens fica disponível para revisão até duas horas após o envio, inclusive para a moderação. Os registros administrativos de denúncia e revisão são mantidos por até 30 dias.

Na raiz do repositório, use `node scripts/moderar.mjs listar` para consultar denúncias pendentes de mensagens e de rodas do servidor local. Para mensagens, use `node scripts/moderar.mjs arquivar ID` ou `node scripts/moderar.mjs remover ID`. Para rodas, use `node scripts/moderar.mjs arquivar roda-UUID` para arquivar a denúncia ou `node scripts/moderar.mjs encerrar roda-UUID` para encerrar imediatamente a roda e apagar seu histórico. Na hospedagem D1, a equipe com acesso ao banco pode consultar `SELECT * FROM moderation_queue ORDER BY first_report` e `SELECT * FROM room_moderation_queue ORDER BY first_report`, registrando decisões no console privado do banco:

```sql
-- Mensagem: substitua 123 pelo ID revisado e escolha 'arquivar' ou 'remover'.
INSERT INTO message_reviews(message_id,decision,reviewed)
SELECT message_id,'arquivar',CAST(unixepoch('subsec') * 1000 AS INTEGER)
FROM moderation_queue WHERE message_id=123;

-- Roda: substitua 'roda-...' pelo ID da roda e escolha 'arquivar' ou 'encerrar'.
INSERT INTO room_reviews(room,decision,reviewed)
VALUES ('roda-00000000-0000-4000-8000-000000000000','encerrar',CAST(unixepoch('subsec') * 1000 AS INTEGER));
```

### Saguão e histórico

A tela inicial do saguão exibe uma grade `3 × 3` (até nove salas com vaga). Quando há histórico recorrente (presença ativa, vaga livre e movimento com mensagens em dois ou mais dos últimos sete dias), até três “Salas em alta” aparecem nas primeiras posições, seguidas pelas demais salas disponíveis em ordem decrescente de participantes online. Sem histórico recorrente, as nove posições seguem diretamente a ordem decrescente de participantes ativos. A busca, os filtros por categoria e o botão “Ver todas as salas” dão acesso ao catálogo completo de salas disponíveis.

Cada mensagem de sala fixa ou roda expira duas horas após o envio. O histórico usa esse corte em toda leitura. O servidor local apaga as linhas vencidas (mensagens, eventos, presenças inativas há mais de dois minutos, rodas expiradas, janelas de limite de taxa e metadados de denúncia com mais de 30 dias) ao iniciar e a cada minuto. O Worker inclui um manipulador de evento agendado para a mesma limpeza. Na hospedagem, configurar um gatilho cron `* * * * *` para que a exclusão física também ocorra quando o site estiver ocioso. O acesso às salas também aciona a limpeza. Os destaques usam totais diários de atividade sem texto das mensagens.

- Aplicação implementada na raiz do repositório, com saguão `3 × 3`, treze salas fixas, rodas criadas por visitantes, apelidos com escolha de cor, menções públicas (`@`), favoritos, moderação e mensagens compartilhadas.
- Código enviado ao GitHub em [rodrilutz/terraco](https://github.com/rodrilutz/terraco), branch `main`, commit `c00ae958f941bc9e3c037d4ab70c9e04b6f67c54`.
- Site publicado no Sites em [terraco-bate-papo-br.beadedskylark8.chatgpt.site](https://terraco-bate-papo-br.beadedskylark8.chatgpt.site).
- A publicação consta como concluída e o acesso do Site está configurado como público. No navegador, porém, o domínio redireciona para uma tela “Entre para acessar” com “Continuar com o ChatGPT”. Assim, visitantes precisam de login, o que não atende ao objetivo.
- Testes locais com dois visitantes passaram. A interface local pode ser iniciada com `node scripts/local.mjs` na raiz do repositório.

## Contingência de conexão para a hospedagem pública

### O que já funciona

O servidor valida cookies de sessão assinados com HMAC-SHA256 (validade de 30 dias) e aplica limites atômicos por visitante e por rede (IPv4 ou prefixo IPv6 `/64`, com suporte a sufixos de zona IPv6 em LAN), limitando a criação a cinco rodas abertas por visitante e por sub-rede. O cookie identifica quais rodas aparecem em “Minhas rodas”. O banco guarda na roda uma assinatura da rede feita com uma chave persistente. O servidor Node usa o endereço da conexão TCP e o Worker lê o IP fornecido pela Cloudflare (`CF-Connecting-IP`). Ao mudar a hospedagem, o adaptador deve obter o endereço de uma origem confiável. Sem esse dado, a criação fica indisponível.

Com a página visível, o navegador consulta a sala ou o saguão a cada quatro segundos, com prazo máximo de 15 segundos por pedido, recuo exponencial (*backoff*) em falhas consecutivas e respeito ao cabeçalho `Retry-After` em respostas HTTP 429. Abas do mesmo navegador coordenam a presença ativa via `BroadcastChannel` e proteção de *heartbeat* na API (evitando disputa de sala e inflação de visitas), liberam a vaga imediatamente no `pagehide` e restauram a rota ao voltar do *bfcache* (`pageshow`). Na criação de roda, caso a resposta HTTP se perca após a gravação no banco, o formulário reconcilia com o diretório atualizado e abre a roda criada.

O compositor guarda o rascunho por sala na sessão da aba. Cada envio tem um identificador. Se o servidor gravar a mensagem e a resposta se perder, a consulta seguinte pode confirmar a entrega. O botão “Tentar novamente” reutiliza o identificador para o mesmo envio pendente. A proteção depende da identidade do visitante e do registro ainda presente no banco. Fechar a aba, limpar os dados do navegador ou reenviar após o prazo de retenção exige tratamento distinto.

Cada visitante pode manter até cinco rodas abertas. A saída da última pessoa inicia os 30 minutos até o fechamento automático. Em uma desconexão, o servidor considera a pessoa ausente após 35 segundos sem sinal. Se ninguém voltar, a roda expira 30 minutos e 35 segundos após o último sinal. O visitante ainda aparece como recente por até dois minutos desde o último contato. Na reconexão, o servidor verifica a vaga e a validade da roda.

### Prioridades antes da abertura ao público

1. **Rede lenta ou sem resposta.** Aplicar prazo máximo às consultas de presença, diretório, convites e gerenciamento. Hoje uma consulta pendente pode impedir a próxima. Durante falhas consecutivas, espaçar as tentativas com intervalos variados. Ao recuperar a rede ou voltar à aba, consultar imediatamente. Só anunciar a reconexão depois de receber resposta do servidor. Um sinal de rede do navegador, sozinho, também não distingue uma falha da hospedagem.
2. **Saguão e conversa durante a queda.** Manter a última lista carregada, marcar ocupações como desatualizadas e mostrar quando a última atualização ocorreu. Na primeira visita sem dados disponíveis, explicar a indisponibilidade e oferecer “Tentar novamente”. Preservar o texto digitado e distinguir “envio sem confirmação” de “entregue”. Depois de duas horas, pedir revisão antes de repetir um envio cujo registro possa ter expirado.
3. **Criação com resposta perdida.** Ao restabelecer a conexão, consultar as rodas do criador e atualizar seus links no saguão. Se a criação já ocorreu, oferecer acesso à roda pelo nome.
4. **Indisponibilidade da hospedagem ou do banco.** Monitorar de fora da aplicação o carregamento da página e uma consulta que dependa do banco. Designar o responsável pelos alertas e um canal de status acessível durante a falha. Se o banco ficar indisponível, sinalizar a interrupção dos envios. Antes do lançamento, definir o tempo aceitável de recuperação e de perda de dados, ensaiar restauração em ambiente isolado e validar a limpeza de conteúdo vencido antes de reabrir o tráfego.

### Ensaio de aceite em homologação

Usar dois navegadores independentes, uma roda de teste e a mesma configuração de armazenamento prevista para produção. Registrar horário da falha, tempo de recuperação, número de mensagens e estado final da roda.

| Simulação | Resultado para aprovar |
|---|---|
| Desconectar um visitante por 10 segundos enquanto o outro conversa | O outro continua usando a sala. Ao voltar, o visitante recupera as mensagens disponíveis em ordem, sem duplicatas. |
| Reter a resposta depois de o servidor gravar uma mensagem | O texto permanece identificável como pendente. Consultar ou repetir o mesmo envio resulta em uma única mensagem. |
| Perder a resposta de criação | Após consultar o servidor, o criador encontra a roda pelo nome no saguão e os outros visitantes veem apenas uma sala com esse nome. |
| Ficar fora por mais de 35 segundos e preencher a última vaga | O retorno respeita a lotação e explica que a sala encheu. |
| Desconectar o último participante por 30 minutos e 35 segundos | O convite informa o encerramento e o visitante consegue voltar ao saguão. |
| Deixar requisições penduradas, simular erro do banco e restaurar o serviço | Os indicadores saem do estado de espera, o rascunho sobrevive e as telas voltam a atualizar sem recarregar a página. |
| Reabrir após indisponibilidade superior a duas horas | O histórico respeita a retenção e envios antigos sem confirmação exigem revisão. |

## Próximos passos

1. Retomar a hospedagem em uma plataforma que permita acesso anônimo, como Cloudflare Pages ou Vercel.
2. Conferir a conta disponível, o acesso à plataforma e se ela oferece uma opção adequada para o banco compartilhado. A aplicação usa D1 no manifesto Sites. O servidor local usa SQLite apenas para desenvolvimento.
3. Adaptar a configuração de deploy e o armazenamento para a plataforma escolhida. Não colocar credenciais no código ou no repositório.
4. Publicar e verificar o acesso em janela anônima sem autenticação. Confirmar também que duas pessoas conseguem conversar na mesma sala.
5. Manter o GitHub como origem do código e enviar as mudanças em um commit.

## Limitação conhecida

Alterar o Site do Sites para público não removeu a tela de login. Não tratar a publicação atual como um chat aberto ao público até validar o acesso anônimo no navegador.

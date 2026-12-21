import {homePreviewRooms, filterRoomCatalog} from './rooms.js';

export const topicIdeas = [
  'Torcida de sofá','Mesa do Brasileirão','Resenha pós-jogo','Palpites da rodada','Mercado da bola',
  'Camisas históricas','Clássico de domingo','Seleção dos sonhos','Futebol de várzea','Lendas da Copa',
  'Vôlei na rede','Grid de largada','Basquete de rua','Pelotão da corrida','Trilha de bike',
  'Roda de skate','Noite do UFC','Tênis em pauta','Futsal de quinta','Surfe de verão',
  'Som da vez','Roda de samba','Pagode de domingo','Baile do funk','Sertanejo de boteco',
  'Garimpo de vinil','Batalha de rimas','Forró na praça','Karaokê sem vergonha','Clube do rock',
  'Cinema sem spoiler','Sessão de terror','Oscar de boteco','Maratona de séries','Clube do dorama',
  'Filmes nacionais','Teorias do final','Trilhas de cinema','Comédias românticas','Batalha de vilões',
  'Plantão da novela','Sofá do BBB','Bolão do paredão','Reality de cozinha','Memes do dia',
  'Vídeos da semana','Nostalgia da internet','Pérolas da dublagem','Bastidores da TV','Desenhos da infância',
  'Dupla pra ranked','Mesa de RPG','Minecraft entre amigos','Clássicos do fliperama','Jogos de infância',
  'Indies escondidos','Arena do Valorant','Resenha do LoL','Esquadrão Free Fire','Jogos de tabuleiro',
  'Anime sem spoiler','Mangá da semana','Teorias de anime','Cosplay de garagem','Heróis dos quadrinhos',
  'Clube da leitura','Fantasia brasileira','Romances de banca','Mistérios de detetive','Troca de livros',
  'Cozinha de casa','Receitas de vó','Clube da airfryer','Doces da internet','Churrasco de domingo',
  'Café coado','Marmita caprichada','Pizza caseira','Comida de feira','Pão de queijo',
  'Rolê do bairro','Papo de boteco','Plantão da madrugada','Shows de graça','Praias escondidas',
  'Mochilão pelo Brasil','Trilhas de domingo','Bloco de carnaval','Achados do brechó','Turma do camping',
  'Bichos de estimação','Cantinho das plantas','Gatos bagunceiros','Cachorros no parque','Horta na varanda',
  'Fotografia de rua','Crochê sem pressa','Carros antigos','Gambiarras caseiras','Coleção de figurinhas'
];

export function initLobbyView({prefs, lobby, rooms, favPage, elem, icon, setText, tile, save, $}) {
  function updateCounts() {
    for (const el of document.querySelectorAll('.card-link .count[data-room]')) {
      const id = el.dataset.room, n = lobby.counts?.[id] || 0, recent = lobby.recentCounts[id] || 0;
      const full = lobby.capacity && n >= lobby.capacity;
      const link = el.closest('.card-link'), name = link.querySelector('h3').textContent;
      setText(el.nextElementSibling, full ? 'Sala cheia' : id.startsWith('roda-') ? 'Senta aí' : 'Entrar na sala');
      let label = n + '/' + lobby.capacity + ' pessoas';
      if (recent) label += ' · ' + recent + (recent === 1 ? ' esteve aqui há pouco' : ' estiveram aqui há pouco');
      if (lobby.counts === null) label = 'Ocupação indisponível';
      link.setAttribute('aria-label', full ? name + ' · Sala cheia (' + n + '/' + lobby.capacity + ')' : 'Entrar em ' + name + ' · ' + label);
      if (el.textContent !== label) el.replaceChildren(icon('users'), document.createTextNode(label));
    }
  }

  function renderCards() {
    const focusedLink = document.activeElement?.closest?.('.card')?.querySelector('.card-link');
    const focusedFavorite = document.activeElement?.classList.contains('favorite');
    const all = [...lobby.rodas, ...rooms];
    const rawQuery = $('query').value;
    const favOnly = favPage();
    const {catalog, filtered: matched} = filterRoomCatalog(all, {
      counts: lobby.counts,
      capacity: lobby.capacity,
      favOnly,
      favorites: prefs.favorites,
      group: lobby.group,
      query: rawQuery
    });
    const home = !favOnly && lobby.group === 'Todas' && !rawQuery.trim() && !lobby.browseAll;
    const preview = home && lobby.ready;
    const featured = preview && lobby.featuredIds.some(id => catalog.some(room => room.id === id));
    const loading = !favOnly && !lobby.ready;
    const filtered = preview
      ? homePreviewRooms(all, {counts: lobby.counts, capacity: lobby.capacity, featuredIds: lobby.featuredIds})
      : matched;

    $('lobby').classList.toggle('featured', preview);
    let title = 'Explore as salas';
    if (favOnly) title = 'Salas favoritas';
    else if (featured && lobby.recurring) title = 'Salas em alta';
    else if (featured && filtered.every(room => (lobby.counts?.[room.id] || 0) > 0)) title = 'Com gente agora';
    else if (lobby.browseAll && !rawQuery.trim() && lobby.group === 'Todas') title = 'Todas as salas';
    setText($('listTitle'), title);
    $('allRooms').hidden = !preview || !catalog.length;
    document.querySelector('.filters').hidden = preview || loading;

    const waiting = [], cards = [];
    for (const room of loading ? [] : filtered) {
      const card = elem('article', null, 'card');
      const link = elem('a', null, 'card-link');
      link.href = '#sala/' + room.id;
      link.setAttribute('aria-label', 'Entrar em ' + room.name);
      const foot = elem('div', null, 'card-foot');
      const count = elem('span', null, 'count');
      count.dataset.room = room.id;
      foot.append(count, elem('span', room.group === 'Rodas' ? 'Senta aí' : 'Entrar na sala', 'enter'));
      link.append(tile(room), elem('h3', room.name), elem('p', room.description), foot);
      const star = elem('button', null, 'favorite');
      star.append(icon('star'));
      star.setAttribute('aria-label', 'Favoritar ' + room.name);
      star.setAttribute('aria-pressed', prefs.favorites.has(room.id));
      star.onclick = () => {
        if (prefs.favorites.has(room.id)) prefs.favorites.delete(room.id);
        else prefs.favorites.add(room.id);
        save('favorites', [...prefs.favorites]);
        $('announcement').textContent = room.name + (prefs.favorites.has(room.id) ? ' adicionada às favoritas.' : ' removida das favoritas.');
        if (favPage()) {
          renderCards();
          ($('cards').querySelector('.favorite') || $('directoryLink')).focus();
        } else {
          star.setAttribute('aria-pressed', prefs.favorites.has(room.id));
        }
      };
      card.append(link, star);
      const solo = (lobby.counts?.[room.id] || 0) + (lobby.recentCounts[room.id] || 0) === 1;
      if (!preview && !favOnly && room.group === 'Rodas' && !room.welcomed && solo) waiting.push(card);
      else cards.push(card);
    }
    $('waitingCards').replaceChildren(...waiting);
    $('waiting').hidden = waiting.length === 0;
    $('cards').replaceChildren(...cards);
    if (focusedLink) {
      const replacement = document.querySelector('.card-link[href="' + focusedLink.getAttribute('href') + '"]');
      const target = focusedFavorite ? replacement?.closest('.card').querySelector('.favorite') : replacement;
      (target || $('query')).focus({preventScroll: true});
    }
    updateCounts();
    $('empty').hidden = !loading && (filtered.length > 0 || (!favOnly && lobby.counts === null));
    let emptyMessage = 'Nenhuma sala encontrada. Tente outra busca ou categoria.';
    if (loading) emptyMessage = 'Carregando salas…';
    else if (!favOnly && !catalog.length) emptyMessage = 'Todas as salas estão cheias. Quando surgir uma vaga, a sala aparecerá aqui.';
    else if (favOnly && !prefs.favorites.size) emptyMessage = 'Marque a estrela de uma sala para encontrá-la aqui.';
    $('empty').textContent = emptyMessage;
  }

  function renderOwnedRooms() {
    const owned = lobby.rodas.filter(room => room.mine);
    const list = $('ownedRooms');
    const unchanged = list.children.length === owned.length && owned.every((room, index) => {
      const link = list.children[index].firstElementChild;
      return link.hash === '#sala/' + room.id && link.querySelector('.owned-name')?.textContent === room.name &&
        link.querySelector('.owned-count')?.textContent === (lobby.counts?.[room.id] || 0) + ' pessoas';
    });
    if (!unchanged) list.replaceChildren(...owned.map(room => {
      const item = elem('li');
      const link = elem('a', null, 'owned-room-link');
      link.href = '#sala/' + room.id;
      link.append(elem('span', room.name, 'owned-name'));
      link.append(elem('span', (lobby.counts?.[room.id] || 0) + ' pessoas', 'owned-count'));
      item.append(link);
      return item;
    }));
    list.hidden = !owned.length;
    setText($('createHint'), owned.length ? 'Minhas rodas (' + owned.length + ' de ' + lobby.ownerRoomLimit + ')' : 'Crie uma sala com o nome que quiser.');
    $('newRoda').disabled = owned.length >= lobby.ownerRoomLimit || lobby.networkAtLimit;
    $('quotaNotice').hidden = !lobby.networkAtLimit || owned.length >= lobby.ownerRoomLimit;
    if (!owned.length && lobby.networkAtLimit) setText($('createHint'), 'Criar sala');
  }

  for (const label of ['Todas', 'Rodas', ...new Set(rooms.map(r => r.group))]) {
    const b = elem('button', label);
    b.setAttribute('aria-pressed', label === lobby.group);
    b.onclick = () => {
      lobby.group = label;
      for (const peer of b.parentNode.children) peer.setAttribute('aria-pressed', peer === b);
      renderCards();
    };
    document.querySelector('.filters').append(b);
  }
  $('query').oninput = renderCards;
  $('allRooms').onclick = () => {
    lobby.browseAll = true;
    renderCards();
    $('listTitle').focus();
  };

  return {renderCards, updateCounts, renderOwnedRooms};
}

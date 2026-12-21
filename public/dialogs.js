export function initDialogs({
  prefs,
  lobby,
  getSession,
  saveAppearance,
  openRoom,
  route,
  refreshCounts,
  renderOwnedRooms,
  toRoom,
  requestJson,
  roomNameKey,
  topicIdeas,
  nicknameColors,
  applyNicknameColor,
  $
}) {
  for (const group of document.querySelectorAll('.color-options')) {
    for (const [key, {label}] of nicknameColors) {
      const choice = document.createElement('label');
      const radio = document.createElement('input');
      radio.type = 'radio';
      radio.name = 'nicknameColor';
      radio.value = key;
      const bubble = document.createElement('span');
      bubble.className = 'color-bubble';
      bubble.setAttribute('aria-hidden', 'true');
      applyNicknameColor(choice, key);
      choice.append(radio, bubble, document.createTextNode(label));
      group.append(choice);
    }
  }

  for (const button of document.querySelectorAll('[data-close]')) {
    button.onclick = () => button.closest('dialog').close();
  }

  function editName(room = null) {
    if (getSession()) return;
    lobby.pendingEntry = room;
    $('nickForm').elements.nicknameColor.value = prefs.color;
    $('nickHelp').textContent = (room?.host ? 'Roda criada por ' + room.host + '. ' : '') + 'Esse apelido acompanha suas mensagens nas salas.';
    $('nickTitle').textContent = room ? 'Entre em ' + room.name : 'Como quer aparecer?';
    $('alias').value = prefs.alias;
    $('confirm').textContent = room ? 'Entrar na sala' : 'Salvar apelido';
    $('nickname').showModal();
  }

  $('profile').onclick = () => editName();
  $('cancel').onclick = () => $('nickname').close();
  $('nickname').onclose = () => {
    if (lobby.pendingEntry && !$('nickname').open) {
      lobby.pendingEntry = null;
      location.hash = lobby.page;
    }
  };
  $('alias').oninput = () => $('alias').setCustomValidity('');
  $('nickForm').onsubmit = e => {
    e.preventDefault();
    if (getSession()) return;
    const name = $('alias').value.trim();
    if (name.length < 2) {
      $('alias').setCustomValidity('Use pelo menos dois caracteres.');
      $('alias').reportValidity();
      return;
    }
    saveAppearance(name, $('nickForm').elements.nicknameColor.value);
    const next = lobby.pendingEntry;
    lobby.pendingEntry = null;
    $('nickname').close();
    if (next) openRoom(next);
  };

  $('newRoda').onclick = () => {
    if (!lobby.remainingIdeas.length) lobby.remainingIdeas = [...topicIdeas];
    const field = $('topic');
    const choices = lobby.remainingIdeas.filter(idea => idea !== field.placeholder);
    const idea = choices[Math.floor(Math.random() * choices.length)];
    lobby.remainingIdeas.splice(lobby.remainingIdeas.indexOf(idea), 1);
    field.placeholder = idea;
    lobby.ownedBeforeCreate = new Set(lobby.rodas.filter(room => room.mine).map(room => room.id));
    $('createForm').reset();
    $('hostName').value = prefs.alias;
    $('createStatus').textContent = '';
    $('createForm').elements.nicknameColor.value = prefs.color;
    $('hostName').readOnly = Boolean(getSession());
    $('createDialog').showModal();
  };

  $('createForm').onsubmit = async event => {
    event.preventDefault();
    const name = $('topic').value.trim(), nickname = $('hostName').value.trim();
    const color = $('createForm').elements.nicknameColor.value;
    if (!name || nickname.length < 2) {
      $('createStatus').textContent = 'Escreva o assunto e um apelido de pelo menos dois caracteres.';
      return;
    }
    $('createSubmit').disabled = true;
    try {
      const result = await requestJson('/api/rooms', {
        method: 'POST',
        headers: {'Content-Type': 'application/json'},
        body: JSON.stringify({action: 'create', name, nickname})
      });
      const room = toRoom({...result, mine: true});
      lobby.ownershipVersion++;
      lobby.rodas = [room, ...lobby.rodas.filter(other => other.id !== room.id)];
      lobby.directoryKey = '';
      renderOwnedRooms();
      if (!$('createDialog').open) return;
      saveAppearance(nickname, color);
      $('createDialog').close();
      history.pushState(null, '', '#sala/' + result.id);
      await route(room);
    } catch (error) {
      await refreshCounts();
      const key = roomNameKey(name);
      const recovered = lobby.rodas.find(room => room.mine && !lobby.ownedBeforeCreate.has(room.id) && roomNameKey(room.name) === key);
      if (recovered && $('createDialog').open) {
        saveAppearance(nickname, color);
        $('createDialog').close();
        history.pushState(null, '', '#sala/' + recovered.id);
        await route(recovered);
        return;
      }
      $('createStatus').textContent = error.status && error.status < 500
        ? error.message
        : 'Não foi possível confirmar a criação. Confira suas rodas no saguão quando a conexão voltar.';
    } finally {
      $('createSubmit').disabled = false;
    }
  };

  $('invite').onclick = async () => {
    const current = getSession();
    if (!current) return;
    const room = current.room;
    const url = new URL(location.href);
    url.hash = 'sala/' + room.id;
    const text = prefs.alias + ' te chamou para a sala “' + room.name + '” no Terraço.' + (room.host ? ' Roda criada por ' + room.host + '.' : '');
    if (typeof navigator.share === 'function' && matchMedia('(pointer: coarse)').matches) {
      try {
        await navigator.share({title: room.name + ' · Terraço', text, url: url.href});
        return;
      } catch (error) {
        if (error.name === 'AbortError') return;
      }
    }
    if (getSession()?.room !== room) return;
    $('inviteText').value = text + '\n' + url.href;
    $('copyStatus').textContent = '';
    $('shareDialog').showModal();
  };

  $('copyInvite').onclick = async () => {
    try {
      await navigator.clipboard.writeText($('inviteText').value);
      $('copyStatus').textContent = 'Convite copiado.';
    } catch {
      $('inviteText').focus();
      $('inviteText').select();
      $('copyStatus').textContent = 'Selecione a opção Copiar do navegador para copiar o convite.';
    }
  };

  return {editName};
}

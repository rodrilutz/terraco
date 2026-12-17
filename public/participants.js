export function initParticipants(chooseRecipient){
  const byId=id=>document.getElementById(id);
  const field=byId('draft'), popup=byId('mentionPopup'), options=byId('mentions');
  const panel=byId('people'), toggle=byId('peopleBtn'), list=byId('peopleList');
  let people=[], listKey='', matches=[], selected=0, token=null;
  function close(){
    popup.hidden=true;
    field.setAttribute('aria-expanded','false');
    field.removeAttribute('aria-activedescendant');
    token=null;
  }
  function displayName(person){
    return people.some(p=>p.id!==person.id && p.nickname===person.nickname)
      ?person.nickname+' · '+person.id.slice(0,4):person.nickname;
  }
  function select(person,range){
    if(field.readOnly)return;
    if(range)field.setRangeText('',range.start,range.end,'end');
    close();
    panel.classList.remove('expanded');
    toggle.setAttribute('aria-expanded','false');
    chooseRecipient({id:person.id,nickname:person.nickname,label:displayName(person)});
    field.focus();
  }
  function highlight(){
    Array.from(options.children).forEach((option,i)=>option.setAttribute('aria-selected',String(i===selected)));
    const option=options.children[selected];
    if(option){
      field.setAttribute('aria-activedescendant',option.id);
      option.scrollIntoView({block:'nearest'});
    }else field.removeAttribute('aria-activedescendant');
  }
  const normalize=s=>s.normalize('NFD').replace(/[\u0300-\u036f]/g,'').toLowerCase();
  function suggest(){
    const caret=field.selectionStart;
    const match=field.value.slice(0,caret).match(/(?:^|\s)@([^@\n]*)$/u);
    if(field.readOnly || (document.activeElement!==field && popup.hidden) || caret!==field.selectionEnd || !match){close();return}
    token={start:caret-match[1].length-1,end:caret};
    const query=normalize(match[1]);
    matches=people.filter(p=>!p.mine && normalize(p.nickname).includes(query));
    selected=0;
    options.replaceChildren(...matches.map(p=>{
      const option=document.createElement('div');
      option.id='mention-'+p.id;option.setAttribute('role','option');option.textContent=displayName(p);
      option.onpointerdown=e=>e.preventDefault();
      option.onclick=()=>select(p,token);
      return option;
    }));
    byId('mentionEmpty').hidden=matches.length>0;
    popup.hidden=false;field.setAttribute('aria-expanded','true');highlight();
  }
  field.addEventListener('input',suggest);
  field.addEventListener('click',suggest);
  function hasUnmatchedMention(){return !popup.hidden && !matches.length}
  field.addEventListener('blur',()=>{if(!hasUnmatchedMention())close()});
  byId('keepMentionText').onclick=()=>{close();field.focus()};
  field.addEventListener('keyup',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))suggest()});
  field.addEventListener('keydown',e=>{
    if(popup.hidden || e.isComposing)return;
    if(e.key==='Escape'){e.preventDefault();close();return}
    if(e.key==='Enter'){
      e.preventDefault();
      if(matches.length)select(matches[selected],token);
      return;
    }
    if(!matches.length)return;
    if(e.key==='ArrowDown' || e.key==='ArrowUp'){
      e.preventDefault();
      selected=(selected+(e.key==='ArrowDown'?1:-1)+matches.length)%matches.length;
      highlight();
    }
  });
  toggle.onclick=()=>{
    const expanded=panel.classList.toggle('expanded');
    toggle.setAttribute('aria-expanded',String(expanded));
    if(expanded)list.querySelector('button')?.focus();
  };
  byId('clearRecipient').onclick=()=>{chooseRecipient(null);field.focus()};
  function update(participants){
    const active=participants.filter(p=>!p.recent);
    const key=JSON.stringify(active);
    if(key===listKey)return;
    listKey=key;people=active;
    const focused=list.contains(document.activeElement)?document.activeElement.dataset.person:null;
    list.replaceChildren(...people.map(p=>{
      const li=document.createElement('li');
      const name=document.createElement(p.mine?'span':'button');
      const label=displayName(p);
      name.textContent=label+(p.mine?' (você)':'');
      if(!p.mine){
        name.type='button';name.dataset.person=p.id;
        const action=document.createElement('span');
        action.className='mention-action';
        action.textContent='Mencionar';
        name.append(action);
        name.setAttribute('aria-label','Mencionar '+label);
        name.onclick=()=>select(p,null);
      }
      li.append(name);return li;
    }));
    if(focused)(Array.from(list.querySelectorAll('button')).find(b=>b.dataset.person===focused)||field).focus({preventScroll:true});
    byId('peopleCount').textContent=String(people.length);
    toggle.querySelector('span').textContent='Participantes ('+people.length+')';
    if(!popup.hidden)suggest();
  }
  return {update,close,hasUnmatchedMention,reset(){
    close();update([]);panel.classList.remove('expanded');toggle.setAttribute('aria-expanded','false');
  }};
}

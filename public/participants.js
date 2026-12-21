import {applyNicknameColor} from './colors.js';
import {foldText} from './rooms.js';

export function createMentionTracker(){
  let accepted=[], previousText='';

  function restore(text, saved=[]){
    previousText=text;
    accepted=saved.filter(({start,text:part})=>part?.startsWith('@') && previousText.startsWith(part,start));
    return accepted;
  }

  // Map accepted ranges across the edit. An edit inside a literal needs a fresh decision.
  function sync(text){
    if(accepted.length && text!==previousText){
      let left=0, oldEnd=previousText.length, newEnd=text.length;
      while(left<oldEnd && left<newEnd && previousText[left]===text[left])left++;
      while(oldEnd>left && newEnd>left && previousText[oldEnd-1]===text[newEnd-1]){oldEnd--;newEnd--}
      accepted=accepted.filter(part=>part.start+part.text.length<=left || part.start>=oldEnd)
        .map(part=>part.start>=oldEnd?{...part,start:part.start+newEnd-oldEnd}:part);
    }
    previousText=text;
    return accepted;
  }

  function isAccepted(text, start){
    return accepted.some(part=>part.start===start && text.startsWith(part.text,start));
  }

  function accept(text, token){
    if(!token)return accepted;
    sync(text);
    accepted=[...accepted,{start:token.start,text:text.slice(token.start,token.end)}];
    return accepted;
  }

  function findMatches(people, query){
    const key=foldText(query);
    return people.filter(p=>!p.mine && foldText(p.nickname).includes(key));
  }

  function tokenAtCaret(text, caret, selectionEnd=caret){
    if(caret!==selectionEnd)return null;
    const match=text.slice(0,caret).match(/(?:^|\s)@([^@\n]*)$/u);
    if(!match)return null;
    const start=caret-match[1].length-1;
    if(isAccepted(text,start))return null;
    return {start,end:caret,query:match[1]};
  }

  function firstUnmatchedToken(text, people){
    sync(text);
    for(const match of text.matchAll(/@[^@\n]*/gu)){
      const start=match.index;
      if((start>0 && !/\s/u.test(text[start-1])) || isAccepted(text,start))continue;
      const mention=match[0].trimEnd();
      if(findMatches(people,mention.slice(1)).length)continue;
      return {start,end:start+mention.length};
    }
    return null;
  }

  return {restore,sync,isAccepted,accept,findMatches,tokenAtCaret,firstUnmatchedToken};
}

export function initParticipants(chooseRecipient,onAcceptText){
  const byId=id=>document.getElementById(id);
  const field=byId('draft'), popup=byId('mentionPopup'), options=byId('mentions');
  const panel=byId('people'), toggle=byId('peopleBtn'), list=byId('peopleList');
  const keepText=byId('keepMentionText'), controls=field.parentElement;
  const tracker=createMentionTracker();
  let people=[], listKey='', matches=[], selected=0, token=null;

  function hide(){
    popup.hidden=true;
    field.setAttribute('aria-expanded','false');
    field.removeAttribute('aria-activedescendant');
  }
  function close(){
    hide();
    token=null;
  }
  function restoreMentions(saved=[]){
    tracker.restore(field.value,saved);
    close();
  }
  function clearDraftMentions(){restoreMentions()}
  function syncMentions(){return tracker.sync(field.value)}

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
  function suggest(){
    if(field.readOnly || (document.activeElement!==field && popup.hidden)){close();return}
    const found=tracker.tokenAtCaret(field.value,field.selectionStart,field.selectionEnd);
    if(!found){close();return}
    token={start:found.start,end:found.end};
    matches=tracker.findMatches(people,found.query);
    selected=0;
    options.replaceChildren(...matches.map(p=>{
      const option=document.createElement('div');
      option.id='mention-'+p.id;option.setAttribute('role','option');option.textContent=displayName(p);
      applyNicknameColor(option,p.color);
      option.onpointerdown=e=>e.preventDefault();
      option.onclick=()=>select(p,token);
      return option;
    }));
    byId('mentionEmpty').hidden=matches.length>0;
    popup.hidden=false;field.setAttribute('aria-expanded','true');highlight();
  }

  field.addEventListener('input',()=>{
    syncMentions();
    suggest();
  });
  field.addEventListener('click',suggest);
  field.addEventListener('focus',()=>{if(token)suggest()});
  controls.addEventListener('focusout',event=>{
    if(!controls.contains(event.relatedTarget))hide();
  });
  controls.addEventListener('keydown',event=>{
    if(event.key==='Escape' && !popup.hidden && !event.isComposing){
      event.preventDefault();field.focus();hide();
    }
  });
  keepText.onclick=()=>{
    if(token){
      const nextAccepted=tracker.accept(field.value,token);
      onAcceptText?.(nextAccepted);
    }
    close();field.focus();
  };
  function requestMentionChoice(){
    // A caret move or a restored draft may have closed the active suggestion.
    const unmatched=tracker.firstUnmatchedToken(field.value,people);
    if(!unmatched)return false;
    field.focus();field.setSelectionRange(unmatched.end,unmatched.end);suggest();
    if(token!==null && !matches.length){keepText.focus();return true}
    return false;
  }
  field.addEventListener('keyup',e=>{if(['ArrowLeft','ArrowRight','Home','End'].includes(e.key))suggest()});
  field.addEventListener('keydown',e=>{
    if(popup.hidden || e.isComposing)return;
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
      applyNicknameColor(name,p.color);
      if(!p.mine){
        name.type='button';name.dataset.person=p.id;
        const action=document.createElement('span');
        action.className='mention-action';
        action.textContent='@ Mencionar';
        name.prepend(action);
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
  return {update,close,clearDraftMentions,restoreMentions,syncMentions,requestMentionChoice,reset(){
    clearDraftMentions();update([]);panel.classList.remove('expanded');toggle.setAttribute('aria-expanded','false');
  }};
}

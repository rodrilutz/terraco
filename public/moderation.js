export function initModeration({getRoom,post,read,save}){
  const el=id=>document.getElementById(id);
  const options=el('messageOptions'), mutedDialog=el('mutedDialog'), form=el('messageReport');
  let selected=null, muted={};

  function refreshMuted(){
    const entries=Object.entries(muted);
    el('mutedPeople').hidden=!entries.length;
    for(const message of el('messages').children)message.hidden=Object.hasOwn(muted,message.dataset.author);
    el('mutedList').replaceChildren();
    for(const [author,name] of entries){
      const button=document.createElement('button');
      button.type='button';
      button.textContent='Voltar a ouvir '+name;
      button.onclick=()=>changeMute(author,name,false);
      el('mutedList').append(button);
    }
    if(!entries.length && mutedDialog.open){
      mutedDialog.close();
      el('draft').focus();
    }
  }
  function changeMute(author,name,silence){
    const room=getRoom();
    if(!room)return;
    const key='muted.'+room.id;
    muted=read(key,muted);
    if(silence)muted[author]=name;
    else delete muted[author];
    save(key,muted);
    refreshMuted();
    el('moderationStatus').textContent=silence
      ?name+' foi silenciado nesta sala. Use “Silenciados” para desfazer.'
      :'Você voltou a ver as mensagens de '+name+'.';
  }
  function close(){
    selected=null;
    if(options.open)options.close();
    if(mutedDialog.open)mutedDialog.close();
  }
  function open(room){
    close();
    muted=read('muted.'+room.id,{});
    el('moderationStatus').textContent='';
    refreshMuted();
  }
  function decorate(item,header,message){
    item.dataset.author=message.author;
    item.hidden=Object.hasOwn(muted,message.author);
    const button=document.createElement('button');
    button.type='button';
    button.className='message-menu';
    button.textContent='⋯';
    button.setAttribute('aria-haspopup','dialog');
    button.setAttribute('aria-label','Opções da mensagem de '+message.nickname);
    button.onclick=()=>{
      selected={id:message.id,author:message.author,name:message.nickname,room:getRoom()};
      el('messageOptionsTitle').textContent='Mensagem de '+message.nickname;
      el('messageChoices').hidden=false;
      form.hidden=true;
      form.reset();
      form.querySelector('button').disabled=false;
      el('reportError').textContent='';
      options.showModal();
    };
    header.append(button);
  }
  el('muteAuthor').onclick=()=>{
    if(!selected)return;
    const {author,name}=selected;
    close();
    changeMute(author,name,true);
    el('mutedPeople').focus();
  };
  el('mutedPeople').onclick=()=>mutedDialog.showModal();
  el('startReport').onclick=()=>{
    el('messageChoices').hidden=true;
    form.hidden=false;
    el('reportReason').focus();
  };
  form.onsubmit=async event=>{
    event.preventDefault();
    const target=selected, submit=form.querySelector('button');
    if(!target || submit.disabled)return;
    submit.disabled=true;
    el('reportError').textContent='';
    try{
      await post(target.room,{action:'reportMessage',messageId:target.id,reason:el('reportReason').value});
      if(selected!==target || !options.open)return;
      close();
      el('moderationStatus').textContent='Denúncia registrada para revisão.';
    }catch(error){
      if(selected===target && options.open){
        el('reportError').textContent=error.status===404?error.message:'Falha ao registrar. Tente novamente.';
        submit.disabled=false;
      }
    }
  };
  window.addEventListener('storage',event=>{
    const room=getRoom();
    if(room && (!event.key || event.key==='terraco.muted.'+room.id)){
      muted=read('muted.'+room.id,{});
      refreshMuted();
    }
  });
  return {open,close,decorate};
}

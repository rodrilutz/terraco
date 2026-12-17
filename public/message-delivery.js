// A receipt identifies a single attempt across retries, including after a reload.
// Use random bytes so sending also works on local HTTP outside localhost.
function newNonce(){
  return Array.from(crypto.getRandomValues(new Uint8Array(16)),byte=>byte.toString(16).padStart(2,'0')).join('');
}

const unconfirmed='Não foi possível confirmar o envio. A mensagem pode ter chegado. Tente novamente.';
const retryWindow=2*60*60*1000;

export function editDraft(previous,text,recipient){
  if(previous?.text.trim()===text.trim() && previous.recipient?.id===recipient?.id){
    return {...previous,text,recipient};
  }
  return {text,recipient};
}

function offlineDraft(draft){
  const sendError=draft.nonce
    ? 'Reenvio não realizado por falta de conexão. O primeiro envio continua sem confirmação.'
    : 'Mensagem não enviada por falta de conexão.';
  return {...draft,sendError:sendError+' Tente novamente quando a conexão voltar.'};
}

function failedDraft(attempt,previousNonce,error){
  // Only explicit application rejections tell us the server refused this attempt.
  if([400,403,404,409,410,413,422,429].includes(error.status)){
    const prefix=previousNonce?'Reenvio recusado. O primeiro envio continua sem confirmação. ':'Mensagem não enviada. ';
    return {...attempt,nonce:previousNonce,sendError:prefix+error.message};
  }
  let reason='Falha de comunicação com o servidor.';
  if(error.name==='TimeoutError')reason='O servidor demorou para responder.';
  else if(error.status>=500)reason='O serviço está indisponível.';
  return {...attempt,sendError:reason+' '+unconfirmed};
}

export async function deliverDraft(draft,{online,onPending,send,confirmResend}){
  if(!online)return {failed:offlineDraft(draft)};
  const now=Date.now();
  let attemptedAt=draft.attemptedAt;
  if(!draft.nonce)attemptedAt=now;
  else if(!Number.isFinite(attemptedAt) || attemptedAt>now || now-attemptedAt>=retryWindow){
    if(!confirmResend?.())return {cancelled:true};
    attemptedAt=now;
  }
  const attempt={...draft,attemptedAt,nonce:draft.nonce || newNonce(),sendError:''};
  onPending(attempt);
  try{
    const result=await send(attempt.nonce);
    if(!Array.isArray(result?.messages) ||
      !(result.sendReceipt===attempt.nonce || result.messages.some(m=>m.receipt===attempt.nonce))){
      throw Error('Resposta sem confirmação deste envio');
    }
    return {nonce:attempt.nonce,result};
  }catch(error){
    return {nonce:attempt.nonce,status:error.status,failed:failedDraft(attempt,draft.nonce,error)};
  }
}

export function renderSendControls(field,button,status,draft,busy){
  const notice=draft?.sendError || (draft?.nonce?unconfirmed:'');
  field.readOnly=busy;
  button.disabled=busy;
  button.textContent=busy?'Enviando…':notice?'Tentar novamente':'Enviar';
  const feedback=busy?'Enviando mensagem…':notice;
  // Avoid repeating identical announcements in the live region.
  if(status.textContent!==feedback)status.textContent=feedback;
}

// Keep the deadline active while reading the body as well as waiting for headers.
export async function requestJson(url,options={},timeoutMs=15000){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(new DOMException('Tempo esgotado','TimeoutError')),timeoutMs);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    if(response.status>=500)throw Object.assign(new Error('Serviço indisponível.'),{status:response.status});
    const result=await response.json();
    if(!response.ok)throw Object.assign(new Error(result.error || 'Pedido recusado pelo servidor.'),{status:response.status});
    return result;
  }finally{
    clearTimeout(timer);
  }
}

// Keep the deadline active while reading the body as well as waiting for headers.
export async function requestJson(url,options={},timeoutMs=15000){
  const controller=new AbortController();
  const timer=setTimeout(()=>controller.abort(new DOMException('Tempo esgotado','TimeoutError')),timeoutMs);
  try{
    const response=await fetch(url,{...options,signal:controller.signal});
    const retryAfter=Number(response.headers?.get?.('Retry-After'));
    const meta={status:response.status,...(retryAfter>0?{retryAfterMs:retryAfter*1000}:{})};
    if(!response.ok){
      let payload=null;
      if(response.status<500){
        try{payload=await response.json()}catch{}
      }
      const message=response.status>=500
        ? 'Serviço indisponível.'
        : (payload?.error || 'Pedido recusado pelo servidor.');
      throw Object.assign(new Error(message),meta);
    }
    return await response.json();
  }finally{
    clearTimeout(timer);
  }
}

export const rooms = [
  { id:'livre', name:'Papo livre', group:'Convivência', art:'bubble', color:'green', description:'De tudo um pouco. Chegue junto e puxe assunto.' },
  { id:'musica', name:'Na vitrola', group:'Cultura', art:'tape', color:'pink', description:'Troque descobertas, playlists e aquele hit esquecido.' },
  { id:'games', name:'Fliperama', group:'Jogos', art:'pad', color:'purple', description:'Dos clássicos de ficha aos jogos da vez.' },
  { id:'cinema', name:'Cineclube', group:'Cultura', art:'movie', color:'blue', description:'Filmes, séries e teorias depois dos créditos.' },
  { id:'cafe', name:'Café da tarde', group:'Convivência', art:'coffee', color:'orange', description:'Uma pausa no dia para conversar sem pressa.' },
  { id:'tecnologia', name:'Modo geek', group:'Tecnologia', art:'disk', color:'yellow', description:'Tecnologia, internet e curiosidades digitais.' },
  { id:'amizades', name:'Novas amizades', group:'Relacionamentos', art:'bubble', color:'green', description:'Conte o que você curte e encontre companhia para um bom papo.' },
  { id:'paquera', name:'Paquera', group:'Relacionamentos', art:'heart', color:'pink', description:'Um lugar para flertar e descobrir se o interesse é mútuo.' },
  { id:'belem', name:'Belém (PA)', group:'Cidades', art:'pin', color:'green', description:'Qual é a sua parada favorita no Ver-o-Peso?' },
  { id:'recife', name:'Recife (PE)', group:'Cidades', art:'pin', color:'yellow', description:'Vai passar pelo Recife Antigo? Troque dicas com a turma daqui.' },
  { id:'brasilia', name:'Brasília (DF)', group:'Cidades', art:'pin', color:'orange', description:'De qual quadra ou região você vem? Chegue para conversar.' },
  { id:'sao-paulo', name:'São Paulo (SP)', group:'Cidades', art:'pin', color:'blue', description:'Da Zona Norte à Sul, qual rolê do seu bairro vale a viagem?' },
  { id:'porto-alegre', name:'Porto Alegre (RS)', group:'Cidades', art:'pin', color:'purple', description:'Da Redenção à orla do Guaíba, onde você gosta de passar a tarde?' }
];

export const previewLimit = 9;

export function foldText(value){
  return String(value ?? '').normalize('NFD').replace(/\p{M}/gu,'').toLowerCase();
}

export function roomNameKey(name){
  return foldText(name).trim().replace(/\s+/gu,' ');
}

export function hasVacancy(room, counts, capacity){
  return counts!==null && capacity>0 && (counts[room.id] || 0)<capacity;
}

export function homePreviewRooms(allRooms, {counts, capacity, featuredIds=[]}){
  const available=allRooms.filter(room=>hasVacancy(room,counts,capacity));
  const picked=featuredIds.map(id=>available.find(room=>room.id===id)).filter(Boolean);
  if(picked.length>=previewLimit)return picked.slice(0,previewLimit);
  const pickedIds=new Set(picked.map(room=>room.id));
  const rest=available.filter(room=>!pickedIds.has(room.id))
    .sort((a,b)=>(counts?.[b.id] || 0)-(counts?.[a.id] || 0));
  return [...picked,...rest].slice(0,previewLimit);
}

export function filterRoomCatalog(allRooms, {counts, capacity, favOnly=false, favorites=new Set(), group='Todas', query=''}){
  const catalog=favOnly?allRooms:allRooms.filter(room=>hasVacancy(room,counts,capacity));
  const needle=foldText(query.trim());
  const filtered=catalog.filter(room=>
    (!favOnly || favorites.has(room.id)) &&
    (group==='Todas' || group===room.group) &&
    foldText(room.name+' '+room.description+' '+room.group).includes(needle)
  );
  return {catalog, filtered};
}

export function directoryRenderSignature(directory, allRooms){
  const {counts, recent={}, featured=[], recurring=false, capacity, rodas=[]}=directory;
  return JSON.stringify({
    featured,
    recurring,
    preview:homePreviewRooms(allRooms,{counts,capacity,featuredIds:featured}).map(room=>room.id),
    full:Object.keys(counts).filter(id=>counts[id]>=capacity).sort(),
    rodas:rodas.map(room=>({
      id:room.id,name:room.name,host:room.host,mine:room.mine,welcomed:room.welcomed,
      solo:(counts[room.id]||0)+(recent[room.id]||0)===1
    }))
  });
}

export function computeBackoffMs(failureStreak, retryAfterMs=0, jitterMs=Math.floor(Math.random()*1000)){
  if(retryAfterMs>0)return retryAfterMs;
  const step=Math.min(Math.max(1,failureStreak),4);
  return Math.min(32000,4000*(2**(step-1)))+jitterMs;
}

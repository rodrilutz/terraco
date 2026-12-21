import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const [action='listar',value]=process.argv.slice(2);
const path=process.env.TERRACO_DB || fileURLToPath(new URL('../.chat-data/terraco.sqlite',import.meta.url));
if(!existsSync(path))throw Error('Inicie o Terraço para preparar o banco local.');
const db=new DatabaseSync(path,{readOnly:action==='listar'});
const rodaPattern=/^roda-[a-f0-9-]{36}$/;
try {
  if(action==='listar'){
    const messages=db.prepare('SELECT * FROM moderation_queue ORDER BY first_report,message_id').all();
    const rooms=db.prepare('SELECT * FROM room_moderation_queue ORDER BY first_report,room').all();
    if(!messages.length && !rooms.length)console.log('Nenhuma denúncia pendente.');
    for(const row of messages){
      // JSON escapes control characters from visitor-supplied text in the terminal.
      console.log(JSON.stringify({tipo:'mensagem',id:row.message_id,sala:row.room,denúncias:row.reports,
        motivos:row.reasons,desde:new Date(row.first_report).toISOString(),
        apelido:row.nickname,mensagem:row.body ?? '(conteúdo expirado ou indisponível)'}));
    }
    for(const row of rooms){
      console.log(JSON.stringify({tipo:'roda',id:row.room,nome:row.name,
        criador:row.host ?? '(encerrada)',ativa:Boolean(row.active),
        denúncias:row.reports,desde:new Date(row.first_report).toISOString()}));
    }
  }else if(['arquivar','remover'].includes(action) && Number.isSafeInteger(Number(value)) && Number(value)>0){
    const result=db.prepare(`INSERT INTO message_reviews(message_id,decision,reviewed)
      SELECT message_id,?,? FROM moderation_queue WHERE message_id=?
      ON CONFLICT(message_id) DO NOTHING`).run(action,Date.now(),Number(value));
    console.log(result.changes?'Revisão registrada.':'Nenhuma denúncia pendente com esse ID.');
  }else if(['arquivar','encerrar','remover'].includes(action) && rodaPattern.test(value||'')){
    const decision=action==='arquivar'?'arquivar':'encerrar';
    const result=db.prepare(`INSERT INTO room_reviews(room,decision,reviewed)
      SELECT ?,?,?
      WHERE EXISTS (SELECT 1 FROM room_moderation_queue WHERE room=?)
        OR (?='encerrar' AND EXISTS (SELECT 1 FROM rodas WHERE id=?))
      ON CONFLICT(room) DO UPDATE SET decision=excluded.decision,reviewed=excluded.reviewed
      WHERE room_reviews.decision<>'encerrar' AND excluded.decision='encerrar'`).run(value,decision,Date.now(),value,decision,value);
    console.log(result.changes?'Revisão da roda registrada.':'Nenhuma roda pendente ou ativa com esse ID.');
  }else{
    console.error('Use: node scripts/moderar.mjs listar | arquivar <ID|roda-UUID> | remover <ID> | encerrar <roda-UUID>');
    process.exitCode=1;
  }
}finally{db.close()}

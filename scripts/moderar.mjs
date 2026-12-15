import {DatabaseSync} from 'node:sqlite';
import {existsSync} from 'node:fs';
import {fileURLToPath} from 'node:url';

const [action='listar',value]=process.argv.slice(2);
const path=fileURLToPath(new URL('../.chat-data/terraco.sqlite',import.meta.url));
if(!existsSync(path))throw Error('Inicie o Terraço para preparar o banco local.');
const db=new DatabaseSync(path,{readOnly:action==='listar'});
try {
  if(action==='listar'){
    const rows=db.prepare('SELECT * FROM moderation_queue ORDER BY first_report,message_id').all();
    if(!rows.length)console.log('Nenhuma denúncia pendente.');
    for(const row of rows){
      // JSON escapes control characters from visitor-supplied text in the terminal.
      console.log(JSON.stringify({id:row.message_id,sala:row.room,denúncias:row.reports,
        motivos:row.reasons,desde:new Date(row.first_report).toISOString(),
        apelido:row.nickname,mensagem:row.body ?? '(conteúdo expirado ou indisponível)'}));
    }
  }else if(['arquivar','remover'].includes(action) && Number.isSafeInteger(Number(value)) && Number(value)>0){
    const result=db.prepare(`INSERT INTO message_reviews(message_id,decision,reviewed)
      SELECT message_id,?,? FROM moderation_queue WHERE message_id=?
      ON CONFLICT(message_id) DO NOTHING`).run(action,Date.now(),Number(value));
    console.log(result.changes?'Revisão registrada.':'Nenhuma denúncia pendente com esse ID.');
  }else{
    console.error('Use: node scripts/moderar.mjs listar | arquivar ID | remover ID');
    process.exitCode=1;
  }
}finally{db.close()}

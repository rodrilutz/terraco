export const nicknameColors=new Map([
  ['azul',{label:'Azul',ink:'#234c91',tint:'#e2ecff'}],
  ['verde',{label:'Verde',ink:'#176247',tint:'#ddf3e7'}],
  ['roxo',{label:'Roxo',ink:'#654193',tint:'#efe4fa'}],
  ['rosa',{label:'Rosa',ink:'#95365d',tint:'#fbe3ed'}],
  ['laranja',{label:'Laranja',ink:'#904419',tint:'#ffe8d6'}],
  ['turquesa',{label:'Turquesa',ink:'#12606c',tint:'#d9f2f4'}],
  ['vermelho',{label:'Vermelho',ink:'#982d30',tint:'#ffdfdc'}],
  ['dourado',{label:'Dourado',ink:'#775600',tint:'#fff0ba'}],
  ['oliva',{label:'Oliva',ink:'#4d601f',tint:'#e9efce'}],
  ['grafite',{label:'Grafite',ink:'#465364',tint:'#e5e9ef'}]
]);

export function nicknameColor(key){
  return nicknameColors.has(key)?key:'azul';
}

export function applyNicknameColor(element,key){
  const {ink,tint}=nicknameColors.get(nicknameColor(key));
  element.style.setProperty('--nickname-ink',ink);
  element.style.setProperty('--nickname-tint',tint);
}

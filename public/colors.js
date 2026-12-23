export const nicknameColors=new Map([
  ['azul',{label:'Azul',ink:'#234c91',tint:'#e2ecff',darkInk:'#9bc0ff',darkTint:'#1c2842'}],
  ['verde',{label:'Verde',ink:'#176247',tint:'#ddf3e7',darkInk:'#7ee0b3',darkTint:'#173028'}],
  ['roxo',{label:'Roxo',ink:'#654193',tint:'#efe4fa',darkInk:'#cbb0ff',darkTint:'#2a2140'}],
  ['rosa',{label:'Rosa',ink:'#95365d',tint:'#fbe3ed',darkInk:'#ffa3c8',darkTint:'#3b1e2d'}],
  ['laranja',{label:'Laranja',ink:'#904419',tint:'#ffe8d6',darkInk:'#ffb480',darkTint:'#3a2417'}],
  ['turquesa',{label:'Turquesa',ink:'#12606c',tint:'#d9f2f4',darkInk:'#78dce6',darkTint:'#152e36'}],
  ['vermelho',{label:'Vermelho',ink:'#982d30',tint:'#ffdfdc',darkInk:'#ff9e9e',darkTint:'#3c1e20'}],
  ['dourado',{label:'Dourado',ink:'#775600',tint:'#fff0ba',darkInk:'#ffd978',darkTint:'#372c14'}],
  ['oliva',{label:'Oliva',ink:'#4d601f',tint:'#e9efce',darkInk:'#c4de7e',darkTint:'#283018'}],
  ['grafite',{label:'Grafite',ink:'#465364',tint:'#e5e9ef',darkInk:'#c3cedc',darkTint:'#262b36'}]
]);

export function nicknameColor(key){
  return nicknameColors.has(key)?key:'azul';
}

export function applyNicknameColor(element,key){
  const resolved=nicknameColor(key);
  const {ink,tint,darkInk,darkTint}=nicknameColors.get(resolved);
  element.dataset.nicknameColor=resolved;
  element.style.setProperty('--nickname-ink-light',ink);
  element.style.setProperty('--nickname-tint-light',tint);
  element.style.setProperty('--nickname-ink-dark',darkInk);
  element.style.setProperty('--nickname-tint-dark',darkTint);
}

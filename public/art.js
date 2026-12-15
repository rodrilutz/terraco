// All illustrations share a small integer grid, like classic chat emoticons.
const ink = '#28254b';
export function hero(canvas) {
  const c = canvas.getContext('2d');
  const rect = (x,y,w,h,color) => { c.fillStyle=color; c.fillRect(x,y,w,h); };
  function shape(color, points) {
    c.fillStyle=color;
    c.beginPath();
    points.forEach(([x,y],i)=>i ? c.lineTo(x,y) : c.moveTo(x,y));
    c.closePath(); c.fill();
  }
  function sparkle(x,y,s,color) {
    rect(x+s,y,s,s*3,color); rect(x,y+s,s*3,s,color);
  }
  // Monitor shell and recessed glass, in three-quarter view.
  shape('#282c83',[[49,117],[164,117],[201,126],[175,138],[52,138],[22,129]]);
  shape(ink,[[83,19],[91,14],[177,14],[198,22],[198,29],[201,29],[201,82],[196,89],[176,97],[86,97],[80,91],[80,24],[83,24]]);
  shape('#a8959c',[[170,18],[178,18],[194,24],[197,29],[197,81],[191,87],[171,93]]);
  rect(86,21,84,70,'#f1d3b3');rect(89,18,79,3,'#ffefd5');rect(83,25,3,60,'#fff0d8');
  rect(90,25,75,54,'#b5a3a7');rect(93,28,70,48,ink);rect(96,30,64,43,'#244e60');
  rect(98,32,60,38,'#7bd3b5');rect(99,33,58,3,'#a1eed1');
  for(let y=39;y<69;y+=4) rect(99,y,57,1,'#74c7ad');
  rect(101,40,3,10,'#c1f0cc');rect(105,37,7,3,'#c1f0cc');
  rect(119,45,4,5,ink);rect(138,45,4,5,ink);rect(122,56,3,3,ink);rect(125,59,10,3,ink);rect(135,56,3,3,ink);
  rect(113,53,6,2,'#f5b7a0');rect(142,53,6,2,'#f5b7a0');
  rect(90,83,21,2,'#b29e9c');rect(152,83,6,3,'#526657');rect(154,83,3,2,'#bcf995');
  for(let i=0;i<5;i++)rect(177+i*3,31+i%2,1,13,'#746b85');
  shape(ink,[[97,97],[174,96],[184,100],[184,105],[169,110],[89,110],[86,106],[86,101]]);
  rect(94,100,73,6,'#c3a9a5');rect(102,96,55,5,'#e2c4ac');
  // Keyboard with staggered rows and a wired mouse.
  shape(ink,[[63,106],[153,106],[168,115],[168,122],[156,129],[50,129],[47,124],[47,119]]);
  shape('#ecceb3',[[65,109],[151,109],[163,115],[153,122],[51,122]]);
  rect(52,123,100,3,'#b5a1a4');
  for(let row=0;row<3;row++)for(let col=0;col<(row===2?5:12);col++)rect(68-row*4+col*7,111+row*3,row===2&&col===4?38:5,2,'#80768a');
  rect(182,111,12,2,ink);rect(193,106,2,6,ink);rect(195,105,13,2,ink);rect(207,106,2,6,ink);
  shape(ink,[[179,112],[187,112],[193,117],[193,123],[187,126],[175,126],[172,122],[172,118]]);
  rect(176,117,13,5,'#dfbea8');rect(180,114,7,4,'#f8dec5');rect(182,114,2,4,'#847984');
  // Capivara sentada ao lado do monitor, com as patas apoiadas na cadeira.
  c.save();
  c.translate(217,85);
  c.scale(2,2);
  rect(15,7,3,16,ink);rect(16,8,1,12,'#e29a76');
  rect(2,21,16,3,ink);rect(3,21,14,1,'#ffcc94');
  rect(3,24,2,4,ink);rect(15,24,2,4,ink);
  shape(ink,[[1,6],[4,5],[6,2],[9,2],[9,0],[12,0],[13,4],[15,6],[15,11],[17,14],[17,20],[15,21],[4,21],[4,18],[6,17],[6,13],[1,13],[0,11],[0,7]]);
  shape('#bf8053',[[1,7],[5,6],[7,3],[10,3],[10,1],[12,1],[12,5],[14,7],[14,12],[16,15],[16,19],[6,19],[7,16],[7,12],[2,12]]);
  rect(1,7,5,4,'#edbb85');rect(0,7,2,2,ink);rect(6,6,2,1,ink);
  rect(9,12,4,2,'#f7ba88');rect(7,14,4,1,ink);rect(4,19,5,2,ink);rect(12,19,3,2,ink);
  c.restore();
  // Detached chat balloons and glints.
  function balloon(x,y,w,color,shadow){
    rect(x+3,y+3,w,18,ink);rect(x+6,y,w-6,23,ink);rect(x+9,y+20,5,8,ink);
    rect(x+5,y+4,w-3,13,color);rect(x+7,y+2,w-8,18,color);rect(x+10,y+18,4,5,color);
    rect(x+7,y+17,w-9,2,shadow);
    for(let i=0;i<3;i++)rect(x+11+i*7,y+8,4,4,ink);
  }
  balloon(182,7,39,'#ffa874','#de805e');balloon(40,56,38,'#c7b1ff','#aa90ec');
  sparkle(25,32,3,'#ffc47f');sparkle(216,81,3,'#ffd592');sparkle(66,8,2,'#b4b7fa');sparkle(239,46,2,'#c3c6ff');
  [[29,91],[224,31],[59,44],[207,52],[74,84]].forEach(([x,y])=>rect(x,y,2,2,'#b9b9ec'));
}
const sprites = {
 heart:['  ####  ####  ',' #bbbb##aaaa# ','#bbccbaaaaaaa#','#bbcbbbaaaaaa#','#bbbbbaaaaaaa#',' #bbbbaaaaaa# ','  #bbaaaaaa#  ','   #baaaaa#   ','    #aaaa#    ','     #aa#     ','      ##      '],
 pin:['     ####     ','   ##bbbb##   ','  #bbbaaaaa#  ','  #bba##aaa#  ','  #ba#cc#aa#  ','  #baa##aaa#  ','   #baaaaa#   ','    #aaaa#    ','     #aa#     ','      ##      '],
 bubble:['    ########    ','  ##aaaaaaaa##  ',' #aabbbbbbbbaa# ',' #abbbbbbbbbba# ',' #abb#bb#bb#ba# ',' #abb#bb#bb#ba# ',' #abbbbbbbbbba# ','  #abbbbbbbba#  ','   ##aaa#####   ','    #aa#        ','    ###         '],
 tape:[' ############## ','#aaaaaaaaaaaaaa#','#abbbbbbbbbbbba#','#ab##cccccc##ba#','#ab##cccccc##ba#','#abbbbbbbbbbbba#','#aaaaaaaaaaaaaa#','#aaa########aaa#','#aa#cccccccc#aa#',' ############## '],
 pad:['   ####  ####   ','  #aaaa##aaaa#  ',' #abbbbbbbbbba# ',' #bb#bbbbbbbccb#','#bb###bbbbcbbcba#','#bbb#bbbbbbbbba#','#abbbb####bbbba#','#aabb#    #bbaa#',' ####      #### '],
 movie:['          ####  ','      ####bb##  ','  ####bb##bb#   ',' #bb##bb####    ','  #######       ',' #aaaaaaaaaaa#  ',' #abbbbbbbbba#  ',' #abbcccbbbba#  ',' #abbccccc bba# ',' #abbcccbbbba#  ','  ###########   '],
 coffee:['    #   #       ','     #   #      ','    #   #       ','  ###########   ','  #bbbbbbbbb### ','  #baaaaaaba#bb#','  #baaaaaaba#bb#','  #baaaaaaba### ','   #baaaaba#    ','    #######     ',' #############  '],
 disk:[' ############   ','#aabbbbbbbbba#  ','#aabbb###bbbaa# ','#aabbb###bbbaa# ','#aabbbbbbbbbaa# ','#aaaaaaaaaaaaa# ','#aa#########aa# ','#a#ccccccccc#a# ','#a#cbbbbbbbc#a# ','#a#ccccccccc#a# ',' #############  ']
};
const palettes={heart:['#cf5679','#ef849a','#ffe0df'],pin:['#4c7795','#9ccbd8','#fff6da'],bubble:['#6fb887','#a6e3aa','#fff'],tape:['#db6687','#ffe1c1','#947198'],pad:['#9181bc','#c3b3ee','#ed8a79'],movie:['#547798','#b8dcdf','#f7c77c'],coffee:['#f1b486','#fff1cf','#cea288'],disk:['#cda758','#f4deb1','#fdf2db']};
export function tile(room) {
  const box=document.createElement('div'); box.className='tile '+room.color;
  const canvas=document.createElement('canvas');canvas.width=22;canvas.height=22;canvas.setAttribute('aria-hidden','true');box.append(canvas);
  const c=canvas.getContext('2d'), rows=sprites[room.art], colors=palettes[room.art];
  rows.forEach((row,y)=>Array.from(row).forEach((pixel,x)=>{
    if(pixel===' ')return;
    c.fillStyle=pixel==='#'?ink:colors['abc'.indexOf(pixel)];
    c.fillRect(x+3,y+Math.floor((22-rows.length)/2),1,1);
  }));
  return box;
}

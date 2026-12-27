import config from './firebase-config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,onAuthStateChanged,signInAnonymously,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {getDatabase,ref,get,set,update,remove,push,onValue} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

const fb=initializeApp(config),auth=getAuth(fb),db=getDatabase(fb);
const app=document.getElementById('app'),R=p=>ref(db,p),read=async p=>(await get(R(p))).val();
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const norm=s=>String(s).toLowerCase().replace(/ё/g,'е').replace(/[.,!?«»"]/g,'').replace(/\s+/g,' ').trim().slice(0,60);
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const $=id=>document.getElementById(id);
const on=(id,fn)=>{const e=$(id);if(e)e.onclick=async()=>{try{await fn()}catch(x){alert('Не получилось: '+x.message)}}};
let uid,subs=[],timer,offset=0,S;
onValue(R('.info/serverTimeOffset'),s=>offset=s.val()||0);
const now=()=>Date.now()+offset;
const watch=(p,fn)=>subs.push(onValue(R(p),s=>fn(s.val()),e=>console.warn(p,e.message)));
const reset=()=>{subs.forEach(f=>f());subs=[];clearInterval(timer)};

onAuthStateChanged(auth,u=>{if(!u)return signInAnonymously(auth).catch(e=>app.textContent=e.message);uid=u.uid;route()});
window.onhashchange=()=>uid&&route();
function route(){reset();const h=location.hash;h==='#/admin'?admin():h==='#/host'?host():join()}

function login(title){
  app.innerHTML=`<h2>${title}</h2><input id="em" type="email" placeholder="Почта"><input id="pw" type="password" placeholder="Пароль"><button id="in" class="main">Войти</button><p>Ваш UID: <code>${uid}</code></p><button id="out">Выйти</button>`;
  on('in',()=>signInWithEmailAndPassword(auth,$('em').value,$('pw').value));on('out',()=>signOut(auth));
}
const role=async p=>{try{return !!await read(`${p}/${uid}`)}catch{return false}};

function join(){
  app.innerHTML=`<h2>Войти в игру</h2><input id="c" maxlength="4" placeholder="Код комнаты"><input id="n" maxlength="20" placeholder="Имя"><button id="go" class="main">Присоединиться</button>`;
  $('c').value=localStorage.code||'';$('n').value=localStorage.name||'';
  on('go',async()=>{
    const code=$('c').value.trim().toUpperCase(),name=$('n').value.trim();
    if(!name||!/^[A-Z0-9]{4}$/.test(code))throw Error('нужны имя и код из 4 символов');
    if(!await read(`rooms/${code}/meta`))throw Error('такой комнаты нет');
    await set(R(`rooms/${code}/players/${uid}`),{name});
    localStorage.code=code;localStorage.name=name;room(code,false);
  });
}

async function host(){
  const isAdmin=await role('admins');
  if(!isAdmin&&!await role('hosts'))return login('Вход для ведущего');
  const old=localStorage.hostCode;
  app.innerHTML=`<h2>Новая игра</h2><label>Боты<select id="b"><option value="auto">Авто (до 6 вариантов, не больше 4 ботов)</option>${[0,1,2,3,4].map(n=>`<option>${n}</option>`).join('')}</select></label><input id="n" maxlength="20" placeholder="Ваше имя (пусто, если не играете)"><button id="go" class="main">Создать комнату</button>${old?`<button id="back">Вернуться в ${esc(old)}</button>`:''}`;
  on('back',()=>room(old,true));
  on('go',async()=>{
    const abc='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';let code;
    do code=Array.from({length:4},()=>abc[Math.random()*abc.length|0]).join('');while(await read(`rooms/${code}/meta`));
    await set(R(`rooms/${code}/meta`),{host:uid,bots:$('b').value});
    await set(R(`rooms/${code}/pub`),{phase:'lobby'});
    const name=$('n').value.trim();if(name)await set(R(`rooms/${code}/players/${uid}`),{name});
    localStorage.hostCode=code;room(code,true);
  });
}

async function room(code,isHost){
  reset();const P=`rooms/${code}`,meta=await read(P+'/meta');
  if(!meta||(isHost&&meta.host!==uid))return join();
  S={pub:{},players:{},answers:{},votes:{},mine:{}};
  let shown='',busy=false,round='';
  const Q=isHost?await read('questions')||{}:null;
  const count=o=>Object.keys(o||{}).length;

  async function openRound(i,deck){
    const q=Q[deck[i]],r='r'+i;
    await set(R(P+'/secret'),{deck,i});
    await update(R(P+'/pub'),{phase:'answer',r,n:deck.length,i,q:{cat:q.cat,prompt:q.prompt,img:q.img||''},options:null,reveal:null,end:now()+90000});
  }
  async function toVote(){
    const {deck,i}=await read(P+'/secret'),q=Q[deck[i]],r='r'+i;
    const answers=await read(`${P}/answers/${r}`)||{},m=new Map();
    const entry=t=>m.get(t)||m.set(t,{t,authors:[]}).get(t);
    entry(norm(q.answer)).truth=true;
    for(const [u,a] of Object.entries(answers))entry(norm(a.text)).authors.push(u);
    const players=count(S.players);
    let bots=meta.bots==='auto'?Math.max(0,Math.min(4,5-players)):+meta.bots;
    for(const b of shuffle([...(q.bots||[])])){const t=norm(b);if(bots>0&&!m.has(t)){entry(t).bot=true;bots--}}
    const list=shuffle([...m.values()]);
    await set(R(P+'/secret/map'),list);
    await update(R(P+'/pub'),{phase:'vote',options:list.map(o=>o.t),end:now()+60000});
  }
  async function score(){
    const {deck,i,map}=await read(P+'/secret'),q=Q[deck[i]];
    const votes=await read(`${P}/votes/r${i}`)||{},sc={...S.pub.scores},used={...S.pub.betUsed},got=map.map(()=>[]);
    const add=(u,n)=>sc[u]=(sc[u]||0)+n;
    map.forEach(o=>{if(o.truth)o.authors.forEach(u=>add(u,50))});
    for(const [u,v] of Object.entries(votes)){
      const o=map[v.o];if(!o||(o.authors||[]).includes(u))continue;
      const bet=v.bet&&!used[u];if(bet)used[u]=true;got[v.o].push(u);
      if(o.truth)add(u,bet?200:100);
      else{if(bet)add(u,-100);(o.authors||[]).forEach(a=>add(a,50));if(o.bot)add('bot',50)}
    }
    const name=u=>S.players[u]?.name||'игрок';
    const reveal={note:q.note||'',source:q.source||'',rows:map.map((o,k)=>({t:o.t,truth:!!o.truth,by:[...(o.authors||[]).map(name),...(o.bot?['Нейросеть']:[])].join(', '),votes:got[k].map(name).join(', ')}))};
    await update(R(P+'/pub'),{phase:'reveal',reveal,scores:sc,betUsed:used});
  }
  async function next(){
    if(busy)return;busy=true;
    try{
      const ph=S.pub.phase;
      if(ph==='lobby'){const deck=shuffle(Object.keys(Q)).slice(0,8);if(!deck.length)throw Error('в базе нет вопросов');await openRound(0,deck)}
      else if(ph==='answer')await toVote();
      else if(ph==='vote')await score();
      else if(ph==='reveal'){const {deck,i}=await read(P+'/secret');i+1<deck.length?await openRound(i+1,deck):await update(R(P+'/pub'),{phase:'end'})}
    }catch(e){alert(e.message);clearInterval(timer)}finally{busy=false}
  }

  function draw(){
    const p=S.pub,me=S.players[uid],mine=S.mine;
    const key=[p.phase,p.r,!!mine.a,!!mine.v,!!me,count(S.players),p.phase==='lobby'&&count(S.players)].join();
    if(key===shown)return;shown=key;
    let h=`<div>Комната <b class="code">${code}</b> <span id="info"></span></div>`;
    if(p.phase==='lobby')h+=`<h2>Ждём игроков</h2>${Object.values(S.players).map(x=>`<div class="box">${esc(x.name)}</div>`).join('')}`;
    if(p.q&&p.phase!=='end')h+=`<p>${esc(p.q.cat)}, раунд ${p.i+1} из ${p.n}</p><h2>${esc(p.q.prompt)}</h2>${p.q.img?`<img src="${esc(p.q.img)}" alt="Картинка к вопросу">`:''}`;
    if(p.phase==='answer'&&me)h+=mine.a?'<p>Ответ принят.</p>':'<input id="a" maxlength="60" placeholder="Ваш правдоподобный вариант"><button id="send" class="main">Отправить</button>';
    if(p.phase==='vote'){
      if(mine.v)h+='<p>Голос принят.</p>';
      else{if(me&&!p.betUsed?.[uid])h+='<label><input id="bet" type="checkbox">Оверфиттинг: +200 или −100</label>';
        h+=(p.options||[]).map((t,k)=>`<button data-o="${k}" ${!me||t===mine.a?'disabled':''}>${esc(t)}</button>`).join('')}
    }
    if(p.phase==='reveal')h+=(p.reveal.rows||[]).map(r=>`<div class="box ${r.truth?'truth':''}"><b>${esc(r.t)}</b><br>${r.truth?'Правда. ':''}${r.by?'Автор: '+esc(r.by)+'. ':''}${r.votes?'Выбрали: '+esc(r.votes):''}</div>`).join('')+`<p>${esc(p.reveal.note)}</p><p><small>${esc(p.reveal.source)}</small></p>`;
    if(p.phase==='reveal'||p.phase==='end'){
      const rows=[...Object.entries(S.players).map(([u,x])=>[x.name,p.scores?.[u]||0]),['Нейросеть',p.scores?.bot||0]].sort((a,b)=>b[1]-a[1]);
      h+=`<h2>${p.phase==='end'?'Итоги':'Счёт'}</h2>`+rows.map(([n,s])=>`<div class="box">${esc(n)}: ${s}</div>`).join('');
    }
    if(isHost&&p.phase!=='end')h+=`<button id="next">${p.phase==='lobby'?'Начать игру':'Дальше'}</button>`;
    app.innerHTML=h;
    on('next',next);
    on('send',async()=>{const text=norm($('a').value);if(!text)return;await set(R(`${P}/answers/${p.r}/${uid}`),{text})});
    app.querySelectorAll('[data-o]').forEach(b=>b.onclick=()=>set(R(`${P}/votes/${p.r}/${uid}`),{o:+b.dataset.o,bet:!!$('bet')?.checked}).catch(e=>alert(e.message)));
  }

  let own=[];
  watch(P+'/players',v=>{S.players=v||{};draw()});
  watch(P+'/pub',v=>{
    S.pub=v||{};
    if(v?.r&&v.r!==round){
      round=v.r;S.mine={};own.forEach(f=>f());
      own=[onValue(R(`${P}/answers/${round}/${uid}`),s=>{S.mine.a=s.val()?.text;draw()}),onValue(R(`${P}/votes/${round}/${uid}`),s=>{S.mine.v=s.val();draw()})];
      subs.push(...own);
    }
    draw();
  });
  if(isHost){watch(P+'/answers',v=>S.answers=v||{});watch(P+'/votes',v=>S.votes=v||{})}
  timer=setInterval(()=>{
    const p=S.pub,info=$('info');if(!info)return;
    const active=p.phase==='answer'||p.phase==='vote',left=Math.max(0,Math.ceil((p.end-now())/1000));
    info.textContent=active?`${left} с`:'';
    if(!isHost||!active)return;
    const done=count((p.phase==='answer'?S.answers:S.votes)[p.r]);
    info.textContent+=`, сдали ${done}/${count(S.players)}`;
    if(left===0||(count(S.players)&&done>=count(S.players)))next();
  },1000);
}

async function admin(){
  if(!await role('admins'))return login('Вход для админа');
  app.innerHTML=`<h2>База вопросов</h2><label>Импорт questions.json<input id="f" type="file" accept=".json"></label><div id="list"></div><textarea id="t"></textarea><button id="save" class="main">Сохранить вопрос</button><h2>Права ведущего</h2><input id="h" placeholder="UID пользователя"><button id="give">Выдать</button><button id="take">Забрать</button>`;
  let id=null,Q={};
  const blank={cat:'ML',prompt:'',answer:'',bots:['','','',''],note:'',source:'',img:''};
  $('t').value=JSON.stringify(blank,null,1);
  watch('questions',v=>{Q=v||{};$('list').innerHTML=Object.entries(Q).map(([k,q])=>`<div class="box">${esc(q.prompt)}<button data-e="${esc(k)}">Изменить</button><button data-d="${esc(k)}">Удалить</button></div>`).join('')});
  $('list').onclick=e=>{const d=e.target.dataset;if(d.e){id=d.e;$('t').value=JSON.stringify(Q[id],null,1)}if(d.d&&confirm('Удалить вопрос?'))remove(R('questions/'+d.d))};
  $('f').onchange=async e=>{try{await update(R('questions'),JSON.parse(await e.target.files[0].text()));alert('Импортировано')}catch(x){alert(x.message)}};
  on('save',async()=>{const q=JSON.parse($('t').value);if(!q.prompt||!q.answer)throw Error('заполните prompt и answer');await set(id?R('questions/'+id):push(R('questions')),q);id=null;$('t').value=JSON.stringify(blank,null,1)});
  on('give',()=>set(R('hosts/'+$('h').value.trim()),true));
  on('take',()=>remove(R('hosts/'+$('h').value.trim())));
}

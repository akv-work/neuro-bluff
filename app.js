import config from './firebase-config.js';
import {initializeApp} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-app.js';
import {getAuth,onAuthStateChanged,signInAnonymously,signInWithEmailAndPassword,signOut} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-auth.js';
import {getDatabase,ref,get,set,update,remove,push,onValue} from 'https://www.gstatic.com/firebasejs/10.12.2/firebase-database.js';

/* ---------- подключение ---------- */
const fb=initializeApp(config),auth=getAuth(fb),db=getDatabase(fb);
const app=document.getElementById('app');
const R=p=>ref(db,p);
const read=async p=>(await get(R(p))).val();

/* ---------- утилиты ---------- */
const esc=s=>String(s??'').replace(/[&<>"']/g,c=>`&#${c.charCodeAt(0)};`);
const norm=s=>String(s).toLowerCase().replace(/ё/g,'е').replace(/[.,!?«»"']/g,'').replace(/\s+/g,' ').trim().slice(0,60);
const shuffle=a=>{for(let i=a.length-1;i>0;i--){const j=Math.random()*(i+1)|0;[a[i],a[j]]=[a[j],a[i]]}return a};
const count=o=>Object.keys(o||{}).length;
const $=id=>document.getElementById(id);
const LETTERS='АБВГДЕЖЗИК';
const MEDALS=['🥇','🥈','🥉'];

let uid,subs=[],timer,offset=0,S;
onValue(R('.info/serverTimeOffset'),s=>offset=s.val()||0);
const now=()=>Date.now()+offset;
const watch=(p,fn)=>subs.push(onValue(R(p),s=>fn(s.val()),e=>console.warn(p,e.message)));
const reset=()=>{subs.forEach(f=>f());subs=[];clearInterval(timer)};

/* тосты вместо alert */
function toast(msg,ok=false){
  const t=document.createElement('div');
  t.className='toast'+(ok?' ok':'');t.textContent=msg;
  document.body.append(t);
  requestAnimationFrame(()=>t.classList.add('show'));
  setTimeout(()=>{t.classList.remove('show');setTimeout(()=>t.remove(),300)},3400);
}
const on=(id,fn)=>{const e=$(id);if(e)e.onclick=async()=>{try{await fn()}catch(x){toast('Ошибка: '+(x?.message||x))}}};
/* копирование с fallback для http (clipboard API там недоступен) */
async function copyText(t){
  try{await navigator.clipboard.writeText(t);return true}
  catch(e){
    const ta=document.createElement('textarea');
    ta.value=t;ta.style.cssText='position:fixed;opacity:0';
    document.body.append(ta);ta.select();
    let ok=false;try{ok=document.execCommand('copy')}catch(e2){}
    ta.remove();return ok;
  }
}

/* ---------- маршрутизация ---------- */
onAuthStateChanged(auth,u=>{
  if(!u){
    signInAnonymously(auth).catch(e=>app.innerHTML=`<div class="card err"><b>Нет связи с Firebase.</b><br>${esc(e.message)}<br><small>Проверьте firebase-config.js и правила базы — см. README.</small></div>`);
    return;
  }
  uid=u.uid;route();
});
window.onhashchange=()=>uid&&route();
function route(){
  reset();
  const h=location.hash;
  (h==='#/admin'?admin():h==='#/host'?host():join())
    .catch(e=>app.innerHTML=`<div class="card err"><b>Ошибка:</b> ${esc(e?.message||e)}</div>`);
}

const role=async p=>{try{return !!await read(`${p}/${uid}`)}catch{return false}};

const RULES=`<details class="rules"><summary>Как играть</summary><ol>
<li>На экране вопрос про нейросети. Придумайте <b>ложный, но правдоподобный</b> ответ — цель, чтобы соперники поверили именно вам.</li>
<li>Затем найдите правду среди всех вариантов. Свой вариант выбрать нельзя.</li>
<li>Нашли правду: <b>+100</b>. Кто-то поверил вашему фейку: <b>+50</b> за каждого. Сами случайно написали правду: <b>+50</b>.</li>
<li>Среди вариантов прячется фейк «Нейросети» 🤖 — кто на него попался, дарит ей <b>+50</b>.</li>
<li>Один раз за игру можно сделать ставку: <b>+200</b> за правду, <b>−100</b> за ошибку.</li></ol></details>`;

/* ---------- экран входа игрока ---------- */
function join(){
  app.innerHTML=`<div class="hero"><h1>Обмани друзей.<br>Не дай обмануть себя.</h1>
  <p>Party-игра про NLP, CV и ML: придумайте правдоподобный фейк, найдите правду и переиграйте Нейросеть.</p></div>
  <div class="card">
    <label class="lbl">Код комнаты</label><input id="c" maxlength="4" placeholder="Например: K7X2" autocomplete="off">
    <label class="lbl">Ваше имя</label><input id="n" maxlength="20" placeholder="Как вас зовут">
    <button id="go" class="btn main xl">Войти в игру</button>
    <div id="resume-slot"></div>
  </div>${RULES}`;
  const c=$('c');
  c.value=(location.hash.split('/')[2]||localStorage.code||'').toUpperCase();
  $('n').value=localStorage.name||'';
  c.oninput=()=>c.value=c.value.toUpperCase().replace(/[^A-Z0-9]/g,'');
  on('go',async()=>{
    const code=c.value.trim(),name=$('n').value.trim();
    if(!name||!/^[A-Z0-9]{4}$/.test(code))throw Error('нужны имя и код комнаты из 4 символов');
    if(!await read(`rooms/${code}/meta`))throw Error('такой комнаты нет — проверьте код');
    await set(R(`rooms/${code}/players/${uid}`),{name});
    localStorage.code=code;localStorage.name=name;
    room(code,false).catch(e=>toast('Ошибка: '+e.message)); /* hash не меняем — иначе route() перерисует экран входа */
  });
  /* вернуться в последнюю комнату одним кликом */
  if(localStorage.code){
    $('resume-slot').innerHTML=`<button id="resume" class="btn ghost xl">Вернуться в комнату ${esc(localStorage.code)}</button>`;
    on('resume',async()=>{
      const code=localStorage.code;
      if(!await read(`rooms/${code}/meta`)){toast('Комната закрылась');localStorage.code='';$('resume-slot').innerHTML='';return}
      if(localStorage.name)await set(R(`rooms/${code}/players/${uid}`),{name:localStorage.name});
      room(code,false).catch(e=>toast('Ошибка: '+e.message));
    });
  }
}

/* ---------- вход для ведущего/админа ---------- */
function login(title){
  app.innerHTML=`<div class="card"><h1>${esc(title)}</h1>
  <label class="lbl">Почта</label><input id="em" type="email" placeholder="you@mail.com">
  <label class="lbl">Пароль</label><input id="pw" type="password" placeholder="••••••••">
  <button id="in" class="btn main xl">Войти</button>
  <p class="dim">Ваш UID: <code>${esc(uid)}</code> — передайте его админу, чтобы получить права.</p>
  <button id="out" class="btn ghost">Выйти</button></div>`;
  on('in',async()=>{await signInWithEmailAndPassword(auth,$('em').value,$('pw').value);toast('Вы вошли',true)});
  on('out',()=>signOut(auth));
}

/* ---------- создание комнаты ---------- */
async function host(){
  if(!await role('admins')&&!await role('hosts')){
    const u=auth.currentUser;
    if(u.isAnonymous)return login('Вход для ведущего');
    await set(R('users/'+uid),{email:u.email});
    return login('Попросите админа выдать вам права ведущего');
  }
  const total=Object.keys(await read('questions')||{}).length,old=localStorage.hostCode;
  app.innerHTML=`<div class="card"><h1>Новая игра</h1>
  ${total?'':`<div class="card err">В базе нет вопросов. Зайдите в <a href="#/admin">админку</a> и загрузите questions.json.</div>`}
  <label class="lbl">Сколько вопросов (в базе ${total})</label><input id="k" type="number" min="1" max="${total}" value="${Math.min(10,total||10)}">
  <label class="lbl">Сколько ботов-фейков добавляет «Нейросеть»</label>
  <select id="b">${[4,3,2,1,0].map(n=>`<option>${n}</option>`).join('')}</select>
  <label class="lbl">Ваше имя, если играете сами</label><input id="n" maxlength="20" placeholder="Ведущий-игрок">
  <button id="go" class="btn main xl">Создать комнату</button>
  <div id="back-slot"></div></div>`;
  if(old){
    $('back-slot').innerHTML=`<button id="back" class="btn ghost xl">Вернуться в комнату ${esc(old)}</button>`;
    on('back',async()=>{
      if(!await read(`rooms/${old}/meta`)){toast('Комната закрылась');localStorage.hostCode='';return}
      room(old,true).catch(e=>toast('Ошибка: '+e.message));
    });
  }
  on('go',async()=>{
    const k=Math.floor(+$('k').value);
    if(!(k>=1&&k<=total))throw Error(`выберите от 1 до ${total} вопросов`);
    const abc='ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
    let code;
    do code=Array.from({length:4},()=>abc[Math.random()*abc.length|0]).join('');
    while(await read(`rooms/${code}/meta`));
    await set(R(`rooms/${code}/meta`),{host:uid,bots:+$('b').value,count:k});
    await set(R(PUB(code)),{phase:'lobby'});
    const name=$('n').value.trim();
    if(name)await set(R(`rooms/${code}/players/${uid}`),{name});
    localStorage.hostCode=code;
    room(code,true).catch(e=>toast('Ошибка: '+e.message));
  });
}
const PUB=code=>`rooms/${code}/pub`;

/* ---------- комната ---------- */
async function room(code,isHost){
  reset();
  const P=`rooms/${code}`,meta=await read(P+'/meta');
  if(!meta||(isHost&&meta.host!==uid))return join();
  const Q=isHost?await read('questions')||{}:null;
  S={pub:{},players:{},answers:{},votes:{},mine:{}};
  let shown='',roundKey='',phaseSeen='',phaseAt=Date.now(),advanced='',busy=false,own=[];

  async function openRound(i,deck,gid){
    const g=gid??Date.now(),q=Q[deck[i]],r='r'+i;
    await set(R(P+'/secret'),{deck,i,gid:g});
    await update(R(P+'/pub'),{phase:'answer',r,n:deck.length,i,gid:g,q:{cat:q.cat,prompt:q.prompt,img:q.img||''},options:null,reveal:null,end:now()+90000});
  }
  async function toVote(){
    const {deck,i}=await read(P+'/secret'),q=Q[deck[i]],r='r'+i;
    const answers=await read(`${P}/answers/${r}`)||{},m=new Map();
    const entry=t=>{if(!m.has(t))m.set(t,{t,authors:[]});return m.get(t)};
    entry(norm(q.answer)).truth=true;
    for(const [u,a] of Object.entries(answers))entry(norm(a.text)).authors.push(u);
    let bots=meta.bots;
    for(const b of shuffle([...(q.bots||[])])){
      const t=norm(b);
      if(bots>0&&!m.has(t)){entry(t).bot=true;bots--}
    }
    const list=shuffle([...m.values()]);
    await set(R(P+'/secret/map'),list);
    if(list.length<2)return score(); /* голосовать не за что — сразу разбор */
    await update(R(P+'/pub'),{phase:'vote',options:list.map(o=>o.t),end:now()+60000});
  }
  async function score(){
    const {deck,i,map}=await read(P+'/secret'),q=Q[deck[i]],r='r'+i;
    if(!map)throw Error('данные раунда потеряны — нажмите «Дальше» ещё раз');
    const votes=await read(`${P}/votes/${r}`)||{};
    const sc={...S.pub.scores},used={...S.pub.betUsed},got=map.map(()=>[]);
    const add=(u,n)=>sc[u]=(sc[u]||0)+n;
    /* Firebase не хранит пустые массивы: authors может быть undefined */
    map.forEach(o=>{if(o.truth)(o.authors||[]).forEach(u=>add(u,50))});
    for(const [u,v] of Object.entries(votes)){
      const o=map[v.o];if(!o||(o.authors||[]).includes(u))continue;
      const bet=v.bet&&!used[u];if(bet)used[u]=true;
      got[v.o].push(u);
      if(o.truth)add(u,bet?200:100);
      else{if(bet)add(u,-100);(o.authors||[]).forEach(a=>add(a,50));if(o.bot)add('bot',50)}
    }    const name=u=>S.players[u]?.name||'игрок';
    const reveal={note:q.note||'',source:q.source||'',rows:map.map(o=>({t:o.t,truth:!!o.truth,by:[...(o.authors||[]).map(name),...(o.bot?['Нейросеть 🤖']:[])].join(', '),votes:'',empty:true}))};
    reveal.rows.forEach((row,k)=>{row.votes=got[k].map(name).join(', ')});
    await update(R(P+'/pub'),{phase:'reveal',reveal,scores:sc,betUsed:used});
  }
  async function restart(){
    await update(R(P+'/pub'),{phase:'lobby',r:null,gid:null,q:null,options:null,reveal:null,scores:null,betUsed:null,end:null});
    await remove(R(P+'/answers'));await remove(R(P+'/votes'));await remove(R(P+'/secret'));
    toast('Комната готова к новой игре',true);
  }
  async function next(){
    if(busy)return;
    const ph=S.pub.phase;
    if(ph===advanced)return; /* защита от двойного срабатывания таймера */
    busy=true;advanced=ph;
    try{
      if(ph==='lobby'){
        const deck=shuffle(Object.keys(Q)).slice(0,meta.count);
        if(!deck.length)throw Error('в базе нет вопросов');
        await openRound(0,deck);
      }
      else if(ph==='answer')await toVote();
      else if(ph==='vote')await score();
      else if(ph==='reveal'){
        const {deck,i,gid}=await read(P+'/secret');
        i+1<deck.length?await openRound(i+1,deck,gid):await update(R(P+'/pub'),{phase:'end'});
      }
    }catch(e){advanced='';phaseAt=Date.now();toast('Ошибка: '+e.message)}
    finally{busy=false}
  }

  /* --- подписки --- */
  watch(P+'/players',v=>{S.players=v||{};draw()});
  watch(P+'/pub',v=>{
    S.pub=v||{};
    /* сброс «моих ответов» при смене раунда ИЛИ при новой игре в той же комнате (gid) */
    const rk=`${S.pub.gid||''}:${S.pub.r||''}`;
    if(rk!==roundKey){
      roundKey=rk;S.mine={};
      own.forEach(f=>f());own=[];
      if(S.pub.r){
        own=[
          onValue(R(`${P}/answers/${S.pub.r}/${uid}`),s=>{S.mine.a=s.val()?.text;draw()}),
          onValue(R(`${P}/votes/${S.pub.r}/${uid}`),s=>{S.mine.v=s.val();draw()})
        ];
        subs.push(...own);
      }
    }
    if(S.pub.phase!==phaseSeen){phaseSeen=S.pub.phase;phaseAt=Date.now();advanced=''}
    draw();
  });
  if(isHost){ /* перерисовка нужна, чтобы панель «кто сдал» обновлялась по чужим ответам/голосам */
    watch(P+'/answers',v=>{S.answers=v||{};draw()});
    watch(P+'/votes',v=>{S.votes=v||{};draw()});
  }

  /* --- отрисовка --- */
  function draw(){
    const p=S.pub,me=S.players[uid],mine=S.mine;
    const key=[
      p.phase,p.r,p.gid,mine.a||'',mine.v?mine.v.o:'',mine.v&&mine.v.bet?1:0,!!me,
      count(S.players),p.betUsed&&p.betUsed[uid]?1:0,count(p.options||[]),
      isHost?`${count(S.answers[p.r])}/${count(S.votes[p.r])}`:'',
      JSON.stringify(p.scores||{})
    ].join('|');
    if(key===shown)return;shown=key;
    const typed=$('a')?.value||'';
    let h=`<div class="topbar"><div>Комната <b class="code">${code}</b></div><span id="info" class="info"></span></div>`;

    if(p.phase==='lobby'){
      h+=`<div class="card center"><p class="kicker">Код комнаты</p><div class="big-code">${code}</div>
      <p class="dim">Друзья открывают сайт и вводят этот код.</p>
      <button id="copy" class="btn ghost">Скопировать ссылку для друзей</button></div>${RULES}
      <h2>Игроки (${count(S.players)})</h2>
      <div class="players">${count(S.players)?Object.values(S.players).map(x=>`<span class="pill">${esc(x.name)}</span>`).join(''):'<span class="dim">Пока никого.</span>'}</div>
      ${isHost?'':'<p class="dim">Ждём, когда ведущий начнёт игру…</p>'}`;
    }

    if(p.q&&p.phase!=='end'&&p.phase!=='lobby'){
      h+=`<div class="card qcard"><div class="qmeta"><span class="chip ${esc(p.q.cat)}">${esc(p.q.cat)}</span>
      <span class="round">Раунд ${p.i+1} из ${p.n}</span><span class="timer"><span id="bar"></span></span></div>
      <div class="qtext">${esc(p.q.prompt)}</div>
      ${p.q.img?`<img class="qimg" src="${esc(p.q.img)}" alt="Картинка к вопросу">`:''}</div>`;
    }

    if(p.phase==='answer'){
      if(me){
        h+=mine.a
          ?`<div class="card ok-card">Ответ принят: <b>${esc(mine.a)}</b>. Ждём остальных…</div>`
          :`<div class="card"><p class="kicker">Придумайте правдоподобный ложный ответ</p>
            <input id="a" maxlength="60" placeholder="Что бы вы соврали?"><button id="send" class="btn main xl">Отправить</button></div>`;
      }else h+=`<p class="dim">Вы ведущий-наблюдатель: игроки сейчас придумывают ответы.</p>`;
    }

    if(p.phase==='vote'){
      if(me){
        if(mine.v)h+=`<div class="card ok-card">Голос принят${mine.v.bet?' (со ставкой)':''}. Ждём остальных…</div>`;
        else{
          const canBet=!p.betUsed?.[uid];
          h+=`<div class="card"><p class="kicker">Где правда?</p>
          ${mine.a?`<p class="dim">Ваш вариант: <b>${esc(mine.a)}</b> — его выбрать нельзя.</p>`:''}
          ${canBet?`<label class="bet"><input type="checkbox" id="bet"><span>Ставка (1 раз за игру): +200 за правду, −100 за ошибку</span></label>`:''}</div>
          <div class="opts">${(p.options||[]).map((t,k)=>{
            const isOwn=t===mine.a;
            return `<button class="opt" data-o="${k}" ${isOwn?'disabled':''}><span class="ol">${LETTERS[k]||k+1}</span><span>${esc(t)}</span>${isOwn?'<em>ваш</em>':''}</button>`;
          }).join('')}</div>`;
        }
      }else h+=`<p class="dim">Игроки выбирают, где правда.</p>`;
    }

    if(p.phase==='reveal'){
      h+=`<h2>Разбор раунда</h2>`+(p.reveal?.rows||[]).map(r=>`
      <div class="card reveal-row${r.truth?' truth':''}">
        <div class="rr-head"><b>${esc(r.t)}</b>${r.truth?'<span class="badge truth-badge">правда</span>':`<span class="badge fake-badge">фейк${r.by?' · '+esc(r.by):''}</span>`}</div>
        <p class="dim">${r.votes?'Выбрали: '+esc(r.votes):'Никто не выбрал.'}</p>
      </div>`).join('')+
      (p.reveal?.note?`<div class="card note-card"><p>${esc(p.reveal.note)}</p><p class="src">${esc(p.reveal.source||'')}</p></div>`:'');
    }

    if(p.phase==='reveal'||p.phase==='end'){
      const rows=[
        ...Object.values(S.players).length?Object.entries(S.players).map(([u,x])=>({n:x.name,s:p.scores?.[u]||0,u})):Object.keys(p.scores||{}).filter(k=>k!=='bot').map(k=>({n:'игрок',s:p.scores[k],u:k})),
        {n:'🤖 Нейросеть',s:p.scores?.bot||0,u:'bot'}
      ].sort((a,b)=>b.s-a.s);
      const winner=rows[0];
      h+=`<h2>${p.phase==='end'?'Итоги игры':'Счёт'}</h2><div class="scores">`+rows.map((r,i)=>
        `<div class="card score-row${r.u===uid?' me':''}"><span class="pos">${MEDALS[i]||i+1}</span><span class="nm">${esc(r.n)}</span><b class="pt">${r.s}</b></div>`).join('')+`</div>`;
      if(p.phase==='end'){
        if(winner&&winner.u===uid)h+=`<div class="card ok-card center"><b>Вы победили! 🎉</b></div>`;
        h+=isHost
          ?`<div class="end-actions"><button id="restart" class="btn main xl">Играть снова</button><button id="newroom" class="btn ghost xl">Новая комната</button></div>`
          :`<p class="dim center">Игра окончена — ведущий может начать новую партию.</p>`;
      }
    }

    /* панель ведущего: кто сдал */
    if(isHost&&(p.phase==='answer'||p.phase==='vote')){
      const src=p.phase==='answer'?S.answers[p.r]:S.votes[p.r];
      const doneN=count(src);
      h+=`<div class="card host-panel"><p class="kicker">Панель ведущего — сдали ${doneN} из ${count(S.players)}</p>
      <div class="players">${count(S.players)?Object.entries(S.players).map(([u,x])=>`<span class="pill${src&&src[u]?' done':''}">${esc(x.name)}${src&&src[u]?' ✓':''}</span>`).join(''):'<span class="dim">В комнате нет игроков.</span>'}</div></div>`;
    }

    if(isHost&&p.phase==='lobby')h+=`<button id="next" class="btn main xl">Начать игру</button>`;
    else if(isHost&&p.phase!=='end')h+=`<button id="next" class="btn main xl">Дальше</button>`;

    app.innerHTML=h;
    on('next',next);
    on('restart',restart);
    on('newroom',()=>location.hash='#/host');
    on('copy',async()=>{
      const ok=await copyText(location.href.split('#')[0]+'#/play/'+code);
      $('copy').textContent=ok?'Ссылка скопирована ✓':'Скопируйте адрес из строки браузера';
    });
    const a=$('a');
    if(a){a.value=typed;a.onkeydown=e=>{if(e.key==='Enter')$('send')?.click()};a.focus()}
    on('send',async()=>{
      const t=norm($('a').value);
      if(!t)throw Error('введите вариант');
      await set(R(`${P}/answers/${p.r}/${uid}`),{text:t});
    });
    app.querySelectorAll('[data-o]').forEach(b=>b.onclick=async()=>{
      try{await set(R(`${P}/votes/${p.r}/${uid}`),{o:+b.dataset.o,bet:!!$('bet')?.checked})}
      catch(e){toast('Ошибка: '+e.message)}
    });
  }

  /* --- таймер и автоход ведущего --- */
  timer=setInterval(()=>{
    const p=S.pub,bar=$('bar'),info=$('info');
    const active=p.phase==='answer'||p.phase==='vote';
    if(!active)return;
    const total=p.phase==='answer'?90:60;
    const left=Math.max(0,Math.ceil((p.end-now())/1000));
    if(bar){
      bar.style.width=Math.min(100,Math.max(0,left/total*100))+'%';
      bar.classList.toggle('low',left<=10);
    }
    if(info)info.textContent=`⏱ ${left} с`;
    if(!isHost)return;
    const done=count((p.phase==='answer'?S.answers:S.votes)[p.r]);
    if(info)info.textContent+=` · сдали ${done}/${count(S.players)}`;
    const everyone=count(S.players)>0&&done>=count(S.players);
    if((left<=0||(everyone&&Date.now()-phaseAt>2000))&&!busy&&p.phase!==advanced)next();
  },1000);
}

/* ---------- админка ---------- */
async function admin(){
  if(!await role('admins'))return login('Вход для админа');
  const F=[['prompt','Вопрос'],['answer','Правильный ответ'],['b0','Ложный ответ 1'],['b1','Ложный ответ 2'],['b2','Ложный ответ 3'],['b3','Ложный ответ 4'],['note','Пояснение после раунда'],['source','Источник (автор, год, arXiv)'],['img','Картинка — путь или URL (можно оставить пустым)']];
  app.innerHTML=`<div class="card"><h1 id="title">Новый вопрос</h1>
  <label class="lbl">Тема</label><select id="cat"><option>CV</option><option>NLP</option><option>ML</option></select>
  ${F.map(([k,l])=>`<label class="lbl">${l}</label><input id="${k}">`).join('')}
  <button id="save" class="btn main xl">Сохранить вопрос</button></div>
  <h2>Вопросы</h2>
  <div class="card"><label class="lbl">Загрузить из JSON-файла (questions.json)</label><input id="f" type="file" accept=".json"></div>
  <div id="list"></div>
  <h2>Ведущие</h2><div id="users"></div>`;
  let id=null,Q={},U={},H={};
  const fill=q=>{
    $('cat').value=q.cat||'CV';
    F.forEach(([k])=>$(k).value=(k[0]==='b'&&k.length===2?q.bots?.[k[1]]:q[k])||'');
    $('title').textContent=id?'Изменить вопрос':'Новый вопрос';
  };
  const people=()=>$('users').innerHTML=Object.entries(U).map(([k,u])=>`<div class="card list-item"><span class="grow">${esc(u.email)}<br><code>${esc(k)}</code></span><button class="btn" data-u="${esc(k)}">${H[k]?'Забрать права':'Сделать ведущим'}</button></div>`).join('')||'<p class="dim">Пусто. Добавьте человека в Firebase Authentication, затем он должен один раз зайти на страницу «Ведущий».</p>';
  watch('users',v=>{U=v||{};people()});
  watch('hosts',v=>{H=v||{};people()});
  watch('questions',v=>{
    Q=v||{};
    $('list').innerHTML=`<p class="dim">Всего вопросов: ${Object.keys(Q).length}</p>`+Object.entries(Q).map(([k,q])=>`<div class="card list-item"><span class="grow"><span class="chip ${esc(q.cat)}">${esc(q.cat)}</span> ${esc(q.prompt)}</span><span><button class="btn" data-e="${esc(k)}">Изменить</button> <button class="btn" data-d="${esc(k)}">Удалить</button></span></div>`).join('');
  });
  $('users').onclick=e=>{const k=e.target.dataset.u;if(k)(H[k]?remove(R('hosts/'+k)):set(R('hosts/'+k),true)).catch(x=>toast('Ошибка: '+x.message))};
  $('list').onclick=e=>{
    const d=e.target.dataset;
    if(d.e){id=d.e;fill(Q[id]);scrollTo(0,0)}
    if(d.d&&confirm('Удалить вопрос?'))remove(R('questions/'+d.d)).catch(x=>toast('Ошибка: '+x.message));
  };
  $('f').onchange=async e=>{
    try{await update(R('questions'),JSON.parse(await e.target.files[0].text()));toast('Вопросы загружены',true)}
    catch(x){toast('Ошибка: '+x.message)}
  };
  on('save',async()=>{
    const v=k=>$(k).value.trim();
    const q={cat:v('cat'),prompt:v('prompt'),answer:v('answer'),bots:['b0','b1','b2','b3'].map(v).filter(Boolean),note:v('note'),source:v('source'),img:v('img')};
    if(!q.prompt||!q.answer)throw Error('заполните вопрос и правильный ответ');
    if(q.bots.length<2)throw Error('добавьте хотя бы 2 ложных ответа');
    await set(id?R('questions/'+id):push(R('questions')),q);
    id=null;fill({});
    toast('Вопрос сохранён',true);
  });
}

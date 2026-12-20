/* Duo Brew Book: the app's logic.
   Sections: settings & lists → storage (talks to Supabase) → drawing → screens → voice → log form → detail → start-up */

const DRINKS=["Espresso","Doppio+","Coffee","Coffee Crema","Long coffee","Americano","Drip coffee","Cappuccino","Caffè latte","Latte macchiato","Flat white","Cortado","Iced coffee","Iced latte","Cold brew","Cold Americano","Cold foam drink","Hot milk","Other"];
const STATUS={trying:"Testing",keeper:"Keeper",saved:"Saved",nope:"Not again"};
/* Who's in the household. The real names live in the database (app_settings → "household"),
   not in this public code. These placeholders only show until the first sync. */
let PEOPLE=["Person 1","Person 2","Guest"];
let PROFILES={P1:"Person 1",P2:"Person 2",P3:"Open"};
function setHousehold(h){
  if(!h||!Array.isArray(h.people)||!h.people.length)return;
  PEOPLE=[...h.people.filter(n=>n&&n!=="Guest"),"Guest"];
  PROFILES={P1:"Open",P2:"Open",P3:"Open",...(h.profiles||{})};
}
try{setHousehold(JSON.parse(localStorage.getItem("duo.household")||"null"))}catch(e){}
const profLabel=p=>p?(PROFILES[p]&&PROFILES[p]!=="Open"?`${PROFILES[p]} (${p})`:p):"";
const TASTES=[["sour","Sour"],["bitter","Bitter"],["weak","Weak / watery"],["strong","Too strong"],["thin","Thin body"],["rich","Rich body"],["burnt","Burnt / ashy"],["milky","Too milky"],["notmilky","Needs more milk"],["foamy","Too foamy"],["flat","Foam too flat"],["sweet","Too sweet"],["notsweet","Not sweet enough"],["cool","Not hot enough"],["balanced","Balanced"]];
const tasteName=k=>(TASTES.find(t=>t[0]===k)||[k,k])[1];
const FROTH=["None","Light","Medium","Thick"];
const SIZES=["","Small","Medium","Large"];
const KINDS={bean:{many:"Whole beans",one:"whole bean coffee"},ground:{many:"Pre-ground coffee",one:"pre-ground coffee"},milk:{many:"Milks",one:"milk"},sweet:{many:"Sweeteners",one:"sweetener"},drink:{many:"Your drinks",one:"drink"}};
const allDrinks=()=>{const mine=state.pantry.filter(p=>p.kind==="drink").map(p=>p.name).filter(n=>!DRINKS.includes(n)).sort((a,b)=>a.localeCompare(b));return [...DRINKS.slice(0,-1),...mine,"Other"]};
const isCold=b=>b.temp==="cold"||b.temp==="iced";
const coldDrink=d=>/iced|cold/i.test(d||"");
function suggest(b){
  const t=b.tastes||[],out=[],gr=b.source==="ground",g=gr?0:+b.grind||0,st=gr?0:+b.strength||0,sz=+b.size||0,fr=+b.froth||0,has=k=>t.includes(k);
  const smaller=sz>1?{text:`Go down a cup size (${SIZES[sz]} → ${SIZES[sz-1]})`,apply:{size:sz-1}}:null,bigger=sz&&sz<3?{text:`Go up a cup size (${SIZES[sz]} → ${SIZES[sz+1]})`,apply:{size:sz+1}}:null;
  if(has("sour")){if(gr)out.push({text:"Pre-ground can't be reground. Try the bean hopper or a darker roast"});else out.push(g>1?{text:`Grind one step finer (${g} → ${g-1})`,apply:{grind:g-1}}:{text:"Grind one step finer"});}
  if(has("bitter")||has("burnt")){if(gr)out.push(bigger||{text:"Try a lighter-roast pre-ground"});else{out.push(g&&g<13?{text:`Grind one step coarser (${g} → ${g+1})`,apply:{grind:g+1}}:{text:"Grind one step coarser"});if(st>1)out.push({text:`Drop strength (${st} → ${st-1})`,apply:{strength:st-1}});}}
  if(has("weak")||has("thin")){if(st&&st<4)out.push({text:`Raise strength (${st} → ${st+1})`,apply:{strength:st+1}});if(smaller)out.push(smaller);else if(gr)out.push({text:"Pre-ground runs weaker. Try the bean hopper at a higher strength"});}
  if(has("strong")){if(st>1)out.push({text:`Lower strength (${st} → ${st-1})`,apply:{strength:st-1}});else out.push(bigger||{text:"Add a little hot water or milk"});}
  if(has("milky"))out.push({text:"Use less milk, or try a smaller milk drink like a cortado or flat white"});
  if(has("notmilky"))out.push({text:"Use more milk, or try a latte or latte macchiato"});
  if(has("foamy")&&fr>1)out.push({text:`Less froth (${FROTH[fr]} → ${FROTH[fr-1]})`,apply:{froth:fr-1}});
  if(has("flat")&&fr<3)out.push({text:`More froth (${FROTH[fr]} → ${FROTH[fr+1]})`,apply:{froth:fr+1}});
  if(has("sweet"))out.push({text:b.sweet?`Cut back on the ${b.sweet}`:"Try it with less sweetener"});
  if(has("notsweet"))out.push({text:b.sweet?`A little more ${b.sweet}`:"Try a sweetener or a sweeter milk like oat"});
  if(has("cool"))out.push({text:"Pre-warm the cup with hot water, and check the coffee temperature setting in the menu"});
  if(has("balanced")&&!out.length)out.push({text:"Nailed it. Worth saving to a profile."});
  return out;
}
const state={tab:"log",brews:[],pantry:[],filter:"all",drink:"",temp:"all",who:"all",loading:false,stale:false,readonly:false};
const dictation=null; // voice comes from the iPhone keyboard's own mic button
const $=s=>document.querySelector(s);
const esc=s=>String(s??"").replace(/[&<>"']/g,c=>({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
const uid=()=>Date.now().toString(36)+Math.random().toString(36).slice(2,7);
function lsWho(){try{return localStorage.getItem("duo.who")}catch(e){return null}}

/* ---------- storage ----------
   The shared log lives in Supabase. The app talks to it through three database
   functions (load_all, save_item, delete_item), each of which checks the household
   passcode first. A copy is also kept on the phone so the app opens instantly
   and still shows your log with no signal. */
const CFG=window.DUO_CONFIG||{};
let pass=null;try{pass=localStorage.getItem("duo.pass")}catch(e){}
let writeSeq=0,syncing=false;
function lsGet(k){try{return JSON.parse(localStorage.getItem(k)||"[]")}catch(e){return[]}}
function lsSet(k,v){try{localStorage.setItem(k,JSON.stringify(v))}catch(e){}}
function loadLocal(){state.brews=lsGet("duo.brews");state.pantry=lsGet("duo.pantry")}
function cacheLocal(){lsSet("duo.brews",state.brews);lsSet("duo.pantry",state.pantry)}
async function rpc(fn,args){
  const r=await fetch(`${CFG.supabaseUrl}/rest/v1/rpc/${fn}`,{method:"POST",headers:{"Content-Type":"application/json",apikey:CFG.supabaseKey},body:JSON.stringify(args)});
  const txt=await r.text();let body=null;try{body=txt?JSON.parse(txt):null}catch(e){}
  if(!r.ok){const err=new Error((body&&body.message)||r.statusText||"Request failed");err.code=body&&body.code;throw err}
  return body;
}
const isWrongPass=e=>e&&(e.code==="28P01"||/wrong passcode/i.test(e.message||""));
function applyData(d){
  state.brews=(d&&d.brews)||[];state.pantry=(d&&d.pantry)||[];
  if(d&&d.household){setHousehold(d.household);try{localStorage.setItem("duo.household",JSON.stringify(d.household))}catch(e){}}
  state.loading=false;state.stale=false;cacheLocal();showStatus();render();
}
/* The outbox: every change is queued on the phone first, then sent. If there's no
   signal, it stays queued and is retried on the next sync, so nothing gets lost. */
let outbox=lsGet("duo.outbox"),flushing=null;
function queue(op){outbox=outbox.filter(x=>!(x.kind===op.kind&&x.id===op.id));outbox.push(op);lsSet("duo.outbox",outbox)}
function flushOutbox(){
  if(flushing)return flushing;
  flushing=(async()=>{
    while(outbox.length&&pass){
      const op=outbox[0];
      try{
        if(op.op==="save")await rpc("save_item",{p_pass:pass,p_table:op.kind,p_id:op.id,p_item:op.obj});
        else await rpc("delete_item",{p_pass:pass,p_table:op.kind,p_id:op.id});
      }catch(e){if(isWrongPass(e))forgetPass();return false}
      outbox=outbox.filter(x=>x!==op);lsSet("duo.outbox",outbox);
    }
    return true;
  })().finally(()=>{flushing=null});
  return flushing;
}
function showStatus(){if(outbox.length)flash(`${outbox.length} waiting to sync`);else if(!state.stale)flash("Shared · synced",true)}
async function pull(){
  if(!pass||syncing)return;syncing=true;
  try{
    await flushOutbox();
    const seq=writeSeq;const d=await rpc("load_all",{p_pass:pass});
    // Only take the shared copy if nothing is still waiting to be sent from this phone.
    if(seq===writeSeq&&!outbox.length)applyData(d);else{state.stale=false;showStatus()}
  }
  catch(e){if(isWrongPass(e)){forgetPass("The passcode changed. Enter the new one to keep syncing.");return}
    state.loading=false;state.stale=true;flash(outbox.length?`Offline · ${outbox.length} waiting`:"Offline · saved copy");render()}
  finally{syncing=false}
}
async function save(kind,obj){
  const list=kind==="brew"?state.brews:state.pantry;
  const i=list.findIndex(x=>x.id===obj.id); if(i>=0)list[i]=obj;else list.push(obj);
  writeSeq++;cacheLocal();queue({op:"save",kind,id:obj.id,obj});render();
  const ok=await flushOutbox();showStatus();return ok;
}
async function remove(kind,id){
  if(kind==="brew")state.brews=state.brews.filter(b=>b.id!==id);else state.pantry=state.pantry.filter(p=>p.id!==id);
  writeSeq++;cacheLocal();queue({op:"delete",kind,id});render();
  const ok=await flushOutbox();showStatus();return ok;
}
function flash(msg,ok){const s=$("#sync");s.querySelector("span").textContent=msg;s.classList.toggle("ok",!!ok)}
let toastTimer;
function toast(msg){$("#toastHost").innerHTML=`<div class="toast" role="status">${esc(msg)}</div>`;clearTimeout(toastTimer);toastTimer=setTimeout(()=>{$("#toastHost").innerHTML=""},2600)}
function forgetPass(msg){pass=null;try{localStorage.removeItem("duo.pass");localStorage.removeItem("duo.household")}catch(e){}flash("Locked");askPass(msg)}
function askPass(msg){
  $("#sheetHost").innerHTML=`<div class="sheet-bg"><form class="sheet" id="passForm" novalidate><div class="grab"></div>
   <header><h2>Welcome to Duo Brew Book</h2></header>
   <p class="lead" style="margin-top:8px">Enter your household passcode to open the shared log. You only do this once on each phone.</p>
   <div class="card"><label class="field"><span>Passcode</span><input id="pass" type="password" autocomplete="current-password" autocapitalize="off" autocorrect="off" spellcheck="false"></label>
   ${msg?`<p class="err" role="alert">${esc(msg)}</p>`:""}</div>
   <div class="actions"><button class="btn primary grow" type="submit">Open the log</button></div></form></div>`;
  $("#passForm").addEventListener("submit",async e=>{e.preventDefault();const v=$("#pass").value.trim();if(!v){$("#pass").focus();return}
    const btn=e.target.querySelector("button");btn.disabled=true;btn.textContent="Checking…";
    try{const d=await rpc("load_all",{p_pass:v});pass=v;try{localStorage.setItem("duo.pass",v)}catch(x){}
      $("#sheetHost").innerHTML="";applyData(d);startPolling();toast("You're in. Happy brewing!")}
    catch(err){askPass(isWrongPass(err)?"That passcode didn't match. Try again.":"Couldn't reach the log. Check your signal and try again.")}});
  setTimeout(()=>{const p=$("#pass");p&&p.focus()},60);
}
let polling=false;
function startPolling(){if(polling)return;polling=true;
  setInterval(()=>{if(!document.hidden)pull()},20000);
  document.addEventListener("visibilitychange",()=>{if(!document.hidden)pull()});
}

/* ---------- drawing ---------- */
let svgN=0;
const STAR=(on)=>`<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M12 2.8l2.8 5.8 6.3.9-4.6 4.4 1.1 6.3L12 17.2l-5.6 3 1.1-6.3L2.9 9.5l6.3-.9z" fill="${on?"var(--butter)":"none"}" stroke="${on?"var(--butter)":"var(--line)"}" stroke-width="2" stroke-linejoin="round"/></svg>`;
const BEAN=(on)=>`<svg viewBox="0 0 12 16" aria-hidden="true"><ellipse cx="6" cy="8" rx="5" ry="7" fill="${on?"var(--espresso)":"none"}" stroke="var(--espresso)" stroke-width="1.4"/><path d="M6.5 1.8 Q3.5 8 6.5 14.2" fill="none" stroke="${on?"var(--surface)":"var(--espresso)"}" stroke-width="1.2"/></svg>`;
const starsHTML=n=>`<span class="stars" aria-label="${n||0} of 5 stars">${[1,2,3,4,5].map(i=>STAR(i<=n)).join("")}</span>`;
const beansHTML=n=>`<span class="beans" aria-label="Strength ${n} of 4">${[1,2,3,4].map(i=>BEAN(i<=n)).join("")}</span>`;
const avHTML=w=>{const i=Math.max(0,PEOPLE.indexOf(w));return `<span class="av p${i}" aria-hidden="true">${esc((w||"?")[0])}</span>`};
function partsOf(b){
  let p=[["espresso",+b.coffeeMl||0],["water",+b.waterMl||0],["milk",+b.milkMl||0],["foam",(+b.froth||0)*18]];
  const g=GUIDE.find(x=>x[0].toLowerCase()===(b.drink||"").toLowerCase().replace(/^iced /,"caffè ").replace("caffè caffè","caffè"))||GUIDE.find(x=>(b.drink||"").toLowerCase().includes(x[0].toLowerCase().replace("caffè ","")));
  if(!p.some(x=>x[1]))p=g?g[2].map(x=>[x[0],x[1]]):[["espresso",40]].concat(b.milk?[["milk",150]]:[]);
  else if(b.milk&&!(+b.milkMl))p[2]=["milk",150];
  const f=[1,.72,1,1.3][+b.size||0];
  return p.filter(x=>x[1]>0).map(x=>[x[0],x[1]*f]);
}
function cupSVG(parts,cold,o={}){
  const id="cl"+(++svgN), tot=parts.reduce((a,p)=>a+p[1],0), cap=cold?340:280;
  const top=cold?10:20,bottom=cold?62:60, fill=tot?Math.min(.9,Math.max(.38,tot/cap)):0;
  const body=cold?"M12 8 H50 L46 60 Q45.6 64 41.5 64 H20.5 Q16.4 64 16 60 Z":"M10 18 H50 V44 Q50 62 33 62 H27 Q10 62 10 44 Z";
  const H=(bottom-top)*fill; let y=bottom+3, layers="";
  parts.forEach(([k,ml])=>{const h=H*ml/tot;y-=h;layers+=`<rect x="0" y="${y.toFixed(1)}" width="64" height="${(h+.8).toFixed(1)}" fill="var(--${k})"/>`});
  let extra="";
  if(cold&&tot)[[18,y-3,-14],[30,y+2,9],[38,y-5,-4]].forEach(([x,yy,r])=>extra+=`<rect x="${x}" y="${yy.toFixed(1)}" width="10" height="10" rx="2.6" transform="rotate(${r} ${x+5} ${(yy+5).toFixed(1)})" fill="var(--ice-cube)" fill-opacity=".85" stroke="var(--ink)" stroke-opacity=".2"/>`);
  const straw=cold?`<path d="M28 56 L36 -2 L44 -2" fill="none" stroke="var(--accent)" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"/>`:"";
  const handle=cold?"":`<path d="M50 24 h3.5 a8 8 0 0 1 0 16 H50" fill="none" stroke="var(--ink)" stroke-width="2.8"/>`;
  const steam=!cold&&o.steam?`<g class="steam" fill="none" stroke="var(--muted)" stroke-width="2.2" stroke-linecap="round"><path d="M24 13 q-4 -5 0 -10 q4 -5 0 -10"/><path d="M36 13 q-4 -5 0 -10 q4 -5 0 -10"/></g>`:"";
  return `<svg class="cupsvg" viewBox="0 -14 66 80" aria-hidden="true">${steam}<defs><clipPath id="${id}"><path d="${body}"/></clipPath></defs><path d="${body}" fill="var(--glass)"/><g clip-path="url(#${id})">${layers}${extra}${straw}</g>${handle}<path d="${body}" fill="none" stroke="var(--ink)" stroke-width="2.8" stroke-linejoin="round"/>${cold?`<path d="M36 -2 L44 -2" stroke="var(--accent)" stroke-width="3.2" stroke-linecap="round"/>`:""}</svg>`;
}
const brewCup=(b,o)=>cupSVG(partsOf(b),isCold(b),o);
const fmtDay=ts=>{const d=new Date(ts),t=new Date();const y=new Date(t);y.setDate(t.getDate()-1);
  if(d.toDateString()===t.toDateString())return "Today";if(d.toDateString()===y.toDateString())return "Yesterday";
  return d.toLocaleDateString(undefined,{weekday:"long",month:"short",day:"numeric"})};
const fmtTime=ts=>new Date(ts).toLocaleTimeString(undefined,{hour:"numeric",minute:"2-digit"});
function specs(b){
  const s=[],gr=b.source==="ground";
  if(+b.size)s.push(`${SIZES[b.size]} cup`);
  if(!gr&&b.grind)s.push(`Grind <span class="mono">${esc(b.grind)}</span>`);
  if(b.coffeeMl)s.push(`<span class="mono">${esc(b.coffeeMl)}</span> ml coffee`);
  if(b.waterMl)s.push(`<span class="mono">${esc(b.waterMl)}</span> ml water`);
  if(b.milkMl||b.milk)s.push(`${b.milkMl?`<span class="mono">${esc(b.milkMl)}</span> ml `:""}${esc(b.milk||"milk")}`);
  if(+b.froth)s.push(`${FROTH[b.froth].toLowerCase()} froth`);
  if(b.sweet)s.push(`${esc(b.sweet)}${b.sweetAmt?` ${esc(b.sweetAmt)}`:""}`);
  if(gr)s.push(`Pre-ground${b.ground?`: ${esc(b.ground)}`:""}`);else if(b.bean)s.push(esc(b.bean));
  return s.join(" · ");
}

/* ---------- screens ---------- */
function greeting(){const h=new Date().getHours();return h<12?"Good morning":h<17?"Good afternoon":"Good evening"}
function viewLog(){
  const all=state.brews,sorted=[...all].sort((a,b)=>b.ts-a.ts),last=sorted[0];
  const who=lsWho(); const testing=all.filter(b=>b.status==="trying").length;
  const rated=all.filter(b=>b.rating),avg=rated.length?(rated.reduce((a,b)=>a+b.rating,0)/rated.length).toFixed(1):"–";
  const today=all.filter(b=>new Date(b.ts).toDateString()===new Date().toDateString()).length;
  let h=`<section class="hero"><div><p class="hi">${greeting()}${who&&who!=="Guest"?`, ${esc(who)}`:""}.</p>
    <p class="sub">${last?`Last up: ${esc(last.who?last.who+"'s ":"")}${esc((last.drink||"").toLowerCase())}, ${esc(fmtDay(last.ts).toLowerCase())} at ${esc(fmtTime(last.ts))}.`:"What are we brewing today?"}</p></div>
    ${last?brewCup(last,{steam:true}):cupSVG([["espresso",60],["milk",160],["foam",30]],false,{steam:true})}
    ${state.readonly?"":`<div class="last"><button class="hbtn" type="button" data-say="1"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><rect x="9" y="3" width="6" height="11" rx="3"/><path d="M5 11a7 7 0 0 0 14 0M12 18v3"/></svg>Say a brew</button>${last?`<button class="hbtn ghost" type="button" data-again="${esc(last.id)}">Make that again</button>`:""}</div>`}
  </section>
  <div class="tally"><div><b>${today}</b><span>today</span></div><div><b>${testing}</b><span>still testing</span></div><div><b>${avg}</b><span>avg stars</span></div></div>`;
  if(state.stale)h+=`<div class="banner">Can't reach your shared log right now. You're seeing the copy saved on this phone.</div>`;
  let list=sorted;
  if(state.filter!=="all")list=list.filter(b=>b.status===state.filter);
  if(state.drink)list=list.filter(b=>b.drink===state.drink);
  if(state.who!=="all")list=list.filter(b=>(b.who||"")===state.who);
  if(state.temp!=="all")list=list.filter(b=>(state.temp==="cold")===isCold(b));
  const drinksUsed=[...new Set(all.map(b=>b.drink))];
  h+=`<div class="filters"><div class="scroller" role="group" aria-label="Whose drink and temperature">${[["all","Everyone"],...PEOPLE.map(x=>[x,x])].map(([k,l])=>`<button class="chip" type="button" data-who="${k}" aria-pressed="${state.who===k}">${k!=="all"?avHTML(k):""}${l}</button>`).join("")}<span class="sep"></span>${[["hot","Hot"],["cold","Cold"]].map(([k,l])=>`<button class="chip" type="button" data-temp="${k}" aria-pressed="${state.temp===k}">${l}</button>`).join("")}</div>
  <div class="scroller" role="group" aria-label="Status">${[["all","All brews"],["trying","Testing"],["keeper","Keepers"],["saved","Saved"],["nope","Not again"]].map(([k,l])=>`<button class="chip" type="button" data-filter="${k}" aria-pressed="${state.filter===k}">${l}</button>`).join("")}</div>`;
  if(drinksUsed.length>1)h+=`<select id="drinkFilter" aria-label="Filter by drink"><option value="">Every drink</option>${drinksUsed.map(d=>`<option value="${esc(d)}" ${d===state.drink?"selected":""}>${esc(d)}</option>`).join("")}</select>`;
  h+=`</div>`;
  if(!all.length)return h+`<div class="empty">${cupSVG([],false)}<div><h3>${state.loading?"Pouring your log…":"Your cup's empty"}</h3><p>Make a drink, then tap <b>Log a brew</b> or <b>Say a brew</b>. Everything starts as <b>Testing</b>, so nothing has to go on the machine until you're sure.</p></div></div>`;
  if(!list.length)return h+`<div class="empty">${cupSVG([],true)}<div><h3>Nothing here</h3><p>No brews match these filters.</p></div></div>`;
  let day="";
  list.forEach(b=>{const d=fmtDay(b.ts);if(d!==day){if(day)h+=`</div></section>`;day=d;h+=`<section class="day"><div class="label">${esc(d)}</div><div class="list">`}h+=card(b)});
  return h+`</div></section>`;
}
function card(b){
  const c=isCold(b),sp=specs(b);
  return `<button class="brew ${c?"tone-cold":"tone-hot"}" type="button" data-open="${esc(b.id)}"><div class="cupwrap">${brewCup(b)}</div><div class="body">
    <div class="row"><h3>${esc(b.drink)}</h3><span class="stamp s-${esc(b.status)}">${b.status==="saved"&&b.profile?"Saved · "+esc(PROFILES[b.profile]==="Open"?b.profile:PROFILES[b.profile]):(STATUS[b.status]||"")}</span></div>
    <div class="meta">${b.who?`${avHTML(b.who)}${esc(b.who)} ·`:""} ${esc(fmtTime(b.ts))} <span class="temp ${c?"cold":"hot"}">${c?"Cold":"Hot"}</span></div>
    <div class="row">${b.rating?starsHTML(b.rating):`<span class="specs">Not rated yet</span>`}${b.strength&&b.source!=="ground"?beansHTML(+b.strength):""}</div>
    ${sp?`<div class="specs">${sp}</div>`:""}
    ${(b.tastes||[]).length?`<div class="tastes">${b.tastes.map(t=>`<span>${esc(tasteName(t))}</span>`).join("")}</div>`:""}
    ${b.notes?`<div class="note">“${esc(b.notes)}”</div>`:""}
  </div></button>`;
}
function viewShort(){
  let h=`<h2>On the machine</h2><p class="lead">The Duo's three profiles. Mark a brew as saved once you actually store it.</p><div class="profiles">`;
  ["P1","P2","P3"].forEach(p=>{const on=state.brews.filter(b=>b.status==="saved"&&b.profile===p).sort((a,b)=>b.ts-a.ts);
    h+=`<div class="slot"><div class="who">${PROFILES[p]!=="Open"?avHTML(PROFILES[p]):`<span class="av p2">3</span>`}${esc(PROFILES[p])}<span class="label" style="margin-left:auto">${p}</span></div>${on.length?on.map(b=>`<p><b>${esc(b.drink)}</b>${b.strength&&b.source!=="ground"?` ${beansHTML(+b.strength)}`:""}${(b.source==="ground"?b.ground:b.bean)?`<br><span class="specs">${esc(b.source==="ground"?"Pre-ground: "+b.ground:b.bean)}</span>`:""}</p>`).join(""):`<p class="hint">Nothing saved here yet</p>`}</div>`});
  h+=`</div>`;
  const by={};state.brews.filter(b=>b.status!=="nope").forEach(b=>{const k=b.drink+(isCold(b)?" · cold":"");(by[k]=by[k]||[]).push(b)});
  const drinks=Object.keys(by);
  if(!drinks.length)return h+`<h2>Best of each drink</h2><div class="empty">${cupSVG([["espresso",40],["milk",120]],false)}<div><h3>No contenders yet</h3><p>Rate a few brews and your best version of each drink shows up here, with how many tries it took.</p></div></div>`;
  [["Hot favorites",false],["Cold favorites",true]].forEach(([lab,c])=>{const ds=drinks.filter(d=>isCold(by[d][0])===c).sort();if(!ds.length)return;h+=`<h2>${lab}</h2>`;
    ds.forEach(d=>{const arr=by[d].sort((a,b)=>(b.rating||0)-(a.rating||0)||b.ts-a.ts);
      h+=`<div class="label" style="margin-top:12px">${esc(d)} · ${arr.length} ${arr.length===1?"try":"tries"}</div><div class="list">${card(arr[0])}</div>`})});
  return h;
}
const KICON={bean:`<svg viewBox="0 0 26 26"><ellipse cx="13" cy="13" rx="8" ry="11" fill="var(--espresso)" transform="rotate(20 13 13)"/><path d="M11 3.5 Q17 13 11.5 22.5" fill="none" stroke="var(--surface)" stroke-width="2" transform="rotate(20 13 13)"/></svg>`,
 milk:`<svg viewBox="0 0 26 26"><path d="M8 9 L10 4 H16 L18 9 V22 H8 Z" fill="var(--milk)" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/><path d="M8 13 H18" stroke="var(--ice)" stroke-width="2.4"/></svg>`,
 ground:`<svg viewBox="0 0 26 26"><path d="M7 7 H19 L20 22 H6 Z" fill="var(--butter-soft)" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/><path d="M7 7 L9 4 H17 L19 7" fill="none" stroke="var(--ink)" stroke-width="1.8" stroke-linejoin="round"/><circle cx="13" cy="14.5" r="3" fill="var(--espresso)"/></svg>`,
 drink:cupSVG([["espresso",40],["milk",100],["foam",20]],false),
 sweet:`<svg viewBox="0 0 26 26"><rect x="5" y="9" width="10" height="10" rx="2" fill="var(--foam)" stroke="var(--ink)" stroke-width="1.8"/><rect x="12" y="5" width="9" height="9" rx="2" fill="var(--butter-soft)" stroke="var(--ink)" stroke-width="1.8"/></svg>`};
function viewPantry(){
  let h=`<h2>Pantry</h2><p class="lead">What's on the shelf, how each one rates in your drinks, and any drinks you've added. Anything new you add while logging lands here too.</p>`;
  Object.entries(KINDS).forEach(([k,K])=>{
    const items=state.pantry.filter(p=>p.kind===k).sort((a,b)=>(a.out?1:0)-(b.out?1:0)||a.name.localeCompare(b.name));
    h+=`<div class="group"><div class="row"><h3>${KICON[k]}${K.many}</h3><span class="label">${k==="drink"?`${items.length} added`:`${items.filter(i=>!i.out).length} on hand`}</span></div>`;
    items.forEach(p=>{const uses=state.brews.filter(b=>b[k]===p.name);const r=uses.filter(b=>b.rating);const avg=r.length?(r.reduce((a,b)=>a+b.rating,0)/r.length):0;
      h+=`<div class="item ${p.out?"out":""}"><div style="min-width:0"><div class="name">${esc(p.name)}</div><div class="meta">${uses.length} ${uses.length===1?"brew":"brews"}${avg?` · ${starsHTML(Math.round(avg))}`:""}${p.detail?` · ${esc(p.detail)}`:""}</div></div>
      <div class="scroller" style="flex:none">${k==="drink"?"":`<button class="chip" type="button" data-out="${esc(p.id)}">${p.out?"Restock":"Out"}</button>`}<button class="chip" type="button" data-pedit="${esc(p.id)}">Edit</button></div></div>`});
    if(!items.length)h+=`<p class="hint" style="margin-top:6px">${{bean:"Whole beans for the hopper. Add a roast date so you know when they peak.",ground:"Pre-ground coffee for the ground-coffee funnel.",milk:"Whole, oat barista, 2%… add what's in the fridge.",sweet:"Simple syrup, vanilla, brown sugar…",drink:"Missing a preset from your Duo? Add it here, or from the drink list when you log."}[k]}</p>`;
    if(!state.readonly)h+=`<form class="addrow" data-add="${k}"><input id="add-${k}" placeholder="Add ${K.one}" aria-label="Add ${K.one}"><button class="btn" type="submit">Add</button></form>`;
    h+=`</div>`});
  return h;
}
const GUIDE=[
 ["Espresso","The base of everything else. A single is about 30 ml; a double about 60 ml.",[["espresso",30]]],
 ["Americano","Espresso topped up with hot water: usually 1–2 shots plus 120–180 ml of water, about 1 part espresso to 2–4 parts water. Less water tastes stronger.",[["espresso",60],["water",150]]],
 ["Caffè latte","Espresso, plenty of steamed milk and a thin cap of foam: 1–2 shots, 150–250 ml milk, about 1 cm of foam. The mildest, milkiest classic.",[["espresso",60],["milk",180],["foam",15]]],
 ["Cappuccino","Smaller and foamier than a latte: roughly equal parts espresso, steamed milk and foam, 150–180 ml in all.",[["espresso",50],["milk",60],["foam",60]]],
 ["Flat white","A double shot with a smaller pour of silky, thin-foamed milk, around 160 ml. Coffee-forward but smooth.",[["espresso",60],["milk",95],["foam",5]]],
 ["Latte macchiato","Milk first, then espresso poured through so it layers. Latte-sized, usually one shot.",[["milk",180],["espresso",30],["foam",30]]],
 ["Cortado","Espresso cut with about the same amount of warm milk, barely any foam.",[["espresso",60],["milk",60]]],
];
function viewLearn(){
  let h=`<h2>What's in the cup</h2><p class="lead">Typical café proportions. Your Duo's presets will differ, and that's exactly what the log is for.</p>`;
  GUIDE.forEach(([n,t,parts])=>{const tot=parts.reduce((a,p)=>a+p[1],0);
    h+=`<div class="guide">${cupSVG(parts,false)}<div><div class="row"><h3>${n}</h3><span class="mono specs">≈ ${tot} ml</span></div>
    <div class="legend">${parts.map(p=>`<span><i style="background:var(--${p[0]})"></i>${p[0]} ${p[1]}</span>`).join("")}</div><p>${t}</p></div></div>`});
  h+=`<h2>Dialing in</h2><p class="lead">Tap tasting notes when you log, and the app suggests one change for next time. These are its rules.</p><ul class="tips">
   <li><b>Sour, thin or watery?</b> Grind finer or raise strength.</li>
   <li><b>Bitter, harsh or ashy?</b> Grind coarser or lower strength.</li>
   <li><b>Weak in a milk drink?</b> More strength or a smaller cup size, before blaming the beans.</li>
   <li><b>One change per brew.</b> Move grind and strength together and you won't know which helped.</li>
   <li><b>Grind changes take a couple of cups</b> to show, since old grounds linger in the burrs. On De'Longhi machines you generally turn the grind dial only while it's grinding; check your manual.</li>
   <li><b>Pre-ground skips the grinder,</b> so strength and grind don't apply. Change the coffee or the cup size instead.</li>
   <li><b>Beans peak</b> roughly 1–4 weeks after the roast date.</li>
   <li><b>Milk matters.</b> Barista oat and whole milk foam best; skim foams tall but tastes thin.</li>
  </ul>`;
  return h;
}

/* ---------- voice ----------
   "Say a brew" turns a sentence (typed, or dictated with the keyboard mic) into form
   values using simple pattern matching, all on the phone. */
function localParse(text){
  const t=text.toLowerCase(),o={};
  const mineD=state.pantry.filter(p=>p.kind==="drink").map(p=>p.name).sort((a,b)=>b.length-a.length);for(const d of mineD)if(t.includes(d.toLowerCase())){o.drink=d;break}
  const syn=[["coffee crema","Coffee Crema"],["iced latte","Iced latte"],["iced coffee","Iced coffee"],["cold brew","Cold brew"],["cold americano","Cold Americano"],["cold foam","Cold foam drink"],["latte macchiato","Latte macchiato"],["flat white","Flat white"],["cappuccino","Cappuccino"],["cortado","Cortado"],["americano","Americano"],["drip","Drip coffee"],["long coffee","Long coffee"],["doppio","Doppio+"],["espresso","Espresso"],["hot milk","Hot milk"],["latte","Caffè latte"]];
  if(!o.drink)for(const [k,v] of syn)if(t.includes(k)){o.drink=v;break}
  if(/\b(iced|cold)\b/.test(t))o.temp="cold";else if(/\bhot\b/.test(t))o.temp="hot";
  for(const p of PEOPLE)if(t.includes(p.toLowerCase()))o.who=p;
  const num=w=>({one:1,two:2,three:3,four:4,five:5,six:6,seven:7,eight:8,nine:9,ten:10,eleven:11,twelve:12,thirteen:13}[w]||+w);
  const N="(\\d+|one|two|three|four|five|six|seven|eight|nine|ten|eleven|twelve|thirteen)";
  let m;
  if(m=t.match(new RegExp("strength (?:of |at )?"+N)))o.strength=Math.min(4,num(m[1]));
  else if(m=t.match(new RegExp(N+" beans?")))o.strength=Math.min(4,num(m[1]));
  if(m=t.match(new RegExp("grind(?: setting| size)? (?:of |at |on )?"+N)))o.grind=Math.min(13,num(m[1]));
  if(m=t.match(new RegExp(N+" stars?")))o.rating=Math.min(5,num(m[1]));
  else if(m=t.match(new RegExp("rat(?:e|ed|ing) (?:it )?(?:a )?"+N)))o.rating=Math.min(5,num(m[1]));
  if((m=t.match(/\b(small|medium|large|big)\s*(?:cup|size|mug)/))||(m=t.match(/size (small|medium|large)/)))o.size={small:1,medium:2,large:3,big:3}[m[1]];
  const known=k=>state.pantry.filter(p=>p.kind===k).map(p=>p.name).sort((a,b)=>b.length-a.length).find(n=>t.includes(n.toLowerCase()));
  o.milk=known("milk");o.bean=known("bean");o.ground=known("ground");o.sweet=known("sweet");
  if(/pre-?ground|ground coffee|funnel/.test(t)||o.ground)o.source="ground";else if(/beans? hopper|whole beans?/.test(t)||o.bean)o.source="bean";
  if(!o.milk&&(m=t.match(/\b(oat|almond|whole|skim|soy|coconut|2%|two percent|lactose[- ]free)\s*milk/)))o.milk=m[1].replace("two percent","2%").replace(/^\w/,c=>c.toUpperCase())+" milk";
  if(!o.sweet&&(m=t.match(/\b(vanilla|caramel|hazelnut|simple|brown sugar|honey|maple|sugar)(?: syrup)?\b/)))o.sweet=m[0].replace(/^\w/,c=>c.toUpperCase());
  if(m=t.match(/\b(no|light|lite|medium|thick|lots of|extra)\s*(?:froth|foam)/))o.froth={no:0,light:1,lite:1,medium:2,thick:3,"lots of":3,extra:3}[m[1]];
  const tk={sour:"sour",bitter:"bitter",watery:"weak",weak:"weak","too strong":"strong",thin:"thin",rich:"rich",burnt:"burnt",ashy:"burnt","too milky":"milky","more milk":"notmilky","too foamy":"foamy",flat:"flat","too sweet":"sweet","not sweet":"notsweet","needs sugar":"notsweet","not hot":"cool",lukewarm:"cool",balanced:"balanced",perfect:"balanced"};
  const ts=[...new Set(Object.entries(tk).filter(([k])=>t.includes(k)).map(([,v])=>v))];if(ts.length)o.tastes=ts;
  if(/not again|never again|gross/.test(t))o.status="nope";else if(/keeper|keep this|love it|love this/.test(t))o.status="keeper";
  Object.keys(o).forEach(k=>o[k]===undefined&&delete o[k]);
  if(Object.keys(o).length<2)o.notes=text.trim();
  return o;
}

/* ---------- log form ---------- */
let draft=null,formMode="new",formBase=null;
function newDraft(base,editing,tweak){
  const last=[...state.brews].sort((a,b)=>b.ts-a.ts)[0];
  const recent=k=>{const x=[...state.brews].sort((a,b)=>b.ts-a.ts).find(y=>y[k]);return x?x[k]:""};
  const d=editing?{source:"bean",...base,tastes:[...(base.tastes||[])]}:{id:uid(),ts:Date.now(),drink:base?.drink||last?.drink||"Caffè latte",temp:base?(isCold(base)?"cold":"hot"):(last&&isCold(last)?"cold":"hot"),source:base?.source||last?.source||"bean",size:base?.size||last?.size||2,froth:base?.froth||0,strength:base?.strength||3,grind:base?.grind||"",foam:base?.foam||"",bean:base?.bean||recent("bean"),ground:base?.ground||recent("ground"),milk:base?.milk||"",sweet:base?.sweet||"",sweetAmt:base?.sweetAmt||"",rating:0,status:"trying",profile:"",notes:"",tastes:[],who:base?.who||lsWho()||PEOPLE[0],basedOn:base?.id||""};
  if(tweak&&!editing)Object.assign(d,tweak);
  if(d.temp==="iced")d.temp="cold";
  return d;
}
function openForm(base,editing,tweak,sayFirst){
  draft=newDraft(base,editing,tweak);formMode=editing?"edit":base?"again":"new";formBase=base||null;
  drawForm(sayFirst);
}
function drawForm(sayFirst,flashKeys){
  const d=draft;
  const pick=(key,kind,label,none)=>{const names=kind==="drink"?allDrinks():state.pantry.filter(p=>p.kind===kind&&(!p.out||p.name===d[key])).map(p=>p.name).sort((a,b)=>a.localeCompare(b));
    if(d[key]&&!names.includes(d[key]))names.unshift(d[key]);
    return `<div class="field"><label for="f-${key}">${label}</label><select id="f-${key}" data-pick="${key}">${none!=null?`<option value="">${none}</option>`:""}${names.map(n=>`<option value="${esc(n)}" ${n===d[key]?"selected":""}>${esc(n)}</option>`).join("")}<option value="__new">＋ Add new ${KINDS[kind].one}…</option></select><div class="addrow" id="new-${key}" hidden><input id="n-${key}" data-kind="${kind}" placeholder="New ${KINDS[kind].one}" aria-label="New ${KINDS[kind].one}"><button class="btn" type="button" data-addpick="${key}">Add</button></div></div>`};
  const segs=(key,opts,cls="")=>`<div class="seg ${cls}" data-seg="${key}">${opts.map(([v,l])=>`<button type="button" data-v="${v}" aria-pressed="${String(d[key])===String(v)}">${l}</button>`).join("")}</div>`;
  $("#sheetHost").innerHTML=`<div class="sheet-bg" id="bg"><form class="sheet" id="brewForm" aria-label="Brew" novalidate>
   <div class="grab"></div>
   <header><h2>${formMode==="edit"?"Edit brew":formMode==="again"?"Brew it again":"Log a brew"}</h2><button type="button" class="x" id="close" aria-label="Close">×</button></header>
   <div class="preview" id="preview"></div>
   <section class="say" aria-label="Say it">
     <div class="row"><span class="label" style="color:var(--roast-muted)">Say it</span></div>
     <textarea id="f-say" placeholder="“Iced latte for ${esc(PEOPLE[1]||PEOPLE[0])}, strength 3, grind 6, oat milk, medium froth, a bit sour, 4 stars”"></textarea>
     <div class="row"><p class="hint">Tap the mic on your keyboard and talk. It fills in the form below${formMode==="edit"?" and keeps what you don't mention":""}.</p><button type="button" class="btn dark" id="fill">Fill it in</button></div>
   </section>
   ${formMode==="again"?`<p class="hint" style="margin-top:10px">Settings copied from ${esc(fmtDay(formBase.ts).toLowerCase())}. Change one thing and see.</p>`:""}
   <div class="card"><span class="label">Who's it for</span>${segs("who",PEOPLE.map(p=>[p,p]),"who")}
     <div class="grid2">${pick("drink","drink","Drink",null)}
     <div class="field"><span>Served</span>${segs("temp",[["hot","Hot"],["cold","Cold"]])}</div></div></div>
   <div class="card"><span class="label">On the machine</span>
     <div class="field"><span>Cup size</span>${segs("size",[[1,"Small"],[2,"Medium"],[3,"Large"]])}</div>
     <div class="field"><span>Froth level</span>${segs("froth",FROTH.map((l,i)=>[i,l]))}</div>
     <div class="field"><span>Coffee from</span>${segs("source",[["bean","Bean hopper"],["ground","Pre-ground"]])}</div>
     <div data-for="bean" ${d.source==="ground"?"hidden":""} style="display:flex;flex-direction:column;gap:12px">${pick("bean","bean","Which beans","Not sure")}
       <div class="field"><span>Strength</span>${segs("strength",[1,2,3,4].map(v=>[v,beansHTML(v)]))}</div>
       <label class="field"><span>Grind</span><div class="rangeout"><input type="range" id="f-grind" min="1" max="13" value="${+d.grind||7}"><output id="o-grind">${esc(d.grind)||"–"}</output></div><div class="scale"><span>1 · fine</span><span>untouched until you slide</span><span>coarse · 13</span></div></label></div>
     <div data-for="ground" ${d.source==="ground"?"":"hidden"}>${pick("ground","ground","Which pre-ground","Not sure")}<p class="hint" style="margin-top:6px">Pre-ground skips the grinder, so strength and grind don't apply.</p></div></div>
   <div class="card"><span class="label">Milk & sweetener</span>
     <div class="grid2">${pick("milk","milk","Milk","None")}
     <label class="field"><span>Foam type</span><select id="f-foam">${["","Hot foam","Cold foam","Steamed, little foam"].map(x=>`<option value="${x}" ${x===d.foam?"selected":""}>${x||"—"}</option>`).join("")}</select></label></div>
     <div class="grid2">${pick("sweet","sweet","Sweetener","None")}
     <label class="field"><span>Amount</span><input id="f-sweetAmt" value="${esc(d.sweetAmt)}" placeholder="1 tsp, 2 pumps…"></label></div></div>
   <div class="card"><span class="label">The verdict</span>
     <div class="rate" data-rate role="group" aria-label="Rating">${[1,2,3,4,5].map(v=>`<button type="button" data-v="${v}" aria-pressed="${+d.rating===v}" aria-label="${v} star${v>1?"s":""}">${STAR(v<=+d.rating)}</button>`).join("")}</div>
     <div class="field"><span>How did it taste? Tap any</span><div class="tastes-pick" id="tasteChips" style="display:flex;flex-wrap:wrap;gap:6px">${TASTES.map(([k,l])=>`<button type="button" class="chip sm" data-taste="${k}" aria-pressed="${d.tastes.includes(k)}">${l}</button>`).join("")}</div></div>
     <div id="liveSuggest"></div>
     <div class="grid2"><label class="field"><span>Status</span><select id="f-status">${Object.entries(STATUS).map(([k,l])=>`<option value="${k}" ${k===d.status?"selected":""}>${l}</option>`).join("")}</select></label>
     <label class="field" id="profWrap" ${d.status==="saved"?"":"hidden"}><span>On which profile?</span><select id="f-profile">${["","P1","P2","P3"].map(x=>`<option ${x===d.profile?"selected":""} value="${x}">${x?profLabel(x):"—"}</option>`).join("")}</select></label></div>
     <label class="field"><span>Notes</span><textarea id="f-notes" placeholder="Too milky? A bit sour? Next time try…">${esc(d.notes)}</textarea></label></div>
   <div class="actions"><button class="btn primary grow" type="submit">${formMode==="edit"?"Save changes":"Save to log"}</button><button class="btn" type="button" id="cancel">Cancel</button></div>
  </form></div>`;
  wireForm();
  if(flashKeys)flashKeys.forEach(k=>{const el=$("#f-"+k)||document.querySelector(`[data-seg="${k}"]`)||(k==="rating"?$("[data-rate]"):k==="tastes"?$("#tasteChips"):null);if(el)el.classList.add("flash")});
  if(sayFirst)setTimeout(()=>{const s=$("#f-say");s&&s.focus()},60);
}
function updatePreview(){
  const el=$("#preview");if(!el)return;const d=draft;
  el.innerHTML=`${brewCup(d,{steam:true})}<div><b>${esc(d.drink)}</b><span>${esc(d.who)} · ${isCold(d)?"cold":"hot"}${d.strength&&d.source!=="ground"?` · `:""}</span>${d.strength&&d.source!=="ground"?beansHTML(+d.strength):""}<br><span>${+d.size?SIZES[d.size].toLowerCase()+" · ":""}${d.source==="ground"?"pre-ground":d.grind?`grind ${esc(d.grind)}`:"grind unchanged"}${d.milk?` · ${esc(d.milk)}`:""}${+d.froth?` · ${FROTH[d.froth].toLowerCase()} froth`:""}</span></div>`;
}
function liveSuggest(){const el=$("#liveSuggest");if(!el)return;const sg=suggest(draft);
  el.innerHTML=sg.length?`<div class="suggest"><span class="label">Next time</span><ul>${sg.map(x=>`<li>${esc(x.text)}</li>`).join("")}</ul></div>`:"";}
function readFields(){
  const v=id=>{const e=$("#f-"+id);return e?e.value.trim():""};
  Object.assign(draft,{foam:v("foam"),sweetAmt:v("sweetAmt"),status:v("status"),profile:v("status")==="saved"?v("profile"):"",notes:v("notes")});
}
function wireForm(){
  const f=$("#brewForm");
  const refresh=()=>{updatePreview();liveSuggest()};
  $("#close").onclick=$("#cancel").onclick=closeSheet;
  $("#bg").addEventListener("click",e=>{if(e.target.id==="bg")closeSheet()});
  f.querySelectorAll("[data-seg]").forEach(seg=>seg.addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;
    const key=seg.dataset.seg,v=["temp","who","source"].includes(key)?b.dataset.v:+b.dataset.v;if(key==="temp")draft._tempTouched=true;draft[key]=v;if(key==="source")f.querySelectorAll("[data-for]").forEach(x=>x.hidden=x.dataset.for!==v);
    seg.querySelectorAll("button").forEach(x=>x.setAttribute("aria-pressed",String(x===b)));refresh()}));
  $("[data-rate]").addEventListener("click",e=>{const b=e.target.closest("button");if(!b)return;const v=+b.dataset.v;draft.rating=draft.rating===v?0:v;
    $("[data-rate]").querySelectorAll("button").forEach(x=>{x.setAttribute("aria-pressed",String(+x.dataset.v===draft.rating));x.innerHTML=STAR(+x.dataset.v<=draft.rating)})});
  $("#tasteChips").addEventListener("click",e=>{const b=e.target.closest("[data-taste]");if(!b)return;const k=b.dataset.taste,t=draft.tastes;const i=t.indexOf(k);if(i>=0)t.splice(i,1);else t.push(k);b.setAttribute("aria-pressed",String(i<0));liveSuggest()});
  $("#f-grind").addEventListener("input",e=>{draft.grind=+e.target.value;$("#o-grind").textContent=e.target.value;refresh()});
  const picked=k=>{if(k==="drink"&&!draft._tempTouched){draft.temp=coldDrink(draft.drink)?"cold":"hot";
    f.querySelectorAll('[data-seg="temp"] button').forEach(x=>x.setAttribute("aria-pressed",String(x.dataset.v===draft.temp)))}refresh()};
  f.querySelectorAll("[data-pick]").forEach(sel=>sel.addEventListener("change",()=>{const k=sel.dataset.pick;
    if(sel.value==="__new"){sel.value=draft[k]||"";$("#new-"+k).hidden=false;$("#n-"+k).focus();return}
    draft[k]=sel.value;picked(k)}));
  const addPick=k=>{const inp=$("#n-"+k),kind=inp.dataset.kind,name=inp.value.trim();if(!name){inp.focus();return}
    const have=kind==="drink"?allDrinks():state.pantry.filter(p=>p.kind===kind).map(p=>p.name);
    const val=have.find(n=>n.toLowerCase()===name.toLowerCase())||name,sel=$("#f-"+k);
    if(!have.includes(val))save("pantry",{id:uid(),kind,name:val,detail:"",out:false});
    if(![...sel.options].some(o=>o.value===val)){const o=document.createElement("option");o.value=val;o.textContent=val;sel.insertBefore(o,sel.querySelector('option[value="__new"]'))}
    sel.value=val;draft[k]=val;inp.value="";$("#new-"+k).hidden=true;picked(k);toast(`${val} is now on your list.`)};
  f.querySelectorAll("[data-addpick]").forEach(b=>b.onclick=()=>addPick(b.dataset.addpick));
  f.querySelectorAll("input[id^='n-']").forEach(inp=>inp.addEventListener("keydown",e=>{if(e.key==="Enter"){e.preventDefault();addPick(inp.id.slice(2))}}));
  $("#f-status").addEventListener("change",e=>{$("#profWrap").hidden=e.target.value!=="saved"});
  refresh();
  const say=$("#f-say");
  $("#fill").onclick=()=>{
    const text=say.value.trim();if(!text){say.focus();return}
    readFields();
    const got=localParse(text);
    const keys=[];
    const allowed=["drink","temp","who","source","strength","grind","size","froth","foam","bean","ground","milk","sweet","sweetAmt","rating","tastes","status","notes"];
    allowed.forEach(k=>{if(got[k]===undefined||got[k]===null||got[k]==="")return;
      let v=got[k];
      if(k==="drink"&&!allDrinks().includes(v))return;
      if(k==="source"&&!["bean","ground"].includes(v))return;
      if(k==="who"&&!PEOPLE.includes(v))return;
      if(k==="temp"&&!["hot","cold"].includes(v))return;
      if(["strength","grind","rating","froth","size"].includes(k)){v=Math.round(+v);if(isNaN(v))return}
      if(k==="size"&&(v<1||v>3))return;
      if(k==="tastes"){v=[...new Set([...(draft.tastes||[]),...[].concat(v).filter(t=>TASTES.some(x=>x[0]===t))])]}
      if(k==="notes"&&draft.notes)v=draft.notes+" "+v;
      if(k==="status"&&!STATUS[v])return;
      draft[k]=v;keys.push(k)});
    if(got.drink&&!got.temp&&!draft._tempTouched)draft.temp=coldDrink(draft.drink)?"cold":"hot";
    if(got.temp)draft._tempTouched=true;
    drawForm(false,keys);
    toast(keys.length?`Filled in ${keys.length} ${keys.length===1?"thing":"things"}. Check it over, then save.`:"Couldn't pick out any settings. Try naming the drink and numbers.");
  };
  f.addEventListener("submit",async e=>{e.preventDefault();
    readFields();const b=draft;delete b._tempTouched;try{localStorage.setItem("duo.who",b.who)}catch(x){}closeSheet();
    if(b.source==="ground"){b.bean="";b.grind=""}else b.ground="";
    for(const k of ["bean","ground","milk","sweet"]){if(b[k]&&!state.pantry.some(p=>p.kind===k&&p.name.toLowerCase()===b[k].toLowerCase()))await save("pantry",{id:uid(),kind:k,name:b[k],detail:"",out:false})}
    if(b.drink&&!allDrinks().includes(b.drink))await save("pantry",{id:uid(),kind:"drink",name:b.drink,detail:"",out:false});
    const ok=await save("brew",b);
    const n=state.brews.filter(x=>x.drink===b.drink&&isCold(x)===isCold(b)).length;
    if(!ok)toast("Saved on this phone. It'll sync when you have signal.");
    else toast(formMode==="edit"?"Updated.":`Logged! ${b.who==="Guest"?"Guest":b.who+"'s"} ${b.drink.toLowerCase()}, try #${n}.`);
  });
}

/* ---------- detail ---------- */
let confirmDel=false;
function openDetail(id){
  const b=state.brews.find(x=>x.id===id);if(!b)return;confirmDel=false;
  const base=b.basedOn&&state.brews.find(x=>x.id===b.basedOn);const sugg=suggest(b);const tweak=sugg.find(x=>x.apply);
  const names={source:"coffee from",bean:"beans",ground:"pre-ground",strength:"strength",grind:"grind",size:"cup size",milk:"milk",froth:"froth",sweet:"sweetener",sweetAmt:"sweetener amount"};
  const val=(o,k)=>k==="source"?(o.source||"bean"):String(o[k]||"");
  const show=(k,v)=>k==="froth"?FROTH[+v||0]:k==="size"?(SIZES[+v]||"—"):k==="source"?(v==="ground"?"Pre-ground":"Bean hopper"):(v||"—");
  const diff=base?Object.keys(names).filter(k=>val(base,k)!==val(b,k)).map(k=>`${names[k]}: ${esc(show(k,val(base,k)))} → ${esc(show(k,val(b,k)))}`):[];
  const ro=state.readonly;
  const drawn=()=>`<div class="sheet-bg" id="bg"><div class="sheet" role="dialog" aria-label="Brew details"><div class="grab"></div>
   <header><h2>${esc(b.drink)}</h2><button type="button" class="x" id="close" aria-label="Close">×</button></header>
   <div class="preview">${brewCup(b,{steam:true})}<div style="display:flex;flex-direction:column;gap:4px"><div class="meta">${b.who?`${avHTML(b.who)}${esc(b.who)} ·`:""} ${esc(fmtDay(b.ts))}, ${esc(fmtTime(b.ts))} <span class="temp ${isCold(b)?"cold":"hot"}">${isCold(b)?"Cold":"Hot"}</span></div>
     <div>${b.rating?starsHTML(b.rating):`<span class="specs">Not rated</span>`}</div><span class="stamp s-${esc(b.status)}" style="align-self:flex-start">${b.status==="saved"&&b.profile?"Saved · "+esc(profLabel(b.profile)):(STATUS[b.status]||"")}</span></div></div>
   <div class="card"><dl class="kv">
     <dt>Coffee</dt><dd>${b.source==="ground"?`Pre-ground${b.ground?` · ${esc(b.ground)}`:""}`:`Bean hopper${b.bean?` · ${esc(b.bean)}`:""}`}</dd>
     ${b.source!=="ground"?`${b.strength?`<dt>Strength</dt><dd>${beansHTML(+b.strength)}</dd>`:""}<dt>Grind</dt><dd class="mono">${esc(b.grind)||"unchanged"}</dd>`:""}${+b.size?`<dt>Cup size</dt><dd>${SIZES[b.size]}</dd>`:""}
     ${b.coffeeMl||b.waterMl||b.milkMl?`<dt>Volumes</dt><dd>${[b.coffeeMl&&b.coffeeMl+" ml coffee",b.waterMl&&b.waterMl+" ml water",b.milkMl&&b.milkMl+" ml milk"].filter(Boolean).map(esc).join(" · ")}</dd>`:""}
     ${b.milk||+b.froth?`<dt>Milk</dt><dd>${esc(b.milk||"—")}${b.foam?` · ${esc(b.foam)}`:""}${+b.froth?` · ${FROTH[b.froth].toLowerCase()} froth`:""}</dd>`:""}${b.sweet?`<dt>Sweetener</dt><dd>${esc(b.sweet)} ${esc(b.sweetAmt)}</dd>`:""}
     ${(b.tastes||[]).length?`<dt>Tasted</dt><dd><span class="tastes">${b.tastes.map(t=>`<span>${esc(tasteName(t))}</span>`).join("")}</span></dd>`:""}${b.notes?`<dt>Notes</dt><dd>${esc(b.notes)}</dd>`:""}${diff.length?`<dt>Changed</dt><dd>${diff.join("<br>")}</dd>`:""}</dl></div>
   ${sugg.length?`<div class="suggest" style="margin-top:12px"><span class="label">Next time</span><ul>${sugg.map(x=>`<li>${esc(x.text)}</li>`).join("")}</ul></div>`:""}
   ${ro?"":`<div class="card"><span class="label">Decide</span><div style="display:flex;flex-wrap:wrap;gap:6px">${Object.entries(STATUS).filter(([k])=>k!=="saved").map(([k,l])=>`<button class="chip" type="button" data-st="${k}" aria-pressed="${b.status===k}">${l}</button>`).join("")}
    ${["P1","P2","P3"].map(p=>`<button class="chip" type="button" data-prof="${p}" aria-pressed="${b.status==="saved"&&b.profile===p}">${PROFILES[p]!=="Open"?avHTML(PROFILES[p]):""}Saved to ${esc(profLabel(p))}</button>`).join("")}</div></div>
   <div class="actions">${tweak?`<button class="btn primary grow" type="button" id="againTweak">Again, but ${esc(tweak.text.charAt(0).toLowerCase()+tweak.text.slice(1).replace(/ \(.*\)/,""))}</button>`:""}<button class="btn ${tweak?"":"primary grow"}" type="button" id="again">Brew again</button><button class="btn" type="button" id="edit">Edit or say</button><button class="btn danger" type="button" id="del">Delete</button></div>
   ${confirmDel?`<div class="confirm">Delete this brew for good? <button class="btn danger" type="button" id="delYes">Delete</button><button class="btn" type="button" id="delNo">Keep</button></div>`:""}`}
  </div></div>`;
  const paint=()=>{$("#sheetHost").innerHTML=drawn();
    $("#close").onclick=closeSheet;$("#bg").addEventListener("click",e=>{if(e.target.id==="bg")closeSheet()});
    if(ro)return;
    $("#again").onclick=()=>openForm(b,false);if(tweak)$("#againTweak").onclick=()=>openForm(b,false,tweak.apply);$("#edit").onclick=()=>openForm(b,true);
    $("#del").onclick=()=>{confirmDel=true;paint()};
    if(confirmDel){$("#delYes").onclick=()=>{closeSheet();remove("brew",b.id);toast("Deleted.")};$("#delNo").onclick=()=>{confirmDel=false;paint()}}
    document.querySelectorAll("[data-st]").forEach(x=>x.onclick=async()=>{b.status=x.dataset.st;b.profile="";await save("brew",b);paint()});
    document.querySelectorAll("[data-prof]").forEach(x=>x.onclick=async()=>{b.status="saved";b.profile=x.dataset.prof;await save("brew",b);paint();toast(`Saved to ${profLabel(b.profile)}. Nice.`)});
  };paint();
}
function openPantryEdit(id){
  const p=state.pantry.find(x=>x.id===id);if(!p)return;let conf=false;
  const coffee=p.kind==="bean"||p.kind==="ground";
  const paint=()=>{$("#sheetHost").innerHTML=`<div class="sheet-bg" id="bg"><form class="sheet" id="pf"><div class="grab"></div><header><h2>${KINDS[p.kind].one.replace(/^\w/,c=>c.toUpperCase())}</h2><button type="button" class="x" id="close" aria-label="Close">×</button></header>
   <div class="card"><label class="field"><span>Name</span><input id="p-name" value="${esc(p.name)}"></label>
   <label class="field"><span>${coffee?"Roast level, roast date, origin":"Brand or notes"}</span><input id="p-detail" value="${esc(p.detail)}" placeholder="${coffee?"Medium · roasted Nov 10":"Barista edition"}"></label></div>
   <div class="actions"><button class="btn primary grow" type="submit">Save</button><button class="btn danger" type="button" id="pdel">Remove</button></div>
   ${conf?`<div class="confirm">Remove from the pantry? Past brews keep the name. <button class="btn danger" type="button" id="pyes">Remove</button><button class="btn" type="button" id="pno">Keep</button></div>`:""}</form></div>`;
   $("#close").onclick=closeSheet;$("#bg").addEventListener("click",e=>{if(e.target.id==="bg")closeSheet()});
   $("#pdel").onclick=()=>{conf=true;paint()};if(conf){$("#pyes").onclick=()=>{closeSheet();remove("pantry",p.id)};$("#pno").onclick=()=>{conf=false;paint()}}
   $("#pf").addEventListener("submit",e=>{e.preventDefault();const old=p.name;p.name=$("#p-name").value.trim()||old;p.detail=$("#p-detail").value.trim();
     if(old!==p.name)state.brews.filter(b=>b[p.kind]===old).forEach(b=>{b[p.kind]=p.name;save("brew",b)});closeSheet();save("pantry",p)})};
  paint();
}
function closeSheet(){if($("#passForm"))return;$("#sheetHost").innerHTML=""}

/* ---------- render + events + start-up ---------- */
function render(){
  const v={log:viewLog,short:viewShort,pantry:viewPantry,learn:viewLearn}[state.tab]();
  $("#view").innerHTML=v;
  document.querySelectorAll("[data-tab]").forEach(b=>b.setAttribute("aria-current",b.dataset.tab===state.tab?"page":"false"));
  $("#fab").hidden=state.tab==="learn"||state.readonly;
}
document.addEventListener("click",e=>{
  const t=e.target.closest("[data-tab],[data-who],[data-temp],[data-filter],[data-open],[data-out],[data-pedit],[data-say],[data-again]");if(!t)return;
  if(t.dataset.tab){state.tab=t.dataset.tab;render();window.scrollTo(0,0)}
  else if(t.dataset.who){state.who=t.dataset.who;render()}
  else if(t.dataset.temp){state.temp=state.temp===t.dataset.temp?"all":t.dataset.temp;render()}
  else if(t.dataset.filter){state.filter=t.dataset.filter;render()}
  else if(t.dataset.open)openDetail(t.dataset.open);
  else if(t.dataset.say)openForm(null,false,null,true);
  else if(t.dataset.again){const b=state.brews.find(x=>x.id===t.dataset.again);if(b)openForm(b,false)}
  else if(t.dataset.out){const p=state.pantry.find(x=>x.id===t.dataset.out);if(p){p.out=!p.out;save("pantry",p)}}
  else if(t.dataset.pedit)openPantryEdit(t.dataset.pedit);
});
document.addEventListener("change",e=>{if(e.target.id==="drinkFilter"){state.drink=e.target.value;render()}});
document.addEventListener("submit",e=>{const f=e.target.closest("[data-add]");if(!f)return;e.preventDefault();
  const k=f.dataset.add,inp=f.querySelector("input"),name=inp.value.trim();if(!name)return;
  if(!(k==="drink"?allDrinks():state.pantry.filter(p=>p.kind===k).map(p=>p.name)).some(n=>n.toLowerCase()===name.toLowerCase())){save("pantry",{id:uid(),kind:k,name,detail:"",out:false});toast(`${name} is on the shelf.`)}inp.value=""});
document.addEventListener("keydown",e=>{if(e.key==="Escape")closeSheet()});
$("#fab").onclick=()=>openForm(null,false);
$("#sync").onclick=()=>{if(pass){flash("Syncing…");pull()}};

loadLocal();render();
if(!CFG.supabaseUrl||!CFG.supabaseKey){flash("Not set up");toast("config.js is missing the Supabase settings.")}
else if(!pass)askPass();
else{state.loading=!state.brews.length;flash("Syncing…");render();pull();startPolling()}

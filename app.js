const CITIES=["Caerleon","Bridgewatch","Fort Sterling","Lymhurst","Martlock","Thetford","Brecilien","Black Market"];
const CITY_FR={"Black Market":"Marché noir (Caerleon)"};
const QUAL=["","Normale","Acceptable","Admirable","Formidable","Exceptionnelle"]; // noms du jeu en français
const MATS=["RUNE","SOUL","RELIC"],MAT_FR=["runes","âmes","reliques"];
const $=id=>document.getElementById(id);
let DATA=null,CACHE={},LAST_FULL=0;
// Le marché noir n'achète que l'équipement : sacs, capes, armes, main gauche, casques, armures, bottes.
const BM_CATS=new Set([2,3,4,5,6,7,8,9]);
const SHOWN=20,HOT_MS=7200000,FULL_EVERY=600000; // 20 meilleurs affichés ; objets « chauds » gardés 2 h ; scan complet toutes les 10 min
function hotLoad(srv){try{return JSON.parse(store("hot_"+srv)||"{}")}catch(e){return {}}}
function hotSave(srv,list,quick){const h=quick?hotLoad(srv):{},now=Date.now();
  for(const r of list.slice(0,150)){h[r.it[0]]=now;if(r.from)h[r.from[0]]=now}
  for(const k in h)if(now-h[k]>HOT_MS)delete h[k];store("hot_"+srv,JSON.stringify(h))}

function store(k,v){try{if(v===undefined)return localStorage.getItem(k);localStorage.setItem(k,v)}catch(e){return null}}
function fillCities(){
  for(const id of ["from","to"]){const s=$(id);
    if(id==="from"){const o=document.createElement("option");o.value="all";o.textContent="Toutes les villes (la moins chère)";s.appendChild(o)}
    for(const c of CITIES){if(id==="from"&&c==="Black Market")continue;const o=document.createElement("option");o.value=c;o.textContent=CITY_FR[c]||c;s.appendChild(o)}}
  $("from").value="Caerleon";$("to").value="Black Market";
  for(const id of ["server","age","cat","tier","budget"]){const v=store(id);if(v!==null&&v!==undefined)$(id).value=v}
  const p=store("premium");if(p!==null&&p!==undefined)$("premium").checked=p==="1";
  const au=store("auto");if(au==="1"){$("auto").checked=true;setTimeout(()=>$("auto").onchange(),500)}
  const u=store("upg");if(u!==null&&u!==undefined)$("upg").checked=u==="1";
}
$("swap").onclick=()=>{const a=$("from").value,b=$("to").value;if(a==="all"){status("Choisis une ville d'achat précise pour inverser.");return}
  if(b==="Black Market"){status("Le marché noir ne vend rien : on ne peut pas y acheter.");return}
  $("from").value=b;$("to").value=a};

function status(t){$("status").textContent=t}
function ageMin(d){if(!d||d.startsWith("0001"))return Infinity;return (Date.now()-Date.parse(d+"Z"))/60000}
function fmt(n){return Math.round(n).toLocaleString("fr-FR")}
function ago(m){return m<60?Math.round(m)+" min":Math.round(m/60)+" h"}

async function loadItems(){
  if(DATA)return DATA;
  const r=await fetch("items.json");DATA=await r.json();
  // Seulement les catégories que le marché noir achète ; une ancienne catégorie enregistrée hors liste repasse à « Tout ».
  const cat=$("cat");DATA.cats.forEach(([k,l],i)=>{if(!BM_CATS.has(i))return;const o=document.createElement("option");o.value=i;o.textContent=l;cat.appendChild(o)});
  const v=store("cat");cat.value=v&&BM_CATS.has(+v)?v:"all";
  return DATA;
}

async function fetchChunk(host,ids,locs){
  const url=`https://${host}.albion-online-data.com/api/v2/stats/prices/${ids.join(",")}.json?locations=${encodeURIComponent(locs.join(","))}`;
  for(let t=0;t<4;t++){
    const r=await fetch(url);
    if(r.ok)return r.json();
    if(r.status===429){status("Le serveur de prix demande une pause…");await new Promise(s=>setTimeout(s,15000));continue}
    throw new Error("Serveur de prix indisponible ("+r.status+")");
  }
  throw new Error("Trop de demandes au serveur de prix, réessaie dans une minute.");
}

async function run(quick){
  const from=$("from").value,to=$("to").value;
  if(from===to){status("Choisis deux villes différentes.");return}
  ["from","to","server","mode","age","cat","tier","budget"].forEach(id=>store(id,$(id).value));store("premium",$("premium").checked?"1":"0");store("upg",$("upg").checked?"1":"0");
  {const c=cfgGet(),j=JSON.stringify(c);if(TEAM&&j!==store("cfg_sent")){store("cfg_sent",j);teamSend({t:"cfg",v:c})}}
  $("go").disabled=true;$("prog").style.width="0";if(!LAST.length)skeleton();
  try{
    const D=await loadItems();
    const cat=$("cat").value,tier=$("tier").value;
    const items=D.items.filter(x=>(to!=="Black Market"||(BM_CATS.has(x[2])&&!x[0].includes("_TOOL_")&&!x[1].includes("décorative")))&&(cat==="all"||x[2]==+cat)&&(tier==="all"||x[3]==+tier));
    const byId=new Map(items.map(x=>[x[0],x]));
    const host=$("server").value;
    let ids=items.map(x=>x[0]);
    if(quick){const h=hotLoad(host),pi=new Set(pinsLoad().flatMap(p=>[p.r.it[0],p.r.from&&p.r.from[0]]));ids=ids.filter(i=>i in h||pi.has(i));if(ids.length<20)quick=false,ids=items.map(x=>x[0])}
    if($("upg").checked)for(const t of [4,5,6,7,8])for(const m of MATS)ids.push(`T${t}_${m}`);
    const chunks=[];for(let i=0;i<ids.length;i+=250)chunks.push(ids.slice(i,i+250));
    await ours(byId,from,to);render(true); // nos prix d'abord : ne dépend pas du serveur public
    const ck=[host,from,to,cat,tier,$("upg").checked].join("|");
    if(!quick&&CACHE.key===ck&&Date.now()-CACHE.at<180000){LAST=compute(CACHE.rows,byId,from,to);NEWEST=newest(CACHE.rows,from);OPP=opps(CACHE.rows,byId,from,to);render();$("prog").style.width="100%";$("go").disabled=false;return}
    const rows=[];let done=0,next=0,failed=0;
    status(quick?`Scan rapide des ${ids.length} meilleurs objets…`:`Scan complet de ${ids.length} objets…`);
    const locs=from==="all"?[...CITIES.filter(c=>c!=="Black Market"&&c!==to),to]:[from,to];
    // 4 demandes en parallèle : un scan complet = ~30 demandes, sous la limite du serveur (180/min, 300/5 min).
    const worker=async()=>{while(next<chunks.length){const c=chunks[next++];
      try{rows.push(...await fetchChunk(host,c,locs))}catch(e){failed++}
      done++;$("prog").style.width=(100*done/chunks.length)+"%";status(`${quick?"Scan rapide":"Scan"}… ${done}/${chunks.length}`);
      await new Promise(s=>setTimeout(s,150))}};
    await Promise.all([worker(),worker(),worker(),worker()]);
    if(failed===chunks.length)throw new Error("Le serveur de prix ne répond pas. Réessaie dans une minute.");
    if(!failed&&!quick)CACHE={key:ck,at:Date.now(),rows};
    if(!quick)LAST_FULL=Date.now();
    const list=compute(rows,byId,from,to);hotSave(host,list,quick);
    NEWEST=newest(rows,from);
    LAST=list;OPP=opps(rows,byId,from,to);learn(rows,from,to);render();
    if(failed)status($("status").textContent+` (${failed} paquet(s) d'objets non scannés : serveur saturé)`);
  }catch(e){status(e.message||"Erreur réseau : vérifie ta connexion.")}
  $("go").disabled=false;
}

function newest(rows,from){return Math.min(...rows.filter(r=>r.city===from&&r.sell_price_min).map(r=>ageMin(r.sell_price_min_date)))}
function compute(rows,byId,from,to){
  CALC_AT=Date.now();
  const maxAge=+$("age").value,budget=+$("budget").value||Infinity,tax=$("premium").checked?.04:.08;
  const mode=to==="Black Market"?"instant":$("mode").value;
  const key=r=>r.item_id+"|"+r.quality;const A=new Map(),B=new Map();
  for(const r of rows){
    if(r.city===to){B.set(key(r),r);continue}
    if(from!=="all"&&r.city!==from)continue;
    if(!r.sell_price_min||ageMin(r.sell_price_min_date)>maxAge)continue;
    const cur=A.get(key(r));if(!cur||r.sell_price_min<cur.sell_price_min)A.set(key(r),r);
  }
  const out=[];
  // Au marché noir, une demande accepte la qualité demandée OU MIEUX : on prend l'offre la moins chère de qualité ≥.
  const bestA=(id,q)=>{let r=null;for(let x=q;x<=5;x++){const a=A.get(id+"|"+x);if(a&&(!r||a.sell_price_min<r.sell_price_min))r=a}return r};
  const bestB=(id,q)=>{let r=null;for(let x=1;x<=q;x++){const b=B.get(id+"|"+x);if(b&&b.buy_price_max&&ageMin(b.buy_price_max_date)<=maxAge&&(!r||b.buy_price_max>r.buy_price_max))r=b}return r};
  for(const [k,b] of B){const a=mode==="instant"?bestA(b.item_id,b.quality):A.get(k);if(!a)continue;
    const buy=a.sell_price_min,ab=ageMin(a.sell_price_min_date);
    if(!buy||ab>maxAge||buy>budget)continue;
    let sell,sb;
    if(mode==="instant"){sell=b.buy_price_max;sb=ageMin(b.buy_price_max_date)}else{sell=b.sell_price_min?b.sell_price_min-1:0;sb=ageMin(b.sell_price_min_date)}
    if(!sell||sb>maxAge)continue;
    const net=sell*(1-tax-(mode==="order"?.025:0)),profit=net-buy;
    if(profit<=0||!byId.has(a.item_id))continue;
    const pct=profit/buy*100;if(pct>300)continue; // prix aberrant probable
    out.push({it:byId.get(a.item_id),q:b.quality,qb:a.quality,buy,sell,profit,pct,ab,sb,mode,city:a.city,n:b.buy_amount,pub:a.pub});
  }
  if($("upg").checked){
    const MP=new Map();for(const r of rows)if(r.quality===1&&/_(RUNE|SOUL|RELIC)$/.test(r.item_id))MP.set(r.city+"|"+r.item_id,r);
    // Amélioration : acheter la version .e à la ville d'achat + matériaux, revendre la version .e+1
    for(const [k,a] of A){const it=byId.get(a.item_id);if(!it)continue;
      const base=it[0].split("@")[0],e=it[4],cnt=DATA.up[base];if(!cnt||e>2)continue;
      const mat=MP.get(a.city+"|"+`T${it[3]}_${MATS[e]}`),buy=a.sell_price_min;
      if(!mat||!mat.sell_price_min||ageMin(mat.sell_price_min_date)>maxAge*4)continue;
      if(!buy||ageMin(a.sell_price_min_date)>maxAge)continue;
      const tgt=`${base}@${e+1}`,b=mode==="instant"?bestB(tgt,a.quality):B.get(tgt+"|"+a.quality);if(!b||!byId.has(tgt))continue;
      let sell,sb;if(mode==="instant"){sell=b.buy_price_max;sb=ageMin(b.buy_price_max_date)}else{sell=b.sell_price_min?b.sell_price_min-1:0;sb=ageMin(b.sell_price_min_date)}
      if(!sell||sb>maxAge)continue;
      const upCost=cnt[e]*mat.sell_price_min,total=buy+upCost;if(total>budget)continue;
      const profit=sell*(1-tax-(mode==="order"?.025:0))-total;if(profit<=0)continue;
      const pct=profit/total*100;if(pct>300)continue;
      out.push({it:byId.get(tgt),from:it,mat:{id:`T${it[3]}_${MATS[e]}`,n:cnt[e]},city:a.city,q:b.quality,qb:a.quality,buy:total,sell,profit,pct,ab:ageMin(a.sell_price_min_date),sb,mode,n:b.buy_amount,pub:a.pub,
        up:`${fmt(buy)} (.${e}) + ${cnt[e]} ${MAT_FR[e]} × ${fmt(mat.sell_price_min)} = ${fmt(upCost)}`});
    }
  }
  return out.sort((x,y)=>y.profit-x.profit);
}

const ENCH_VAR=["var(--e0)","var(--e1)","var(--e2)","var(--e3)","var(--e4)"];
function pic(id,q,e,label,cls,title){
  const f=document.createElement("figure");f.className="pic "+cls;f.title=title;
  const ic=document.createElement("div");ic.className="icon";ic.style.setProperty("--ec",ENCH_VAR[e]||ENCH_VAR[0]);
  const img=document.createElement("img");img.loading="lazy";img.alt=title;img.src=`https://render.albiononline.com/v1/item/${encodeURIComponent(id)}.png?size=104&quality=${q}`;
  const c=document.createElement("figcaption");c.textContent=label;ic.appendChild(img);f.append(ic,c);
  if(cls!=="mat"){const qb=document.createElement("span");qb.className="qual q"+q;qb.textContent=QUAL[q];f.appendChild(qb)}
  return f}
function skeleton(){const box=$("list");box.textContent="";for(let i=0;i<4;i++){const d=document.createElement("div");d.className="skel";box.appendChild(d)}}
// Flips « gardés » : restent en haut, même après un nouveau scan, jusqu'à ce qu'on les retire.
let LAST=[],CALC_AT=0,PREV=null;
// « Fait » : le flip disparaît jusqu'à ce que ses prix soient remis à jour (3 h max).
function doneLoad(){try{return JSON.parse(store("done")||"{}")}catch(e){return {}}}
function priceT(r){return CALC_AT-Math.min(r.ab,r.sb)*60000}
function pinKey(r){return r.it[0]+"|"+r.q+"|"+(r.from?r.from[0]:"")}
function pinsLoad(){try{const p=JSON.parse(store("pins")||"[]");return Array.isArray(p)?p.filter(x=>x&&validR(x.r)):[]}catch(e){return []}}
// Chaque action (garder, retirer, fait) est un événement : appliqué ici, puis envoyé à l'équipe.
function validR(r){return r&&Array.isArray(r.it)&&r.it.length>4&&typeof r.profit==="number"}
function applyEv(ev){
  if(!ev||typeof ev!=="object"||(ev.k!==undefined&&typeof ev.k!=="string"))return;
  if(ev.t==="pin"&&!validR(ev.r))return;
  if(ev.t==="done"&&!(ev.d&&typeof ev.d.at==="number"&&typeof ev.d.t==="number"))return;
  if(ev.info&&!(typeof ev.info.n==="string"&&typeof ev.info.p==="number"))delete ev.info;
  if(ev.by!==undefined)ev.by=String(ev.by).slice(0,20);
  let p=pinsLoad();const d=doneLoad(),now=Date.now();
  if(ev.t==="pin"&&!p.some(x=>x.k===ev.k))p.push({k:ev.k,at:ev.at,r:ev.r,by:ev.by});
  if(ev.t==="done"&&ev.info){const L=logLoad();if(!L.some(x=>x.at===ev.d.at&&x.k===ev.k)){L.push({k:ev.k,at:ev.d.at,by:ev.by||"?",n:ev.info.n,p:ev.info.p});store("log",JSON.stringify(L.slice(-50)))}}
  if(ev.t==="unpin"||ev.t==="done")p=p.filter(x=>x.k!==ev.k);
  if(ev.t==="done")d[ev.k]=ev.d;
  if(ev.t==="cfg"&&ev.v){cfgSet(ev.v);store("cfg_sent",JSON.stringify(cfgGet()));CACHE={}}
  for(const k in d)if(now-d[k].at>10800000)delete d[k];
  store("pins",JSON.stringify(p));store("done",JSON.stringify(d));
}
// Réglages partagés en équipe : mêmes réglages = mêmes résultats sur le PC et l'iPhone.
const CFG=["server","age","cat","tier","budget"];
function cfgGet(){const c={};for(const id of CFG)c[id]=$(id).value;c.premium=$("premium").checked;c.upg=$("upg").checked;return c}
function cfgSet(c){for(const id of CFG)if(typeof c[id]==="string"&&[...($(id).options||[{value:c[id]}])].some(o=>o.value===c[id])){$(id).value=c[id];store(id,c[id])}
  for(const id of ["premium","upg"])if(typeof c[id]==="boolean"){$(id).checked=c[id];store(id,c[id]?"1":"0")}}
function act(ev){if(TEAM)ev.by=me();applyEv(ev);teamSend(ev);render(true)}
function markDone(r){const now=Date.now();act({t:"done",k:pinKey(r),d:{at:now,t:r.old?now:priceT(r)},info:{n:`${r.it[1]} T${r.it[3]}.${r.it[4]} ${QUAL[r.q]}`,p:Math.round(r.profit)}})}
// Prénom affiché à l'équipe (demandé une fois).
function me(){let n=store("name");if(!n&&TEAM){n=(prompt("Ton prénom (visible par ton équipe) ?")||"").trim().slice(0,20)||"Moi";store("name",n)}return n||"Moi"}
function logLoad(){try{return JSON.parse(store("log")||"[]")}catch(e){return []}}
// Activité de l'équipe : flips terminés (« Fait ») et profit du jour par joueur.
function feed(){const L=logLoad(),box=$("feed-list");$("feed").hidden=!TEAM||!L.length;if($("feed").hidden)return;box.textContent="";
  const day=new Date();day.setHours(0,0,0,0);const tot={};for(const x of L)if(x.at>=day)tot[x.by]=(tot[x.by]||0)+x.p;
  $("feed-tot").textContent=Object.entries(tot).map(([b,v])=>`${b} +${fmt(v)}`).join(" · ")||"rien aujourd'hui";
  for(const x of L.slice(-8).reverse()){const li=document.createElement("li");const b=document.createElement("b");b.textContent=x.by;
    const g=document.createElement("span");g.className="good";g.textContent=" +"+fmt(x.p);
    li.append(b,` a fini ${x.n}`,g,` · il y a ${ago((Date.now()-x.at)/60000)}`);box.appendChild(li)}}
function togglePin(r){const k=pinKey(r);
  if(pinsLoad().some(x=>x.k===k))act({t:"unpin",k});else{const {pinned,old,...s}=r;act({t:"pin",k,at:Date.now(),r:s})}}

// Équipe : les flips gardés et « Fait » sont partagés entre les appareils qui ont le même code,
// via ntfy.sh (gratuit, sans compte). ponytail: messages gardés 12 h par ntfy.sh ; au-delà, chaque appareil garde son état local.
const NTFY="https://ntfy.sh/";let TEAM=store("team")||"",ES=null;
function teamTopic(){return "albionflip-"+TEAM}
function teamSend(ev){if(TEAM)fetch(NTFY+teamTopic(),{method:"POST",body:JSON.stringify(ev)}).catch(()=>{})}
function teamMsg(txt){try{const ev=JSON.parse(txt);if(ev&&ev.t==="flips"){teamFlips(ev);return ev}applyEv(ev);return ev}catch(e){}}
async function teamSync(){if(!TEAM)return;
  try{const r=await fetch(NTFY+teamTopic()+"/json?poll=1&since=12h");
    for(const l of (await r.text()).split("\n"))if(l.trim()){const m=JSON.parse(l);if(m.event==="message")teamMsg(m.message)}
    const r2=await fetch(NTFY+teamTopic()+"-flips/json?poll=1&since=2h");
    for(const l of (await r2.text()).split("\n"))if(l.trim()){const m=JSON.parse(l);if(m.event==="message")teamMsg(m.message)}
    refresh()}catch(e){}
  if(ES)ES.close();ES=new EventSource(NTFY+teamTopic()+","+teamTopic()+"-flips/sse");
  ES.onmessage=e=>{try{const m=JSON.parse(e.data);if(m.event==="message"){const ev=teamMsg(m.message);refresh();if(ev&&ev.t==="cfg"&&!$("go").disabled)run(false);if(ev&&ev.t==="reload"&&Date.now()-ev.at<60000)location.reload()}}catch(x){}};
  teamUI()}
function refresh(){if(LAST.length||pinsLoad().length)render(true)}
function teamUI(){$("team").textContent=TEAM?"Équipe connectée · inviter":"Jouer en équipe";$("team").classList.toggle("on",!!TEAM)}
$("team").onclick=async()=>{
  if(!TEAM){const a=new Uint8Array(9);crypto.getRandomValues(a);TEAM=[...a].map(x=>x.toString(36).padStart(2,"0")).join("");store("team",TEAM);teamSync()}
  const link=location.origin+location.pathname+"?equipe="+TEAM;
  try{await navigator.clipboard.writeText(link);status("Lien copié ! Envoie-le à ton pote : "+link)}catch(e){status("Envoie ce lien à ton pote : "+link)}};
// Raccourci PC (?pc=1) : passer à la version PC servie par notre serveur, en gardant l'équipe et le prénom.
if(new URLSearchParams(location.search).get("pc")==="1"&&location.origin!=="http://127.0.0.1:8099")location.replace("http://127.0.0.1:8099"+"/?equipe="+encodeURIComponent(TEAM)+"&nom="+encodeURIComponent(store("name")||""));
{const P=new URLSearchParams(location.search),q=P.get("equipe"),nm=P.get("nom");
  if(q&&/^[a-z0-9]{6,40}$/.test(q)){TEAM=q;store("team",q);history.replaceState(null,"",location.pathname)}
  if(nm&&!store("name"))store("name",nm.slice(0,20))}
// Retour sur l'app (ex. après le jeu sur iPhone) : resynchro équipe + scan rapide tout de suite.
document.addEventListener("visibilitychange",()=>{if(document.hidden)return;if(TEAM)teamSync();if($("auto").checked&&!$("go").disabled)run(Date.now()-LAST_FULL<FULL_EVERY)});
// Actualiser : recharge l'app (dernière version) ici et, en équipe, chez les autres.
$("reload").onclick=()=>{teamSend({t:"reload",at:Date.now()});setTimeout(()=>location.reload(),400)};
// « Bonnes affaires » : l'app apprend les prix habituels à chaque scan (gardés dans le navigateur).
// Elle signale quand le marché noir paie bien plus que d'habitude et que le prix habituel à Caerleon laisse du profit.
let TAB="flip",OPP=[],NEWEST=Infinity;
function learnLoad(){try{return JSON.parse(store("learn")||"{}")}catch(e){return {}}}
// Mémoire compacte par objet|qualité : [prix habituel marché noir, date (min), nb relevés, prix habituel Caerleon, date, nb].
function learn(rows,from,to){const L=learnLoad();
  const up=(e,v,d,i)=>{const m=Math.round(Date.parse(d+"Z")/60000);if(e[i+1]===m)return;e[i]=e[i]?Math.round(e[i]*.8+v*.2):v;e[i+1]=m;e[i+2]=(e[i+2]||0)+1};
  for(const r of rows){if(/_(RUNE|SOUL|RELIC)$/.test(r.item_id))continue;const k=r.item_id+"|"+r.quality;
    if(r.city===to&&r.buy_price_max&&ageMin(r.buy_price_max_date)<1440)up(L[k]||(L[k]=[0,0,0,0,0,0]),r.buy_price_max,r.buy_price_max_date,0);
    else if(r.city===from&&r.sell_price_min&&ageMin(r.sell_price_min_date)<1440)up(L[k]||(L[k]=[0,0,0,0,0,0]),r.sell_price_min,r.sell_price_min_date,3)}
  store("learn",JSON.stringify(L))}
function opps(rows,byId,from,to){
  const L=learnLoad(),tax=$("premium").checked?.04:.08,maxAge=+$("age").value,budget=+$("budget").value||Infinity,out=[];
  for(const r of rows){if(r.city!==to||!r.buy_price_max||ageMin(r.buy_price_max_date)>maxAge)continue;
    const it=byId.get(r.item_id),e=L[r.item_id+"|"+r.quality];if(!it||!Array.isArray(e)||!e[0]||!e[3]||e[2]<2||e[5]<2)continue;
    const ratio=r.buy_price_max/e[0];if(ratio<1.25)continue; // offre au moins 25 % au-dessus de l'habitude
    const buy=e[3],profit=r.buy_price_max*(1-tax)-buy;if(buy>budget||profit<=0)continue;
    const pct=profit/buy*100;if(pct>300)continue;
    out.push({it,q:r.quality,buy,sell:r.buy_price_max,profit,pct,ab:(Date.now()/60000-e[4]),sb:ageMin(r.buy_price_max_date),mode:"instant",city:from,opp:{ratio,usual:e[0]}})}
  return out.sort((x,y)=>y.profit-x.profit)}
// « Nos prix » : flips calculés seulement avec les ordres vus par NOTRE client Albion Data
// (serveur local nos_prix.py sur le PC). Le PC envoie ses meilleurs flips à l'équipe (sujet « -flips »).
const PC="http://127.0.0.1:8099",LOCAL=location.origin===PC?"/ordres":PC+"/ordres",LOC={"3005":"Caerleon","3003":"Black Market"};
let OURS=[],TODO=[],LOCAL_OK=false,OURS_BY="",OURS_AT=0,OURS_SENT="";
function toRows(d){const g=new Map();
  for(const o of d.ordres||[]){const city=LOC[o.l];if(!city||typeof o.i!=="string")continue;const k=o.i+"|"+o.q+"|"+city;let r=g.get(k);
    if(!r)g.set(k,r={item_id:o.i,quality:o.q,city,sell_price_min:0,sell_price_min_date:"0001",buy_price_max:0,buy_price_max_date:"0001",sell_amount:0,buy_amount:0});
    const p=Math.round(o.p/10000),iso=new Date(o.s*1000).toISOString().slice(0,19);
    if(o.t==="offer"){if(!r.sell_price_min||p<r.sell_price_min){r.sell_price_min=p;r.sell_amount=o.n;r.sell_price_min_date=iso}else if(p===r.sell_price_min){r.sell_amount+=o.n;if(iso>r.sell_price_min_date)r.sell_price_min_date=iso}}
    else if(o.t==="request"){if(p>r.buy_price_max){r.buy_price_max=p;r.buy_amount=o.n;r.buy_price_max_date=iso}else if(p===r.buy_price_max){r.buy_amount+=o.n;if(iso>r.buy_price_max_date)r.buy_price_max_date=iso}}}
  return [...g.values()]}
function pack(r){return {i:r.it[0],f:r.from?r.from[0]:0,m:r.mat?[r.mat.id,r.mat.n]:0,q:r.q,b:Math.round(r.buy),s:r.sell,p:Math.round(r.profit),c:Math.round(r.pct),a:Math.round(Math.min(Math.max(r.ab,r.sb),1e6)),n:r.n||0,u:r.up||"",o:r.pub?1:0,g:r.qb||r.q}}
function unpack(x,at,I){const it=I.get(x.i),from=x.f?I.get(x.f):undefined,el=(Date.now()-at)/60000;
  if(!it||(x.f&&!from)||![x.q,x.b,x.s,x.p,x.c,x.a,x.n].every(v=>typeof v==="number"))return null;
  return {it,from,mat:Array.isArray(x.m)&&typeof x.m[0]==="string"?{id:x.m[0],n:+x.m[1]||0}:undefined,q:x.q,qb:typeof x.g==="number"?x.g:x.q,buy:x.b,sell:x.s,profit:x.p,pct:x.c,ab:x.a+el,sb:x.a+el,n:x.n,up:typeof x.u==="string"&&x.u?x.u.slice(0,120):undefined,pub:x.o===1,mode:"instant",city:"Caerleon"}}
async function ours(byId,from,to){
  let d=null;try{const r=await fetch(LOCAL,{cache:"no-store"});if(r.ok)d=await r.json()}catch(e){}
  LOCAL_OK=!!d;if(!d)return;
  // Uniquement nos relevés (aucun prix public), matériaux d'amélioration compris.
  const L=toRows(d);OURS=compute(L,byId,from,to);
  // Ce que le marché noir demande (nos relevés) mais qu'on n'a pas encore vu à Caerleon : à chercher en jeu.
  const mine=new Set(L.filter(r=>r.city===from&&r.sell_price_min).map(r=>r.item_id+"|"+r.quality));
  TODO=L.filter(r=>r.city===to&&r.buy_price_max&&byId.has(r.item_id)&&!mine.has(r.item_id+"|"+r.quality)).sort((a,b)=>b.buy_price_max-a.buy_price_max).slice(0,12);OURS_BY=TEAM?me():"Moi";OURS_AT=Date.now();
  const seen=new Set(),top=OURS.filter(r=>!seen.has(r.it[0])&&seen.add(r.it[0])).slice(0,15).map(pack),j=JSON.stringify(top);
  if(TEAM&&j!==OURS_SENT){OURS_SENT=j;fetch(NTFY+teamTopic()+"-flips",{method:"POST",body:JSON.stringify({t:"flips",by:OURS_BY,at:OURS_AT,list:top})}).catch(()=>{})}}
function teamFlips(ev){if(LOCAL_OK||!DATA||!Array.isArray(ev.list)||typeof ev.at!=="number"||ev.at<OURS_AT)return;
  const I=new Map(DATA.items.map(y=>[y[0],y]));
  OURS=ev.list.slice(0,15).map(x=>unpack(x,ev.at,I)).filter(Boolean);OURS_BY=String(ev.by||"?").slice(0,20);OURS_AT=ev.at}
function oursInfo(){if(!LOCAL_OK&&/Windows/.test(navigator.userAgent))return (location.origin===PC?"Notre serveur ne répond pas : lance « Lancer nos prix.bat ».":"Sur ce PC, ouvre la version PC pour voir nos prix (lance d'abord « Lancer nos prix.bat »).")+(OURS_AT?` En attendant : flips envoyés par ${OURS_BY}.`:"");if(LOCAL_OK)return "Seulement les prix vus par ton client Albion Data (sur ce PC). ×N = combien le marché noir en demande à ce prix.";
  return OURS_AT?`Flips calculés avec les prix vus par ${OURS_BY}, envoyés il y a ${ago((Date.now()-OURS_AT)/60000)}. ×N = combien le marché noir en demande.`:"Les flips « Nos prix » viennent du PC de l'équipe qui lance « Lancer nos prix.bat »."}
function render(keep){feed();$("opp-n").textContent=OPP.length?OPP.length:"";$("ours-n").textContent=OURS.length?OURS.length:"";
  $("ours-info").hidden=TAB!=="ours";$("ours-info").textContent=oursInfo();
  if(TAB==="ours"&&LOCAL_OK&&TODO.length){const w=document.createElement("div");w.className="todo";const h=document.createElement("b");h.textContent="À chercher au marché de Caerleon (le marché noir les demande, tu ne les as pas encore vus). Clique pour copier le nom :";w.appendChild(h);
    const I=new Map(DATA.items.map(y=>[y[0],y]));for(const r of TODO){const it=I.get(r.item_id);if(!it)continue;const li=document.createElement("button");li.type="button";li.className="todo-it";li.title="Copier le nom (à coller dans la recherche du marché)";
      const im=document.createElement("img");im.alt="";im.loading="lazy";im.src=`https://render.albiononline.com/v1/item/${encodeURIComponent(r.item_id)}.png?size=64&quality=${r.quality}`;
      const t=document.createElement("span");t.textContent=`${it[1]} T${it[3]}.${it[4]} ${QUAL[r.quality]} · ×${r.buy_amount} à ${fmt(r.buy_price_max)}`;li.append(im,t);
      li.onclick=()=>navigator.clipboard.writeText(it[1]).then(()=>{t.textContent="✓ Nom copié : colle-le dans la recherche du marché";setTimeout(()=>render(true),1500)}).catch(()=>{});w.appendChild(li)}
    $("ours-info").appendChild(w)}
  // Sur le PC, le site github.io ne peut pas joindre 127.0.0.1 : bouton pour ouvrir la version PC servie par notre serveur.
  if(!LOCAL_OK&&location.origin!==PC&&/Windows/.test(navigator.userAgent)){const a=document.createElement("a");a.className="pinb";a.style.marginLeft="8px";a.textContent="Ouvrir la version PC (nos prix)";
    a.href=PC+"/?equipe="+encodeURIComponent(TEAM)+"&nom="+encodeURIComponent(store("name")||"");$("ours-info").appendChild(a)}show(TAB==="opp"?OPP:TAB==="ours"?OURS:LAST,keep)}
const TABS=["flip","ours","opp"];
for(const t of TABS)$("tab-"+t).onclick=()=>{TAB=t;for(const u of TABS)$("tab-"+u).classList.toggle("on",u===t);render(true)};
function show(all,keepStatus){
  const box=$("list");box.textContent="";
  const pins=pinsLoad(),pk=new Set(pins.map(p=>p.k)),fresh=new Map();for(const r of all){const k=pinKey(r);if(!fresh.has(k))fresh.set(k,r)}
  const pinned=pins.map(p=>fresh.has(p.k)?{...fresh.get(p.k),pinned:true,by:p.by}:{...p.r,pinned:true,by:p.by,old:true,ab:p.r.ab+(Date.now()-p.at)/60000,sb:p.r.sb+(Date.now()-p.at)/60000});
  // Un seul flip par objet vendu (le plus rentable).
  const seen=new Set(pinned.map(r=>r.it[0])),dn=doneLoad(),now=Date.now();
  const hidden=r=>{const d=dn[pinKey(r)];return d&&now-d.at<10800000&&priceT(r)<=d.t+120000};
  const rest=all.filter(r=>!pk.has(pinKey(r))&&!hidden(r)&&!seen.has(r.it[0])&&seen.add(r.it[0])).slice(0,SHOWN);
  const list=[...pinned,...rest];
  // Mise en avant : flips nouveaux depuis le scan précédent, et meilleur flip s'il bat tes flips gardés.
  const maxPin=Math.max(0,...pinned.map(r=>r.profit)),top=rest[0];
  const isNew=r=>TAB==="flip"&&PREV&&!PREV.has(pinKey(r));
  const better=top&&pinned.length&&top.profit>maxPin;
  if(!keepStatus&&TAB==="flip"){if(top&&(better||isNew(top))&&!document.hasFocus())document.title="★ Meilleur flip ! – Albion Flip";PREV=new Set(rest.map(pinKey))}
  $("stats").hidden=!list.length;
  if(!list.length){const d=document.createElement("div");d.className="empty";d.textContent=TAB==="ours"?"Aucun flip avec nos prix. Sur le PC : lance « Lancer nos prix.bat », puis ouvre le marché de Caerleon et le marché noir (onglet vente) en jeu.":TAB==="opp"?"Aucune bonne affaire repérée pour l'instant. L'app apprend les prix habituels à chaque scan : plus tu l'utilises, plus elle en trouve.":"Aucun flip rentable avec ces réglages. Essaie un âge de prix plus long ou une autre catégorie.";box.appendChild(d);
    // Prix de Caerleon trop vieux pour le réglage : le dire et proposer un réglage qui marche.
    const age=$("age"),opt=[...age.options].find(o=>+o.value>=NEWEST);
    if(TAB==="flip"&&NEWEST>+age.value&&NEWEST<Infinity){d.textContent=`Personne n'a relevé les prix de Caerleon depuis ${ago(NEWEST)}. Ouvre le marché de Caerleon en jeu avec Albion Data Client, ou regarde avec des prix plus vieux.`;
      if(opt){const b=document.createElement("button");b.type="button";b.className="pinb";b.style.marginTop="10px";b.textContent=`Voir avec les prix de moins de ${opt.textContent}`;
        b.onclick=()=>{age.value=opt.value;run(false)};d.append(document.createElement("br"),b)}}
    if(!keepStatus)status("0 résultat.");return}
  $("s-n").textContent=list.length;$("s-best").textContent="+"+fmt(list[0].profit);
  $("s-top").textContent="+"+fmt(list.slice(0,10).reduce((s,r)=>s+r.profit,0));
  if(!keepStatus)status(`Classés du plus gros profit au plus petit · mis à jour à ${new Date().toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}`);
  list.forEach((r,i)=>{
    const row=document.createElement("article");row.className="row";
    const src=r.from||r.it,ic=document.createElement("div");ic.className="trade";
    const buy=pic(src[0],r.qb||r.q,src[4],"Acheter","buy",`${src[1]} T${src[3]}.${src[4]}`);
    const n0=i-pinned.length,rk=document.createElement("span");rk.className="rank"+(r.pinned?" pin":n0<3?" r"+(n0+1):"");rk.textContent=r.pinned?"★":r.n?"×"+r.n:n0+1;if(r.n){rk.classList.add("qty");rk.title=`Le marché noir en demande ${r.n} à ce prix`}buy.firstChild.appendChild(rk);
    if(r.pinned)row.classList.add("pinned");
    if(r===top&&(better||isNew(r)))row.classList.add("best");
    const ar=document.createElement("span");ar.className="arrow";ar.textContent="→";
    ic.append(buy);
    if(r.mat)ic.append(pic(r.mat.id,1,0,"+"+r.mat.n,"mat",`${r.mat.n} ${MAT_FR[src[4]]}`));
    ic.append(ar,pic(r.it[0],r.q,r.it[4],"Vendre","sell",`${r.it[1]} T${r.it[3]}.${r.it[4]}`));
    const mid=document.createElement("div");mid.style.minWidth="0";
    const n=document.createElement("div");n.className="name";
    if(r===top&&better){const b=document.createElement("span");b.className="hot";b.textContent="Mieux que ton flip en cours";n.appendChild(b)}
    else if(!r.pinned&&isNew(r)){const b=document.createElement("span");b.className="hot new";b.textContent="Nouveau";n.appendChild(b)}
    n.append(r.it[1]);
    const tg=document.createElement("span");tg.className="tag";tg.textContent=`T${r.it[3]}.${r.it[4]} · qualité ${QUAL[r.q]}`;n.appendChild(tg);
    const f=document.createElement("div");f.className="flow";
    const b1=document.createElement("b");b1.textContent=fmt(r.buy);const ar2=document.createElement("span");ar2.className="arrow";ar2.textContent="→";
    const b2=document.createElement("b");b2.textContent=fmt(r.sell);
    const ag=document.createElement("span");ag.className="age";ag.textContent=`vu il y a ${ago(Math.max(r.ab,r.sb))}`;
    if(r.pub){ag.textContent+=" · Caerleon : prix public, à vérifier";ag.classList.add("pub")}
    f.append(r.city&&$("from").value==="all"?`${r.city} `:"",b1,ar2,b2,ag);
    mid.append(n,f);
    if(r.up){const u=document.createElement("div");u.className="upg";u.textContent="Amélioration : "+r.up;mid.appendChild(u)}
    if(r.opp){const u=document.createElement("div");u.className="upg opp";u.textContent=`Le marché noir paie ${r.opp.ratio.toFixed(1).replace(".",",")} fois son prix habituel (${fmt(r.opp.usual)}). Achat = prix habituel à Caerleon : vérifie-le en jeu.`;mid.appendChild(u)}
    const p=document.createElement("div");p.className="profit";
    const g=document.createElement("span");g.className="gain";g.textContent="+"+fmt(r.profit);
    const s=document.createElement("small");s.textContent=(r.old?"plus vu rentable · ancien prix":r.pct.toFixed(0)+" % de marge")+(r.pinned&&r.by&&TEAM?` · gardé par ${r.by}`:"");
    const pb=document.createElement("button");pb.type="button";pb.className="pinb";pb.textContent=r.pinned?"Retirer":"Garder";
    pb.title=r.pinned?"Ne plus garder ce flip en haut":"Garder ce flip en haut de la liste, même après un nouveau scan";pb.onclick=()=>togglePin(r);
    const db=document.createElement("button");db.type="button";db.className="pinb done";db.textContent="Fait ✓";
    db.title="Flip terminé : le cacher jusqu'à ce que ses prix soient remis à jour";db.onclick=()=>markDone(r);
    const bt=document.createElement("div");bt.className="btns";bt.append(pb,db);
    p.append(g,s,bt);
    row.append(ic,mid,p);box.appendChild(row);
  });
}

$("go").onclick=()=>run(false);
window.addEventListener("focus",()=>{document.title="Albion Flip Caerleon"});
let AUTO=null;
// Auto : scan rapide des objets rentables récents chaque minute, scan complet toutes les 10 min.
$("auto").onchange=()=>{clearInterval(AUTO);AUTO=null;store("auto",$("auto").checked?"1":"0");
  if($("auto").checked){CACHE={};if(!$("go").disabled)run(false);AUTO=setInterval(()=>{if(!$("go").disabled&&!document.hidden){CACHE={};run(Date.now()-LAST_FULL<FULL_EVERY)}},60000)}};
fillCities();teamUI();loadItems().catch(()=>status("Impossible de charger la liste des objets.")).finally(()=>{teamSync();if(location.origin===PC&&!$("auto").checked)run(false)});
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});

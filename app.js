const CITIES=["Caerleon","Bridgewatch","Fort Sterling","Lymhurst","Martlock","Thetford","Brecilien","Black Market"];
const CITY_FR={"Black Market":"Marché noir (Caerleon)"};
const QUAL=["","Normale","Bonne","Remarquable","Excellente","Chef-d'œuvre"];
const MATS=["RUNE","SOUL","RELIC"],MAT_FR=["runes","âmes","reliques"];
const $=id=>document.getElementById(id);
let DATA=null,CACHE={};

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
  const cat=$("cat");DATA.cats.forEach(([k,l],i)=>{const o=document.createElement("option");o.value=i;o.textContent=l;cat.appendChild(o)});
  const v=store("cat");if(v)cat.value=v;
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

async function run(){
  const from=$("from").value,to=$("to").value;
  if(from===to){status("Choisis deux villes différentes.");return}
  ["from","to","server","mode","age","cat","tier","budget"].forEach(id=>store(id,$(id).value));store("premium",$("premium").checked?"1":"0");store("upg",$("upg").checked?"1":"0");
  $("go").disabled=true;$("prog").style.width="0";skeleton();
  try{
    const D=await loadItems();
    const cat=$("cat").value,tier=$("tier").value;
    const items=D.items.filter(x=>(cat==="all"||x[2]==+cat)&&(tier==="all"||x[3]==+tier));
    const byId=new Map(items.map(x=>[x[0],x]));
    const ids=items.map(x=>x[0]);
    if($("upg").checked)for(const t of [4,5,6,7,8])for(const m of MATS)ids.push(`T${t}_${m}`);
    const chunks=[];for(let i=0;i<ids.length;i+=250)chunks.push(ids.slice(i,i+250));
    const ck=[$("server").value,from,to,cat,tier,$("upg").checked].join("|");
    if(CACHE.key===ck&&Date.now()-CACHE.at<180000){show(compute(CACHE.rows,byId,from,to));$("prog").style.width="100%";$("go").disabled=false;return}
    const rows=[];let done=0;
    status(`Scan de ${ids.length} objets…`);
    const host=$("server").value;
    const queue=chunks.slice();
    const locs=from==="all"?[...CITIES.filter(c=>c!=="Black Market"&&c!==to),to]:[from,to];
    let failed=0;
    for(const c of queue){
      try{rows.push(...await fetchChunk(host,c,locs))}catch(e){failed++}
      done++;$("prog").style.width=(100*done/chunks.length)+"%";status(`Scan… ${done}/${chunks.length}`);
      await new Promise(s=>setTimeout(s,350));
    }
    if(failed===chunks.length)throw new Error("Le serveur de prix ne répond pas. Réessaie dans une minute.");
    if(!failed)CACHE={key:ck,at:Date.now(),rows};
    show(compute(rows,byId,from,to));
    if(failed)status($("status").textContent+` (${failed} paquet(s) d'objets non scannés : serveur saturé)`);
  }catch(e){status(e.message||"Erreur réseau : vérifie ta connexion.")}
  $("go").disabled=false;
}

function compute(rows,byId,from,to){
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
  for(const [k,a] of A){const b=B.get(k);if(!b)continue;
    const buy=a.sell_price_min,ab=ageMin(a.sell_price_min_date);
    if(!buy||ab>maxAge||buy>budget)continue;
    let sell,sb;
    if(mode==="instant"){sell=b.buy_price_max;sb=ageMin(b.buy_price_max_date)}else{sell=b.sell_price_min?b.sell_price_min-1:0;sb=ageMin(b.sell_price_min_date)}
    if(!sell||sb>maxAge)continue;
    const net=sell*(1-tax-(mode==="order"?.025:0)),profit=net-buy;
    if(profit<=0||!byId.has(a.item_id))continue;
    const pct=profit/buy*100;if(pct>300)continue; // prix aberrant probable
    out.push({it:byId.get(a.item_id),q:a.quality,buy,sell,profit,pct,ab,sb,mode,city:a.city});
  }
  if($("upg").checked){
    const MP=new Map();for(const r of rows)if(r.quality===1&&/_(RUNE|SOUL|RELIC)$/.test(r.item_id))MP.set(r.city+"|"+r.item_id,r);
    // Amélioration : acheter la version .e à la ville d'achat + matériaux, revendre la version .e+1
    for(const [k,a] of A){const it=byId.get(a.item_id);if(!it)continue;
      const base=it[0].split("@")[0],e=it[4],cnt=DATA.up[base];if(!cnt||e>2)continue;
      const mat=MP.get(a.city+"|"+`T${it[3]}_${MATS[e]}`),buy=a.sell_price_min;
      if(!mat||!mat.sell_price_min||ageMin(mat.sell_price_min_date)>maxAge*4)continue;
      if(!buy||ageMin(a.sell_price_min_date)>maxAge)continue;
      const tgt=`${base}@${e+1}`,b=B.get(tgt+"|"+a.quality);if(!b||!byId.has(tgt))continue;
      let sell,sb;if(mode==="instant"){sell=b.buy_price_max;sb=ageMin(b.buy_price_max_date)}else{sell=b.sell_price_min?b.sell_price_min-1:0;sb=ageMin(b.sell_price_min_date)}
      if(!sell||sb>maxAge)continue;
      const upCost=cnt[e]*mat.sell_price_min,total=buy+upCost;if(total>budget)continue;
      const profit=sell*(1-tax-(mode==="order"?.025:0))-total;if(profit<=0)continue;
      const pct=profit/total*100;if(pct>300)continue;
      out.push({it:byId.get(tgt),from:it,city:a.city,q:a.quality,buy:total,sell,profit,pct,ab:ageMin(a.sell_price_min_date),sb,mode,
        up:`${fmt(buy)} (.${e}) + ${cnt[e]} ${MAT_FR[e]} × ${fmt(mat.sell_price_min)} = ${fmt(upCost)}`});
    }
  }
  return out.sort((x,y)=>y.profit-x.profit).slice(0,60);
}

const ENCH_VAR=["var(--e0)","var(--e1)","var(--e2)","var(--e3)","var(--e4)"];
function skeleton(){const box=$("list");box.textContent="";for(let i=0;i<4;i++){const d=document.createElement("div");d.className="skel";box.appendChild(d)}}
function show(list){
  const box=$("list");box.textContent="";
  $("stats").hidden=!list.length;
  if(!list.length){const d=document.createElement("div");d.className="empty";d.textContent="Aucun flip rentable avec ces réglages. Essaie un âge de prix plus long ou une autre catégorie.";box.appendChild(d);status("0 résultat.");return}
  $("s-n").textContent=list.length;$("s-best").textContent="+"+fmt(list[0].profit);
  $("s-top").textContent="+"+fmt(list.slice(0,10).reduce((s,r)=>s+r.profit,0));
  status(`Classés du plus gros profit au plus petit · mis à jour à ${new Date().toLocaleTimeString("fr-FR",{hour:"2-digit",minute:"2-digit"})}`);
  list.forEach((r,i)=>{
    const row=document.createElement("article");row.className="row";
    const ic=document.createElement("div");ic.className="icon";ic.style.setProperty("--ec",ENCH_VAR[r.it[4]]||ENCH_VAR[0]);
    const img=document.createElement("img");img.loading="lazy";img.alt="";img.src=`https://render.albiononline.com/v1/item/${encodeURIComponent(r.it[0])}.png?size=104&quality=${r.q}`;
    const rk=document.createElement("span");rk.className="rank"+(i<3?" r"+(i+1):"");rk.textContent=i+1;ic.append(img,rk);
    const mid=document.createElement("div");mid.style.minWidth="0";
    const n=document.createElement("div");n.className="name";n.textContent=r.it[1];
    const tg=document.createElement("span");tg.className="tag";tg.textContent=`T${r.it[3]}.${r.it[4]} · qualité ${QUAL[r.q]}`;n.appendChild(tg);
    const f=document.createElement("div");f.className="flow";
    const b1=document.createElement("b");b1.textContent=fmt(r.buy);const ar=document.createElement("span");ar.className="arrow";ar.textContent="→";
    const b2=document.createElement("b");b2.textContent=fmt(r.sell);
    const ag=document.createElement("span");ag.className="age";ag.textContent=`vu il y a ${ago(Math.max(r.ab,r.sb))}`;
    f.append(r.city&&$("from").value==="all"?`${r.city} `:"",b1,ar,b2,ag);
    mid.append(n,f);
    if(r.up){const u=document.createElement("div");u.className="upg";u.textContent="Amélioration : "+r.up;mid.appendChild(u)}
    const p=document.createElement("div");p.className="profit";
    const g=document.createElement("span");g.className="gain";g.textContent="+"+fmt(r.profit);
    const s=document.createElement("small");s.textContent=r.pct.toFixed(0)+" % de marge";p.append(g,s);
    row.append(ic,mid,p);box.appendChild(row);
  });
}

$("go").onclick=run;
let AUTO=null;
$("auto").onchange=()=>{clearInterval(AUTO);AUTO=null;store("auto",$("auto").checked?"1":"0");
  if($("auto").checked){CACHE={};if(!$("go").disabled)run();AUTO=setInterval(()=>{if(!$("go").disabled&&!document.hidden){CACHE={};run()}},240000)}};
fillCities();loadItems().catch(()=>status("Impossible de charger la liste des objets."));
if("serviceWorker" in navigator)navigator.serviceWorker.register("sw.js").catch(()=>{});

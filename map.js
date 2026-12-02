// Onglet Carte : points de récolte notés à la main, mémorisés sur l'appareil, chemin le plus court.
(() => {
const $ = id => document.getElementById(id);
const TYPES = [
  {k:"bois", n:"Bois", c:"#c9893a", id:"WOOD"}, {k:"pierre", n:"Pierre", c:"#a7b0ba", id:"ROCK"},
  {k:"minerai", n:"Minerai", c:"#4f9be8", id:"ORE"}, {k:"fibre", n:"Fibre", c:"#5fc46e", id:"FIBER"}, {k:"peau", n:"Peau", c:"#e0707a", id:"HIDE"}];
// Couleurs d'enchantement comme en jeu : .0 gris, .1 vert, .2 bleu, .3 violet, .4 or
const ENCH = ["#8d939b", "#3fbf63", "#3d8ef0", "#a55ef0", "#e8b53a"];
const ICONS = {};
function itemId(type, t, e){ const T = TYPES.find(x => x.k === type) || TYPES[0]; return e ? `T${t}_${T.id}_LEVEL${e}@${e}` : `T${t}_${T.id}`; }
function iconUrl(id){ return `https://render.albiononline.com/v1/item/${encodeURIComponent(id)}.png?size=80`; }
function icon(id){
  if(ICONS[id]) return ICONS[id];
  const im = new Image(); im.onload = () => draw(); im.onerror = () => { im.bad = true; }; im.src = iconUrl(id); ICONS[id] = im; return im;
}
const RESPAWN = 30 * 60000, DANGER_MS = 15 * 60000, DANGER_R = 0.09;
let S = {zones:{}, cur:null}, pick = {type:"bois", t:5, e:0}, pending = null, sel = null, route = null, hereMode = false, dangerMode = false;
const bgCache = {};

function load(){ try{ const v = JSON.parse(localStorage.getItem("af-map") || "null"); if(v && v.zones) S = v; }catch(e){} }
function save(){ try{ localStorage.setItem("af-map", JSON.stringify(S)); }catch(e){ status("Mémoire du navigateur pleine ou bloquée : les points ne seront pas gardés."); } }
function status(t){ $("m-status").textContent = t; }
function zone(){ return S.cur ? S.zones[S.cur] : null; }

// ---------- onglets ----------
function showTab(name){
  const carte = name === "carte";
  $("v-flip").hidden = carte; $("v-carte").hidden = !carte;
  $("t-flip").setAttribute("aria-selected", String(!carte)); $("t-carte").setAttribute("aria-selected", String(carte));
  if(carte){ resize(); }
}
$("t-flip").onclick = () => { location.hash = ""; showTab("flip"); };
$("t-carte").onclick = () => { location.hash = "carte"; showTab("carte"); };
window.addEventListener("hashchange", () => showTab(location.hash === "#carte" ? "carte" : "flip"));

// ---------- zones ----------
function fillZones(){
  const s = $("m-zone"); s.textContent = "";
  const names = Object.keys(S.zones).sort();
  if(!names.length){ const o = document.createElement("option"); o.value = ""; o.textContent = "Aucune zone : crée-en une"; s.appendChild(o); }
  for(const n of names){ const o = document.createElement("option"); o.value = n; o.textContent = n; s.appendChild(o); }
  s.value = S.cur || "";
}
$("m-zone").onchange = () => { S.cur = $("m-zone").value || null; route = null; sel = null; pending = null; hidePanels(); save(); draw(); };
$("m-add").onclick = () => {
  const n = $("m-newzone").value.trim();
  if(!n){ status("Écris le nom de la zone, puis appuie sur « Créer la zone »."); return; }
  if(!S.zones[n]) S.zones[n] = {pts:[], me:null};
  S.cur = n; $("m-newzone").value = ""; route = null; save(); fillZones(); draw(); status(`Zone « ${n} » prête. Touche la carte pour ajouter une ressource.`);
};
const delBtn = $("m-del"); let delArmed = false;
delBtn.onclick = () => {
  if(!S.cur) return;
  if(!delArmed){ delArmed = true; delBtn.textContent = "Confirmer la suppression"; setTimeout(() => { delArmed = false; delBtn.textContent = "Supprimer la zone"; }, 4000); return; }
  try{ localStorage.removeItem("af-bg-" + S.cur); }catch(e){}
  delete S.zones[S.cur]; S.cur = Object.keys(S.zones)[0] || null; delArmed = false; delBtn.textContent = "Supprimer la zone";
  route = null; save(); fillZones(); draw(); status("Zone supprimée.");
};

// ---------- image de fond (capture de la carte en jeu) ----------
$("m-bg").onchange = e => {
  const f = e.target.files[0]; e.target.value = "";
  if(!f || !S.cur){ if(!S.cur) status("Crée d'abord une zone."); return; }
  const img = new Image(), url = URL.createObjectURL(f);
  img.onload = () => {
    const max = 1100, k = Math.min(1, max / Math.max(img.width, img.height));
    const c = document.createElement("canvas"); c.width = Math.round(img.width * k); c.height = Math.round(img.height * k);
    c.getContext("2d").drawImage(img, 0, 0, c.width, c.height); URL.revokeObjectURL(url);
    const data = c.toDataURL("image/jpeg", 0.72);
    try{ localStorage.setItem("af-bg-" + S.cur, data); }catch(err){ status("Image trop lourde pour la mémoire du navigateur."); }
    delete bgCache[S.cur]; draw(); status("Image de la carte ajoutée.");
  };
  img.onerror = () => status("Ce fichier n'est pas une image lisible.");
  img.src = url;
};
function bg(){
  if(!S.cur) return null;
  if(bgCache[S.cur]) return bgCache[S.cur];
  let d = null; try{ d = localStorage.getItem("af-bg-" + S.cur); }catch(e){}
  if(!d) return null;
  const img = new Image(); img.onload = draw; img.src = d; bgCache[S.cur] = img; return img;
}

// ---------- filtres ----------
const tsel = $("m-type");
for(const t of TYPES){ const o = document.createElement("option"); o.value = t.k; o.textContent = t.n; tsel.appendChild(o); }
tsel.onchange = $("m-tmin").onchange = () => { route = null; draw(); };
function visible(p){
  return (tsel.value === "all" || p.type === tsel.value) && p.t >= +$("m-tmin").value;
}
function ready(p){ return !p.h || Date.now() - p.h > RESPAWN; }

// ---------- sélecteur de ressource ----------
function chips(box, items, cur, onPick){
  box.textContent = "";
  for(const it of items){
    const b = document.createElement("button"); b.type = "button"; b.className = "chip" + (it.v === cur ? " on" : "") + (it.img ? " ichip" : "");
    if(it.img){ const im = document.createElement("img"); im.src = it.img; im.alt = ""; im.width = 28; im.height = 28; b.appendChild(im); }
    if(it.c){ b.style.boxShadow = `inset 0 0 0 2px ${it.c}`; }
    b.append(it.n);
    b.onclick = () => { onPick(it.v); renderPick(); };
    box.appendChild(b);
  }
}
function renderPick(){
  chips($("m-types"), TYPES.map(t => ({v:t.k, n:t.n, c:t.c, img: iconUrl(itemId(t.k, pick.t, pick.e))})), pick.type, v => pick.type = v);
  chips($("m-tiers"), [4,5,6,7,8].map(v => ({v, n:"T" + v})), pick.t, v => pick.t = v);
  chips($("m-ench"), [0,1,2,3,4].map(v => ({v, n:`${pick.t}.${v}`, c: ENCH[v]})), pick.e, v => pick.e = v);
}
function hidePanels(){ $("m-pick").hidden = true; $("m-act").hidden = true; }
$("m-cancel").onclick = () => { pending = null; hidePanels(); draw(); };
$("m-save").onclick = () => {
  const z = zone(); if(!z || !pending) return;
  z.pts.push({id: Date.now().toString(36) + Math.random().toString(36).slice(2,6), x: pending.x, y: pending.y, type: pick.type, t: pick.t, e: pick.e, h: 0});
  pending = null; route = null; hidePanels(); save(); draw();
  status(`${z.pts.length} ressource(s) notée(s) dans cette zone.`);
};
$("m-done").onclick = () => { if(sel){ sel.h = Date.now(); save(); } sel = null; route = null; hidePanels(); draw(); status("Marquée récoltée : grisée 30 min."); };
$("m-gone").onclick = () => { const z = zone(); if(z && sel){ z.pts = z.pts.filter(p => p !== sel); save(); } sel = null; route = null; hidePanels(); draw(); status("Ressource retirée de la mémoire."); };
$("m-close").onclick = () => { sel = null; hidePanels(); draw(); };
function dangers(){ const z = zone(); if(!z) return []; z.dz = (z.dz || []).filter(d => Date.now() - d.at < DANGER_MS); return z.dz; }
function inDanger(p){ return dangers().some(d => Math.hypot(d.x - p.x, d.y - p.y) < DANGER_R); }
$("m-danger").onclick = () => { dangerMode = !dangerMode; hereMode = false; $("m-here").setAttribute("aria-pressed", "false"); $("m-danger").setAttribute("aria-pressed", String(dangerMode)); status(dangerMode ? "Touche la carte là où tu as vu des joueurs. Touche une zone rouge pour l'enlever." : ""); };
$("m-here").onclick = () => { dangerMode = false; $("m-danger").setAttribute("aria-pressed", "false"); hereMode = !hereMode; $("m-here").setAttribute("aria-pressed", String(hereMode)); status(hereMode ? "Touche la carte à l'endroit où tu es." : ""); };

// ---------- canvas ----------
const cv = $("m-canvas"), ctx = cv.getContext("2d");
function resize(){
  const w = cv.clientWidth || 600, dpr = Math.min(2, window.devicePixelRatio || 1);
  cv.width = cv.height = Math.round(w * dpr); draw();
}
window.addEventListener("resize", () => { if(!$("v-carte").hidden) resize(); });
function css(v){ return getComputedStyle(document.documentElement).getPropertyValue(v).trim(); }
function draw(){
  const W = cv.width, z = zone();
  ctx.fillStyle = css("--raise"); ctx.fillRect(0, 0, W, W);
  const img = bg();
  if(img && img.complete && img.naturalWidth){
    const k = Math.min(W / img.naturalWidth, W / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    ctx.globalAlpha = .85; ctx.drawImage(img, (W - w) / 2, (W - h) / 2, w, h); ctx.globalAlpha = 1;
  } else {
    ctx.strokeStyle = css("--line"); ctx.lineWidth = 1;
    for(let i = 1; i < 10; i++){ const p = Math.round(W * i / 10) + .5; ctx.beginPath(); ctx.moveTo(p, 0); ctx.lineTo(p, W); ctx.moveTo(0, p); ctx.lineTo(W, p); ctx.stroke(); }
  }
  if(!z){ ctx.fillStyle = css("--muted"); ctx.font = `${Math.round(W/28)}px Inter, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.fillText("Crée une zone pour commencer", W/2, W/2); return; }
  const dpr = Math.min(2, window.devicePixelRatio || 1), r = Math.max(W / 34, 15 * dpr);
  if(route && route.length > 1){
    ctx.strokeStyle = css("--accent"); ctx.lineWidth = Math.max(2, r / 5); ctx.setLineDash([r / 1.6, r / 2.4]); ctx.lineCap = "round"; ctx.beginPath();
    route.forEach((p, i) => i ? ctx.lineTo(p.x * W, p.y * W) : ctx.moveTo(p.x * W, p.y * W)); ctx.stroke(); ctx.setLineDash([]);
  }
  for(const d of dangers()){
    const left = 1 - (Date.now() - d.at) / DANGER_MS, R = DANGER_R * W;
    ctx.beginPath(); ctx.arc(d.x * W, d.y * W, R, 0, Math.PI * 2);
    ctx.fillStyle = css("--bad"); ctx.globalAlpha = .12 + .14 * left; ctx.fill(); ctx.globalAlpha = .9;
    ctx.lineWidth = Math.max(2, r / 7); ctx.setLineDash([r / 2, r / 3]); ctx.strokeStyle = css("--bad"); ctx.stroke(); ctx.setLineDash([]);
    ctx.fillStyle = css("--bad"); ctx.font = `700 ${Math.round(r * .9)}px Inter, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.fillText("⚠ " + Math.ceil(left * DANGER_MS / 60000) + " min", d.x * W, d.y * W - R + r * .8); ctx.textBaseline = "alphabetic"; ctx.globalAlpha = 1;
  }
  const order = new Map(); if(route) route.forEach((p, i) => { if(!p.me) order.set(p, i + (z.me ? 0 : 1)); });
  for(const p of z.pts){
    if(!visible(p)) continue;
    const T = TYPES.find(t => t.k === p.type) || TYPES[0], on = ready(p), x = p.x * W, y = p.y * W;
    ctx.globalAlpha = on ? 1 : .35;
    // pastille : fond, icône officielle, contour couleur du type
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = css("--panel"); ctx.fill();
    const im = icon(itemId(p.type, p.t, p.e));
    if(im.complete && im.naturalWidth && !im.bad){ ctx.save(); ctx.beginPath(); ctx.arc(x, y, r * .92, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(im, x - r * 1.15, y - r * 1.15, r * 2.3, r * 2.3); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(x, y, r * .55, 0, Math.PI * 2); ctx.fillStyle = T.c; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = Math.max(2.5, r / 5); ctx.strokeStyle = T.c; ctx.stroke();
    if(p === sel){ ctx.beginPath(); ctx.arc(x, y, r * 1.28, 0, Math.PI * 2); ctx.lineWidth = Math.max(2, r / 7); ctx.strokeStyle = css("--fg"); ctx.stroke(); }
    // étiquette tier.enchant, couleur de l'enchantement
    const label = `${p.t}.${p.e}`; ctx.font = `700 ${Math.round(r * .62)}px "JetBrains Mono", ui-monospace, monospace`;
    const tw = ctx.measureText(label).width + r * .5, th = r * .78, lx = x - tw / 2, ly = y + r * .72;
    ctx.fillStyle = ENCH[p.e] || ENCH[0]; roundRect(lx, ly, tw, th, th / 2); ctx.fill();
    ctx.fillStyle = "#0b0c0e"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(label, x, ly + th / 2 + 1);
    // numéro d'ordre du chemin
    if(order.has(p)){
      const bx = x + r * .8, by = y - r * .8, br = r * .42;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fillStyle = css("--accent"); ctx.fill();
      ctx.fillStyle = "#0b0c0e"; ctx.font = `700 ${Math.round(br * 1.15)}px Inter, system-ui, sans-serif`; ctx.fillText(String(order.get(p)), bx, by + 1);
    }
    ctx.textBaseline = "alphabetic"; ctx.globalAlpha = 1;
  }
  if(z.me){
    const x = z.me.x * W, y = z.me.y * W;
    ctx.beginPath(); ctx.moveTo(x, y - r * 1.4); ctx.lineTo(x + r, y + r); ctx.lineTo(x - r, y + r); ctx.closePath();
    ctx.fillStyle = css("--accent"); ctx.fill(); ctx.strokeStyle = "#0b0c0e"; ctx.lineWidth = r / 6; ctx.stroke();
  }
  if(pending){ ctx.beginPath(); ctx.arc(pending.x * W, pending.y * W, r, 0, Math.PI * 2); ctx.strokeStyle = css("--accent"); ctx.lineWidth = r / 3; ctx.stroke(); }
}
cv.addEventListener("click", ev => {
  const z = zone(); if(!z){ status("Crée d'abord une zone."); return; }
  const b = cv.getBoundingClientRect(), x = (ev.clientX - b.left) / b.width, y = (ev.clientY - b.top) / b.height;
  if(dangerMode){
    const ds = dangers(), hit = ds.find(d => Math.hypot(d.x - x, d.y - y) < DANGER_R);
    if(hit) z.dz = ds.filter(d => d !== hit); else z.dz = ds.concat({x, y, at: Date.now()});
    dangerMode = false; $("m-danger").setAttribute("aria-pressed", "false"); route = null; save(); draw();
    status(hit ? "Zone de danger retirée." : "Zone de danger posée pour 15 min : le chemin l'évitera."); return;
  }
  if(hereMode){ z.me = {x, y}; hereMode = false; $("m-here").setAttribute("aria-pressed", "false"); route = null; save(); draw(); status("Position enregistrée. Calcule le chemin."); return; }
  let best = null, bd = 0.05;
  for(const p of z.pts){ if(!visible(p)) continue; const d = Math.hypot(p.x - x, p.y - y); if(d < bd){ bd = d; best = p; } }
  hidePanels();
  if(best){
    sel = best; pending = null;
    const t = TYPES.find(t => t.k === best.type);
    $("m-acttxt").textContent = `${t ? t.n : best.type} T${best.t}.${best.e}` + (ready(best) ? "" : " (récoltée, réapparition en attente)");
    $("m-act").hidden = false;
  } else { sel = null; pending = {x, y}; renderPick(); $("m-pick").hidden = false; }
  draw();
});

// ---------- chemin le plus court (plus proche voisin + amélioration 2-opt) ----------
function roundRect(x, y, w, h, rr){ ctx.beginPath(); ctx.moveTo(x + rr, y); ctx.arcTo(x + w, y, x + w, y + h, rr); ctx.arcTo(x + w, y + h, x, y + h, rr); ctx.arcTo(x, y + h, x, y, rr); ctx.arcTo(x, y, x + w, y, rr); ctx.closePath(); }
function segDanger(a, b){ // pénalité si le trajet traverse une zone de danger
  let pen = 0;
  for(const d of dangers()){
    const vx = b.x - a.x, vy = b.y - a.y, L = vx * vx + vy * vy || 1e-9, t = Math.max(0, Math.min(1, ((d.x - a.x) * vx + (d.y - a.y) * vy) / L));
    if(Math.hypot(a.x + t * vx - d.x, a.y + t * vy - d.y) < DANGER_R) pen += 2;
  }
  return pen;
}
function dist(a, b){ return Math.hypot(a.x - b.x, a.y - b.y) + segDanger(a, b); }
function len(path){ let s = 0; for(let i = 1; i < path.length; i++) s += dist(path[i-1], path[i]); return s; }
$("m-route").onclick = () => {
  const z = zone(); if(!z){ status("Crée d'abord une zone."); return; }
  const all = z.pts.filter(p => visible(p) && ready(p)), pts = all.filter(p => !inDanger(p)), skipped = all.length - pts.length;
  if(!pts.length){ route = null; draw(); status("Aucune ressource disponible avec ces filtres."); return; }
  const start = z.me ? {x: z.me.x, y: z.me.y, me: true} : pts[0];
  const left = pts.filter(p => p !== start), path = [start];
  while(left.length){ const cur = path[path.length - 1]; let bi = 0; for(let i = 1; i < left.length; i++) if(dist(cur, left[i]) < dist(cur, left[bi])) bi = i; path.push(left.splice(bi, 1)[0]); }
  let better = true, guard = 0;
  while(better && guard++ < 200){
    better = false;
    for(let i = 1; i < path.length - 1; i++) for(let j = i + 1; j < path.length; j++){
      const cand = path.slice(0, i).concat(path.slice(i, j + 1).reverse(), path.slice(j + 1));
      if(len(cand) + 1e-9 < len(path)){ path.splice(0, path.length, ...cand); better = true; }
    }
  }
  route = path; draw();
  status(`Chemin de ${pts.length} ressource(s), à suivre dans l'ordre des numéros.` + (skipped ? ` ${skipped} ressource(s) ignorée(s) : zone de danger.` : "") + (z.me ? "" : " Astuce : place « Je suis ici » pour partir de ta position."));
};

load(); fillZones(); renderPick();
showTab(location.hash === "#carte" ? "carte" : "flip");
})();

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
  const W = cv.width, z = zone(), dpr = Math.min(2, window.devicePixelRatio || 1);
  const BG = css("--panel"), LINE = css("--line"), FG = css("--fg"), MUTED = css("--muted"), ACC = css("--accent"), BAD = css("--bad");
  ctx.clearRect(0, 0, W, W); ctx.fillStyle = BG; ctx.fillRect(0, 0, W, W);
  const img = bg();
  if(img && img.complete && img.naturalWidth){
    const k = Math.min(W / img.naturalWidth, W / img.naturalHeight), w = img.naturalWidth * k, h = img.naturalHeight * k;
    ctx.globalAlpha = .55; ctx.drawImage(img, (W - w) / 2, (W - h) / 2, w, h); ctx.globalAlpha = 1;
  } else {
    ctx.fillStyle = LINE; const step = W / 24, dot = Math.max(1, dpr * 1.1);
    for(let gx = step / 2; gx < W; gx += step) for(let gy = step / 2; gy < W; gy += step){ ctx.beginPath(); ctx.arc(gx, gy, dot, 0, Math.PI * 2); ctx.fill(); }
  }
  const vg = ctx.createRadialGradient(W / 2, W / 2, W * .35, W / 2, W / 2, W * .75); vg.addColorStop(0, "rgba(0,0,0,0)"); vg.addColorStop(1, "rgba(0,0,0,.18)");
  ctx.fillStyle = vg; ctx.fillRect(0, 0, W, W);
  if(!z){ ctx.fillStyle = MUTED; ctx.font = `500 ${Math.round(W / 30)}px Inter, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.fillText("Crée une zone pour commencer", W / 2, W / 2); return; }
  const r = Math.max(W / 40, 13 * dpr);
  for(const d of dangers()){
    const left = 1 - (Date.now() - d.at) / DANGER_MS, R = DANGER_R * W, x = d.x * W, y = d.y * W;
    const g = ctx.createRadialGradient(x, y, 0, x, y, R); g.addColorStop(0, BAD + "55"); g.addColorStop(1, BAD + "10");
    ctx.beginPath(); ctx.arc(x, y, R, 0, Math.PI * 2); ctx.fillStyle = g; ctx.globalAlpha = .5 + .5 * left; ctx.fill();
    ctx.lineWidth = Math.max(1.5, dpr * 1.5); ctx.strokeStyle = BAD; ctx.globalAlpha = .7; ctx.stroke(); ctx.globalAlpha = 1;
    pill("⚠ " + Math.ceil(left * DANGER_MS / 60000) + " min", x, y - R, BAD, "#ffffff", r * .55);
  }
  function path(){ ctx.beginPath(); route.forEach((p, i) => i ? ctx.lineTo(p.x * W, p.y * W) : ctx.moveTo(p.x * W, p.y * W)); }
  function arrow(a, b, col, rr){
    const ax = a.x * W, ay = a.y * W, bx = b.x * W, by = b.y * W, L = Math.hypot(bx - ax, by - ay); if(L < rr * 4) return;
    const mx = (ax + bx) / 2, my = (ay + by) / 2, ang = Math.atan2(by - ay, bx - ax), s = rr * .45;
    ctx.save(); ctx.translate(mx, my); ctx.rotate(ang); ctx.beginPath(); ctx.moveTo(s, 0); ctx.lineTo(-s * .7, s * .75); ctx.lineTo(-s * .7, -s * .75); ctx.closePath(); ctx.fillStyle = col; ctx.fill(); ctx.restore();
  }
  if(route && route.length > 1){
    ctx.lineCap = "round"; ctx.lineJoin = "round";
    ctx.strokeStyle = ACC + "33"; ctx.lineWidth = r * .55; path(); ctx.stroke();
    ctx.strokeStyle = ACC; ctx.lineWidth = Math.max(2, r / 7); path(); ctx.stroke();
    for(let i = 1; i < route.length; i++) arrow(route[i - 1], route[i], ACC, r);
  }
  const order = new Map(); if(route) route.forEach((p, i) => { if(!p.me) order.set(p, i + (z.me ? 0 : 1)); });
  for(const p of z.pts){
    if(!visible(p)) continue;
    const T = TYPES.find(t => t.k === p.type) || TYPES[0], on = ready(p), x = p.x * W, y = p.y * W;
    ctx.globalAlpha = on ? 1 : .3;
    ctx.save(); ctx.shadowColor = "rgba(0,0,0,.45)"; ctx.shadowBlur = r * .6; ctx.shadowOffsetY = r * .15;
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.fillStyle = BG; ctx.fill(); ctx.restore();
    const im = icon(itemId(p.type, p.t, p.e));
    if(im.complete && im.naturalWidth && !im.bad){ ctx.save(); ctx.beginPath(); ctx.arc(x, y, r * .86, 0, Math.PI * 2); ctx.clip(); ctx.drawImage(im, x - r * 1.05, y - r * 1.05, r * 2.1, r * 2.1); ctx.restore(); }
    else { ctx.beginPath(); ctx.arc(x, y, r * .45, 0, Math.PI * 2); ctx.fillStyle = T.c; ctx.fill(); }
    ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.lineWidth = Math.max(2, r / 6.5); ctx.strokeStyle = T.c; ctx.stroke();
    if(p === sel){ ctx.beginPath(); ctx.arc(x, y, r * 1.3, 0, Math.PI * 2); ctx.lineWidth = Math.max(1.5, r / 9); ctx.strokeStyle = FG; ctx.stroke(); }
    pill(p.t + "." + p.e, x, y + r * 1.05, ENCH[p.e] || ENCH[0], "#0b0c0e", r * .5);
    if(order.has(p)){
      const bx = x + r * .78, by = y - r * .78, br = r * .4;
      ctx.beginPath(); ctx.arc(bx, by, br, 0, Math.PI * 2); ctx.fillStyle = ACC; ctx.fill(); ctx.lineWidth = Math.max(1, dpr); ctx.strokeStyle = BG; ctx.stroke();
      ctx.fillStyle = "#0b0c0e"; ctx.font = `700 ${Math.round(br * 1.1)}px Inter, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(String(order.get(p)), bx, by + .5); ctx.textBaseline = "alphabetic";
    }
    ctx.globalAlpha = 1;
  }
  if(z.me){
    const x = z.me.x * W, y = z.me.y * W;
    ctx.beginPath(); ctx.arc(x, y, r * .95, 0, Math.PI * 2); ctx.fillStyle = ACC + "30"; ctx.fill();
    ctx.beginPath(); ctx.arc(x, y, r * .42, 0, Math.PI * 2); ctx.fillStyle = ACC; ctx.fill(); ctx.lineWidth = Math.max(2, r / 6); ctx.strokeStyle = "#ffffff"; ctx.stroke();
    pill("Toi", x, y + r * 1.0, ACC, "#0b0c0e", r * .5);
  }
  if(pending){ ctx.beginPath(); ctx.arc(pending.x * W, pending.y * W, r, 0, Math.PI * 2); ctx.setLineDash([r / 3, r / 4]); ctx.strokeStyle = ACC; ctx.lineWidth = Math.max(2, r / 6); ctx.stroke(); ctx.setLineDash([]); }
}
function pill(text, cx, top, bgc, fgc, fs){
  ctx.font = `700 ${Math.round(fs)}px "JetBrains Mono", ui-monospace, monospace`;
  const w = ctx.measureText(text).width + fs * .9, h = fs * 1.45;
  ctx.fillStyle = bgc; roundRect(cx - w / 2, top, w, h, h / 2); ctx.fill();
  ctx.fillStyle = fgc; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(text, cx, top + h / 2 + .5); ctx.textBaseline = "alphabetic";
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

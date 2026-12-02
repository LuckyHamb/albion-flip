// Onglet Carte : points de récolte notés à la main, mémorisés sur l'appareil, chemin le plus court.
(() => {
const $ = id => document.getElementById(id);
const TYPES = [
  {k:"bois", n:"Bois", c:"#c08a3e"}, {k:"pierre", n:"Pierre", c:"#9aa3ad"},
  {k:"minerai", n:"Minerai", c:"#5aa0e6"}, {k:"fibre", n:"Fibre", c:"#6cc070"}, {k:"peau", n:"Peau", c:"#d9707a"}];
const RESPAWN = 30 * 60000;
let S = {zones:{}, cur:null}, pick = {type:"bois", t:5, e:0}, pending = null, sel = null, route = null, hereMode = false;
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
    const b = document.createElement("button"); b.type = "button"; b.className = "chip" + (it.v === cur ? " on" : "");
    b.textContent = it.n; if(it.c) b.style.borderLeft = `4px solid ${it.c}`;
    b.onclick = () => { onPick(it.v); renderPick(); };
    box.appendChild(b);
  }
}
function renderPick(){
  chips($("m-types"), TYPES.map(t => ({v:t.k, n:t.n, c:t.c})), pick.type, v => pick.type = v);
  chips($("m-tiers"), [4,5,6,7,8].map(v => ({v, n:"T" + v})), pick.t, v => pick.t = v);
  chips($("m-ench"), [0,1,2,3,4].map(v => ({v, n:"." + v})), pick.e, v => pick.e = v);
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
$("m-here").onclick = () => { hereMode = !hereMode; $("m-here").setAttribute("aria-pressed", String(hereMode)); status(hereMode ? "Touche la carte à l'endroit où tu es." : ""); };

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
  const r = Math.max(W / 55, 9 * Math.min(2, window.devicePixelRatio || 1));
  if(route && route.length > 1){
    ctx.strokeStyle = css("--accent"); ctx.lineWidth = r / 2.5; ctx.setLineDash([r, r / 1.5]); ctx.beginPath();
    route.forEach((p, i) => i ? ctx.lineTo(p.x * W, p.y * W) : ctx.moveTo(p.x * W, p.y * W)); ctx.stroke(); ctx.setLineDash([]);
  }
  for(const p of z.pts){
    if(!visible(p)) continue;
    const col = (TYPES.find(t => t.k === p.type) || TYPES[0]).c, on = ready(p);
    ctx.globalAlpha = on ? 1 : .35;
    ctx.beginPath(); ctx.arc(p.x * W, p.y * W, r, 0, Math.PI * 2); ctx.fillStyle = col; ctx.fill();
    ctx.lineWidth = p === sel ? r / 2.5 : r / 6; ctx.strokeStyle = p === sel ? css("--fg") : "#0b0c0e"; ctx.stroke();
    ctx.fillStyle = css("--fg"); ctx.font = `600 ${Math.round(r * 1.05)}px "JetBrains Mono", ui-monospace, monospace`; ctx.textAlign = "center";
    ctx.fillText(`${p.t}.${p.e}`, p.x * W, p.y * W - r * 1.35);
    ctx.globalAlpha = 1;
  }
  if(route){
    ctx.font = `700 ${Math.round(r * .95)}px Inter, system-ui, sans-serif`; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    route.forEach((p, i) => { if(p.me) return; ctx.fillStyle = "#0b0c0e"; ctx.fillText(String(i + (z.me ? 0 : 1)), p.x * W, p.y * W + 1); });
    ctx.textBaseline = "alphabetic";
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
  if(hereMode){ z.me = {x, y}; hereMode = false; $("m-here").setAttribute("aria-pressed", "false"); route = null; save(); draw(); status("Position enregistrée. Calcule le chemin."); return; }
  let best = null, bd = 0.035;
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
function dist(a, b){ return Math.hypot(a.x - b.x, a.y - b.y); }
function len(path){ let s = 0; for(let i = 1; i < path.length; i++) s += dist(path[i-1], path[i]); return s; }
$("m-route").onclick = () => {
  const z = zone(); if(!z){ status("Crée d'abord une zone."); return; }
  const pts = z.pts.filter(p => visible(p) && ready(p));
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
  status(`Chemin de ${pts.length} ressource(s), à suivre dans l'ordre des numéros.` + (z.me ? "" : " Astuce : place « Je suis ici » pour partir de ta position."));
};

load(); fillZones(); renderPick();
showTab(location.hash === "#carte" ? "carte" : "flip");
})();

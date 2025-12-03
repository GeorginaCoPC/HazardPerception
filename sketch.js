/* 360 Hazard Hunt — Mobile-Optimised Final
   • Touch-first: drag to look, tap to select (desktop still supported)
   • Any-order hotspots, gentle pulse, smaller targets (desktop-accurate)
   • Corrected 1–10 mapping (per your verified ORDER)
   • Celebration → Quiz → Final score + Well-done + Certificate (with CoPC logo)
   • Space = fullscreen (desktop); touch devices get an on-screen ⛶ button
   • Safe logo (data URL) to prevent tainted canvas on iOS/Safari
*/

const CLICK_RADIUS_DESKTOP = 90;
const VIS_RADIUS_DESKTOP   = 90;
const CLICK_RADIUS_MOBILE  = 84;   // a touch friendlier but still “small”
const VIS_RADIUS_MOBILE    = 84;

const PAN_SENS = 1.0;

let pano, redOverlay, overlayReady=false;
let cx=0, cy=0, srcW, srcH, scaleX=1, scaleY=1;
let dragging=false, prev={x:0,y:0};
let editor=false, overlayOn=true;
let found=0;

// Device & UI helpers
const isTouch = 'ontouchstart' in window || navigator.maxTouchPoints > 0;
let CLICK_RADIUS = isTouch ? CLICK_RADIUS_MOBILE : CLICK_RADIUS_DESKTOP;
let VIS_RADIUS   = isTouch ? VIS_RADIUS_MOBILE   : VIS_RADIUS_DESKTOP;

// ====== SAFE LOGO (data URL to avoid taint, esp. iOS) ======
let logoDataURL = null;
async function prepareLogoDataURL() {
  try {
    const resp = await fetch('copc-logo.png', { mode: 'cors' });
    if (!resp.ok) throw new Error('HTTP ' + resp.status);
    const blob = await resp.blob();
    const fr = new FileReader();
    logoDataURL = await new Promise((resolve, reject) => {
      fr.onload = () => resolve(fr.result);
      fr.onerror = reject;
      fr.readAsDataURL(blob);
    });
  } catch (_) {
    const el = document.getElementById('certLogo');
    if (el && el.src && el.src.startsWith('data:')) logoDataURL = el.src;
  }
}

// ====== Positions & Label Mapping ======
const EXPECT = [
  {u:466,  v:1491}, // 1
  {u:646,  v:1058}, // 2
  {u:998,  v:1482}, // 3
  {u:1574, v:1735}, // 4
  {u:1773, v:851 }, // 5
  {u:2043, v:1651}, // 6
  {u:2769, v:751 }, // 7
  {u:2909, v:1648}, // 8
  {u:4277, v:866 }, // 9
  {u:5059, v:1762}  // 10
];

// Canonical hazards (sidebar order 1..10)
const HAZARDS_MASTER = [
  {name:"Trailing power cable",desc:"Trip Hazard: Loose cable across walkway.",u:0,v:0,found:false},      // 1
  {name:"Vacuum hose on floor",desc:"Trip Hazard: hose not stowed.",u:0,v:0,found:false},                 // 2
  {name:"Unsecure ladder",desc:"Trip Hazard: Needs to be stored correctly.",u:0,v:0,found:false},         // 3
  {name:"Blocked fire exit",desc:"Blue bin obscures exit route.",u:0,v:0,found:false},                    // 4
  {name:"Leaning timber",desc:"Risk of falling object, must be stored correctly.",u:0,v:0,found:false},   // 5
  {name:"Bench saw guard open",desc:"Risk of injury, guard must be closed.",u:0,v:0,found:false},         // 6
  {name:"Unknown substance with lid off",desc:"Hazardous substance risk, must be stored correctly.",u:0,v:0,found:false}, // 7
  {name:"Drill left at height",desc:"Risk of injury, must be put away in storage.",u:0,v:0,found:false},  // 8
  {name:"Chair position",desc:"Trip Hazard, remove chair on wheels.",u:0,v:0,found:false},                // 9
  {name:"Box not stored correctly",desc:"Risk of falling and trip hazard.",u:0,v:0,found:false},          // 10
];

// Corrected mapping (EXPECT index → Hazard number)
// 1→3, 2→6, 3→5, 4→4, 5→8, 6→2, 7→7, 8→9, 9→1, 10→10
const ORDER = [3,6,5,4,8,2,7,9,1,10];

const hazards = HAZARDS_MASTER.map(h=>({...h}));

// Optional mm-perfect nudges by hazard number
const LABEL_OFFSETS = {1:{dx:0,dy:0},2:{dx:0,dy:0},3:{dx:0,dy:0},4:{dx:0,dy:0},5:{dx:0,dy:0},6:{dx:0,dy:0},7:{dx:0,dy:0},8:{dx:0,dy:0},9:{dx:0,dy:0},10:{dx:0,dy:0}};

// ====== p5 lifecycle ======
function preload(){
  pano = loadImage("carpentry360.jpg");
  redOverlay = loadImage("red hotspots.jpg",
    ()=> overlayReady=true,
    ()=> { redOverlay = loadImage("red-hotspots.jpg", ()=>overlayReady=true, ()=>overlayReady=false); }
  );
}

function setup(){
  createCanvas(windowWidth, windowHeight);
  pixelDensity(1); // helps with touch perf on older iPhones
  cx = pano.width/2; cy = pano.height/2;
  computeView();

  // Fallback mapping using EXPECT (corrected ORDER)
  for (let i=0;i<10;i++){
    const hz = ORDER[i]-1;
    hazards[hz].u = EXPECT[i].u + (LABEL_OFFSETS[hz+1]?.dx||0);
    hazards[hz].v = EXPECT[i].v + (LABEL_OFFSETS[hz+1]?.dy||0);
  }

  // If overlay present, detect & assign to EXPECT in same order
  if (overlayReady){
    const pts = detectRedDots(redOverlay);
    if (pts.length>=10){
      const mapped = assignByNearest(pts, EXPECT);
      for (let i=0;i<10;i++){
        const hz = ORDER[i]-1;
        hazards[hz].u = Math.round(mapped[i].x + (LABEL_OFFSETS[hz+1]?.dx||0));
        hazards[hz].v = Math.round(mapped[i].y + (LABEL_OFFSETS[hz+1]?.dy||0));
      }
    }
  }

  found = 0;
  hookUI();
  updateUI();

  // Prepare safe logo (prevents toDataURL taint)
  prepareLogoDataURL();

  // Show on-screen fullscreen button on touch devices
  const fsBtn = document.getElementById('fsBtn');
  if (isTouch && fsBtn){
    fsBtn.classList.add('show');
    fsBtn.addEventListener('click', tryFullscreen, { passive:true });
  }
}

function hookUI(){
  document.getElementById("cancelQuizBtn").onclick = ()=>toggleQuiz(false);
  document.getElementById("submitQuizBtn").onclick = submitQuiz;
  document.getElementById("closeResultBtn").onclick = ()=>toggleResult(false);
  const startBtn = document.getElementById("startQuizBtn");
  if(startBtn) startBtn.onclick = ()=>{ toggleCelebrate(false); toggleQuiz(true); };
}

function windowResized(){
  resizeCanvas(windowWidth, windowHeight);
  computeView();
}
function computeView(){
  srcH = Math.min(pano.height-2, height); srcH = Math.max(120, srcH);
  srcW = Math.min(pano.width, width);     srcW = Math.max(120, srcW);
  scaleX = width/srcW; scaleY = height/srcH;
  cy = constrain(cy, srcH/2, pano.height - srcH/2);
}

// ====== Draw ======
function draw(){
  background(0);

  if(dragging){
    const dx=(mouseX-prev.x)*PAN_SENS, dy=(mouseY-prev.y)*PAN_SENS;
    cx = (cx - dx) % pano.width; if(cx<0) cx += pano.width;
    cy = constrain(cy - dy, srcH/2, pano.height - srcH/2);
    prev = {x:mouseX,y:mouseY};
  }

  const sx=cx-srcW/2, sy=cy-srcH/2;
  drawWrapped(pano, sx, sy);
  if(editor && overlayReady && overlayOn) drawWrapped(redOverlay, sx, sy, 120);
  drawStudentOverlay(sx, sy);
}

function drawWrapped(img, sx, sy, alpha=255){
  let rem=width, dx=0, cur=((sx%pano.width)+pano.width)%pano.width;
  while(rem>0){
    const avail=pano.width-cur, take=Math.min(avail,srcW), w=take*scaleX;
    tint(255,alpha);
    copy(img, floor(cur), floor(sy), floor(take), floor(srcH), floor(dx), 0, floor(w), height);
    rem-=w; dx+=w; cur=0;
  }
  noTint();
}

function drawStudentOverlay(sx, sy){
  for(let i=0;i<hazards.length;i++){
    const h=hazards[i]; if(h.found) continue;
    const p=toScreen(h.u,h.v,sx,sy);
    const pulse=(sin((frameCount+i*10)*0.05)*0.18)+0.82;
    noStroke(); fill(255,255,255, 34*pulse);
    circle(p.x,p.y, VIS_RADIUS);
  }
  const hover = hoveredIndex(sx, sy);
  noFill(); stroke(255, hover>=0?255:100); strokeWeight(hover>=0?2:1.2);
  circle(mouseX,mouseY, hover>=0?30:20);
}

function hoveredIndex(sx, sy){
  for(let i=0;i<hazards.length;i++){
    const h=hazards[i]; if(h.found) continue;
    const p=toScreen(h.u,h.v,sx,sy);
    if(onScreen(p.x,p.y) && dist(mouseX,mouseY,p.x,p.y)<=CLICK_RADIUS) return i;
  }
  return -1;
}

// ====== Mouse (desktop) ======
function mousePressed(){ dragging=true; prev={x:mouseX,y:mouseY}; }
function mouseReleased(){
  dragging=false;
  // If it was a click (not a drag), handle selection
  attemptSelectAt(mouseX, mouseY);
}

// ====== Touch (mobile/tablet) ======
let touchMovedFlag = false;
function touchStarted(){
  dragging=true; touchMovedFlag=false;
  prev={x:mouseX,y:mouseY};
  return false; // prevent page scroll on iOS
}
function touchMoved(){
  touchMovedFlag = true;
  // p5 updates mouseX/mouseY for touches; dragging handled in draw()
  return false; // prevent scrolling while panning
}
function touchEnded(){
  dragging=false;
  // Treat as tap if finger didn't travel much
  const dx = (mouseX - prev.x), dy = (mouseY - prev.y);
  const travel = Math.sqrt(dx*dx + dy*dy);
  if(!touchMovedFlag || travel < 10){
    attemptSelectAt(mouseX, mouseY);
  }
  return false;
}

function attemptSelectAt(x, y){
  const sx=cx-srcW/2, sy=cy-srcH/2;
  for(let i=0;i<hazards.length;i++){
    const h=hazards[i]; if(h.found) continue;
    const p=toScreen(h.u,h.v,sx,sy);
    if(dist(x,y,p.x,p.y)<=CLICK_RADIUS){
      h.found=true; found++; flash(h); updateUI();
      if(found===hazards.length) onAllFound();
      return;
    }
  }
}

// ====== Keyboard (desktop) ======
function keyPressed(){
  if(keyCode===32) fullscreen(!fullscreen());                     // Desktop: Space toggles fullscreen
  if((key==='e'||key==='E') && keyIsDown(CONTROL)) editor=!editor;
  if(editor && (key==='o'||key==='O') && keyIsDown(CONTROL)) overlayOn=!overlayOn;
}

// ====== Helpers ======
function toScreen(u,v,sx,sy){ let dx=u-sx; dx=((dx%pano.width)+pano.width)%pano.width; return {x:dx*scaleX,y:(v-sy)*scaleY}; }
function onScreen(x,y){ return x>=0&&x<=width&&y>=0&&y<=height; }

function updateUI(){
  document.getElementById('score').textContent=`Found ${found} / ${hazards.length}`;
  document.getElementById('list').innerHTML = hazards
    .map((h,i)=>`<div class="${h.found?'found':''}">• ${i+1}. ${h.name}${h.found?' ✓':''}</div>`)
    .join('');
}

function flash(h){
  // Mobile-friendly toast at bottom
  let a=240; const id=setInterval(()=>{
    a-=18; if(a<=0){ clearInterval(id); return; }
    push();
    noStroke(); fill(0,0,0,170);
    const hBar = isTouch ? 96 : 86;
    rect(0,height-hBar,width,hBar);
    fill(255,a); textAlign(CENTER,CENTER); textSize(isTouch?18:16);
    text(`${h.name}: ${h.desc}`, width/2, height - (isTouch?48:43));
    pop();
  },33);
}

// ====== Completion → Celebrate → Quiz → Results/Cert ======
function onAllFound(){ confetti(); setTimeout(()=>toggleCelebrate(true),700); }
function toggleCelebrate(show){
  const ov=document.getElementById('celebrateOverlay');
  if(show) ov.classList.add('show'); else ov.classList.remove('show');
}

function confetti(){
  let arr=[], frames=0;
  const t=setInterval(()=>{
    frames++;
    if(arr.length===0) for(let i=0;i<200;i++) arr.push({x:random(width),y:random(-height,0),vx:random(-1.3,1.3),vy:random(2,6),r:random(2,5),life:random(120,240)});
    noStroke();
    for(let i=arr.length-1;i>=0;i--){
      const p=arr[i]; fill(random(150,255),random(150,255),random(150,255),220);
      circle(p.x,p.y,p.r*2); p.x+=p.vx; p.y+=p.vy; p.life--;
      if(p.y>height||p.life<=0) arr.splice(i,1);
    }
    const a=sin(frameCount*0.2)*128+127; fill(255,255,0,a); textAlign(CENTER,CENTER); textSize(isTouch?34:40);
    text("All hazards found!", width/2, height/2);
    if(frames>80) clearInterval(t);
  },16);
}

// Quiz
const quizQs = [
  { q:"A trailing power cable is primarily a…", a:["Fire hazard","Trip hazard","Noise hazard","Electrical arc risk"], i:1 },
  { q:"A vacuum hose left across a walkway should be…", a:["Taped down","Left as it is","Stowed away","Painted yellow"], i:2 },
  { q:"An unsecured ladder should be…", a:["Left horizontal on floor","Tied/footed or stored correctly","Leant at any angle","Used as a shelf"], i:1 },
  { q:"A blue bin blocking a door compromises the…", a:["Ventilation","Fire exit route","Lighting","Tool access"], i:1 },
  { q:"Leaning timber presents a…", a:["Slip hazard","Eye strain","Falling object risk","Noise risk"], i:2 },
  { q:"A bench saw guard left open is a…", a:["Good airflow practice","Set-up aid only","Risk of injury – close it","Optional"], i:2 },
  { q:"Unlabelled substance with lid off should be…", a:["Left to evaporate","Stored correctly and labelled","Poured away","Heated"], i:1 },
  { q:"A drill left at height could…", a:["Improve productivity","Fall and injure someone","Cool faster","Charge quicker"], i:1 },
  { q:"A chair on wheels in a busy area is best…", a:["Left anywhere","Used as a step","Removed from walkway","Taped to floor"], i:2 },
  { q:"A box not stored correctly is…", a:["Only a tidiness issue","Trip/fall risk – store safely","Fine if empty","OK near exits"], i:1 },
];

function renderQuiz(){
  const box=document.getElementById('quizContainer'); box.innerHTML='';
  quizQs.forEach((item, idx)=>{
    const div=document.createElement('div'); div.className='q';
    const title=document.createElement('div'); title.innerHTML = `<b>Q${idx+1}.</b> ${item.q}`;
    div.appendChild(title);
    item.a.forEach((opt, oi)=>{
      const row=document.createElement('div');
      row.innerHTML = `<label><input type="radio" name="q${idx}" value="${oi}"> ${opt}</label>`;
      div.appendChild(row);
    });
    box.appendChild(div);
  });
}
function toggleQuiz(show){
  const ov=document.getElementById('quizOverlay');
  if(show){ renderQuiz(); ov.classList.add('show'); }
  else ov.classList.remove('show');
}
function submitQuiz(){
  let correct=0;
  for(let i=0;i<quizQs.length;i++){
    const sel=document.querySelector(`input[name="q${i}"]:checked`);
    if(sel && Number(sel.value)===quizQs[i].i) correct++;
  }
  toggleQuiz(false);
  showResults(correct, quizQs.length);
}

// Results + Certificate
function showResults(score,total){
  const titleEl = document.getElementById('resultTitle');
  if (titleEl) titleEl.textContent = '🎉 Well done!';
  const msg=document.getElementById('resultMsg');
  msg.innerHTML = `<span style="color:#ffd56a;font-weight:800;">Final score:</span> ${score} / ${total}`;

  const summary = hazards.map((h,i)=>`<div>${i+1}. ${h.name} ${h.found?'✓':''}</div>`).join('');
  const sumEl = document.getElementById('hazardSummary');
  if (sumEl) sumEl.innerHTML = `<h3 style="margin:6px 0 6px;font-size:16px;">Hazards Completed</h3>${summary}`;

  const url = makeCertificate(score,total);
  document.getElementById('certDownload').href = url;

  document.getElementById('resultOverlay').classList.add('show');
}

function toggleResult(show){
  const ov=document.getElementById('resultOverlay');
  if(show) ov.classList.add('show'); else ov.classList.remove('show');
}

function makeCertificate(score,total){
  const c=document.createElement('canvas'); c.width=1400; c.height=900;
  const g=c.getContext('2d');

  // Background + border
  g.fillStyle='#0f172a'; g.fillRect(0,0,c.width,c.height);
  g.strokeStyle='#73c5ff'; g.lineWidth=8; g.strokeRect(24,24,c.width-48,c.height-48);

  // Title gradient
  const grad=g.createLinearGradient(0,0,c.width,0);
  grad.addColorStop(0,'#ffd56a'); grad.addColorStop(0.5,'#7affb6'); grad.addColorStop(1,'#d29bff');

  g.fillStyle=grad; g.font='bold 64px system-ui, Segoe UI, Roboto, Arial'; g.textAlign='center';
  g.fillText('Certificate of Completion', c.width/2, 170);

  // Logo (data URL) prevents taint
  if(logoDataURL){
    const img = new Image();
    img.onload = () => {
      const targetH=110; const ratio=img.naturalWidth/img.naturalHeight || 1;
      const lw=targetH*ratio;
      g.drawImage(img, c.width/2 - lw/2, 205, lw, targetH);
      // refresh dataURL after async draw so the logo is included
      try {
        const refreshed = c.toDataURL('image/png');
        const a = document.getElementById('certDownload');
        if (a) a.href = refreshed;
      } catch(_) {}
    };
    img.src = logoDataURL;
  }

  // Body text
  g.fillStyle='#ffffff'; g.font='28px system-ui, Segoe UI, Roboto, Arial';
  g.fillText('Carpentry Workshop – Hazard Experience', c.width/2, 360);
  g.font='36px system-ui, Segoe UI, Roboto, Arial';
  g.fillText('This certifies completion of the hazard hunt and quiz.', c.width/2, 420);

  g.fillStyle='#ffd56a'; g.font='bold 56px system-ui, Segoe UI, Roboto, Arial';
  g.fillText(`Quiz Score: ${score} / ${total}`, c.width/2, 520);

  g.fillStyle='#fff'; g.font='24px system-ui, Segoe UI, Roboto, Arial';
  const d=new Date().toLocaleDateString(); g.fillText(`Date: ${d}`, c.width/2, 580);

  g.fillStyle='#73c5ff'; g.font='28px system-ui, Segoe UI, Roboto, Arial';
  g.fillText('City of Portsmouth College', c.width/2, 640);

  try {
    return c.toDataURL('image/png');
  } catch {
    // Fallback export without images if anything odd happens
    const c2=document.createElement('canvas'); c2.width=c.width; c2.height=c.height;
    const g2=c2.getContext('2d');
    g2.fillStyle='#0f172a'; g2.fillRect(0,0,c2.width,c2.height);
    g2.strokeStyle='#73c5ff'; g2.lineWidth=8; g2.strokeRect(24,24,c2.width-48,c2.height-48);
    g2.fillStyle=grad; g2.font='bold 64px system-ui, Segoe UI, Roboto, Arial'; g2.textAlign='center';
    g2.fillText('Certificate of Completion', c2.width/2, 170);
    g2.fillStyle='#ffffff'; g2.font='28px system-ui, Segoe UI, Roboto, Arial';
    g2.fillText('Carpentry Workshop – Hazard Experience', c2.width/2, 360);
    g2.font='36px system-ui, Segoe UI, Roboto, Arial';
    g2.fillText('This certifies completion of the hazard hunt and quiz.', c2.width/2, 420);
    g2.fillStyle='#ffd56a'; g2.font='bold 56px system-ui, Segoe UI, Roboto, Arial';
    g2.fillText(`Quiz Score: ${score} / ${total}`, c2.width/2, 520);
    g2.fillStyle='#fff'; g2.font='24px system-ui, Segoe UI, Roboto, Arial';
    g2.fillText(`Date: ${new Date().toLocaleDateString()}`, c2.width/2, 580);
    g2.fillStyle='#73c5ff'; g2.font='28px system-ui, Segoe UI, Roboto, Arial';
    g2.fillText('City of Portsmouth College', c2.width/2, 640);
    return c2.toDataURL('image/png');
  }
}

// ====== Fullscreen (touch button) ======
function tryFullscreen(){
  const elem = document.documentElement;
  const anyFs = document.fullscreenElement || document.webkitFullscreenElement || document.msFullscreenElement;
  if(anyFs){
    (document.exitFullscreen || document.webkitExitFullscreen || document.msExitFullscreen || (()=>{})).call(document);
    return;
  }
  (elem.requestFullscreen || elem.webkitRequestFullscreen || elem.msRequestFullscreen || (()=>{})).call(elem);
}

// ====== Red-dot detection & assignment ======
function detectRedDots(img){
  const W=img.width, H=img.height;
  const gfx=createGraphics(W,H); gfx.pixelDensity(1);
  gfx.image(img,0,0); gfx.loadPixels();

  const mask = new Uint8Array(W*H);
  for(let y=0;y<H;y++){
    for(let x=0;x<W;x++){
      const i4=4*(y*W+x);
      const r=gfx.pixels[i4], g=gfx.pixels[i4+1], b=gfx.pixels[i4+2], a=gfx.pixels[i4+3];
      if(a>10 && r>150 && r>g*1.6 && r>b*1.6) mask[y*W+x]=1;
    }
  }

  const dil = (src)=>{
    const out=new Uint8Array(src.length);
    for(let y=1;y<H-1;y++){
      for(let x=1;x<W-1;x++){
        let v=0;
        for(let yy=-2;yy<=2;yy++) for(let xx=-2;xx<=2;xx++) v|=src[(y+yy)*W+(x+xx)];
        out[y*W+x]=v;
      }
    }
    return out;
  };
  let m=dil(mask); m=dil(m);

  const seen=new Uint8Array(W*H), blobs=[];
  const qx=new Int32Array(W*H), qy=new Int32Array(W*H);
  for(let y=0;y<H;y++){
    for(let x=0;x<W;x++){
      const id=y*W+x; if(!m[id]||seen[id]) continue;
      let head=0, tail=0;
      qx[tail]=x; qy[tail]=y; tail++; seen[id]=1;
      let sumx=0,sumy=0,count=0;
      while(head<tail){
        const cx0=qx[head], cy0=qy[head]; head++;
        sumx+=cx0; sumy+=cy0; count++;
        const nbs=[[1,0],[-1,0],[0,1],[0,-1]];
        for(const n of nbs){
          const nx=cx0+n[0], ny=cy0+n[1];
          if(nx<0||nx>=W||ny<0||ny>=H) continue;
          const jj=ny*W+nx;
          if(m[jj] && !seen[jj]){ seen[jj]=1; qx[tail]=nx; qy[tail]=ny; tail++; }
        }
      }
      if(count>200) blobs.push({cx:sumx/count, cy:sumy/count, count});
    }
  }

  blobs.sort((a,b)=>b.count-a.count);
  return blobs.slice(0,10).map(b=>({x:b.cx, y:b.cy}));
}

function assignByNearest(points, expected){
  const used=new Array(points.length).fill(false);
  return expected.map(anchor=>{
    let best=-1, bd=1e12;
    for(let i=0;i<points.length;i++){
      if(used[i]) continue;
      const dx=points[i].x - anchor.u, dy=points[i].y - anchor.v;
      const d=dx*dx+dy*dy;
      if(d<bd){ bd=d; best=i; }
    }
    used[best]=true;
    return {x:points[best].x, y:points[best].y};
  });
}

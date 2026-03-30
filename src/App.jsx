import { useEffect, useRef, useState, useCallback } from "react";

// ─── Constants ────────────────────────────────────────────────────────────────
const INFLUENCE_RADIUS     = 230;
const BASE_ALIGN           = 0.022;
const DRIFT_SPEED          = 0.003;
const FIELD_COUPLING       = 1.8;
const FIELD_BASE           = 2.5;
const FIELD_SPEED          = 0.00018;
const FIELD_WAVES          = 6;
const GRID_STEP            = 18;
const CONFORMISM_THRESHOLD = 0.32;

// Acoplamiento — límites de los tres estratos
const COUPLING_MIN         = 0.6;
const COUPLING_MAX         = 1.4;
const COUPLING_LEARN_RATE  = 0.0003;   // historia de campo → sube coupling
const COUPLING_TRAUMA_RATE = 0.0002;   // trauma sostenido → baja coupling

const PALETTE = [
  { core: "#ffd97d", glow: "#ffb300", name: "Ana" },
  { core: "#7df9c4", glow: "#1aff9a", name: "Bruno" },
  { core: "#b8aaff", glow: "#7b5ea7", name: "Carmen" },
  { core: "#ff8fa3", glow: "#ff2d55", name: "Diego" },
];

// ─── Event types ──────────────────────────────────────────────────────────────
const EVENTS = {
  quake: {
    label: "Terremoto", icon: "⚡", color: "#ff6633", glow: "#ff330088",
    desc: "Perturbación sísmica del campo espacial",
    apply: (nodes, waves, W, H) => {
      const ox = W*(0.2+Math.random()*0.6), oy = H*(0.2+Math.random()*0.6);
      for (const n of nodes) {
        for (const v of n.vectors) v.angle = Math.random()*Math.PI*2;
        n.internalAngle += (Math.random()-0.5)*Math.PI*1.2;
        n.flashDir=-1; n.flashAmt=1.0;
      }
      for (const w of waves) w.phase += (Math.random()-0.5)*Math.PI*5;
      return { type:"quake", intensity:1.0, origins:[{x:ox,y:oy,r:0},{x:ox+40,y:oy-30,r:-30}], color:"#ff6633", decay:0.007 };
    }
  },
  pandemic: {
    label: "Pandemia", icon: "🦠", color: "#88ff44", glow: "#44ff0066",
    desc: "Contagio que se propaga por el campo colectivo",
    apply: (nodes, waves, W, H) => {
      const cx=W/2, cy=H/2;
      for (const n of nodes) {
        const toward = Math.atan2(cy-n.y, cx-n.x);
        for (const v of n.vectors) v.angle = toward+(Math.random()-0.5)*1.2;
        n.internalAngle = n.internalAngle*0.7+toward*0.3;
        n.flashDir=-1; n.flashAmt=0.8;
      }
      for (const w of waves) { w.kx*=-0.6; w.ky*=-0.6; }
      const origins = Array.from({length:4},()=>({ x:W*(0.1+Math.random()*0.8), y:H*(0.1+Math.random()*0.8), r:Math.random()*-60 }));
      return { type:"pandemic", intensity:1.0, origins, color:"#88ff44", decay:0.005 };
    }
  },
  storm: {
    label: "Tormenta EM", icon: "🌩", color: "#44aaff", glow: "#2266ff66",
    desc: "Tormenta electromagnética sobre todo el campo",
    apply: (nodes, waves, W, H) => {
      for (const n of nodes) {
        for (const v of n.vectors) { v.angle+=(Math.random()-0.5)*Math.PI*1.5; v.drift=(Math.random()-0.5)*DRIFT_SPEED*12; }
        n.internalAngle+=(Math.random()-0.5)*Math.PI*0.5;
        n.flashDir=(Math.random()>0.5?1:-1); n.flashAmt=0.9;
      }
      for (const w of waves) { w.freq*=3.5; w.phase+=Math.random()*Math.PI*3; }
      return { type:"storm", intensity:1.0, origins:[{x:W/2,y:H/2,r:0}], color:"#44aaff", decay:0.004 };
    }
  },
  collapse: {
    label: "Colapso Social", icon: "💥", color: "#ff44cc", glow: "#cc00aa66",
    desc: "Colapso del tejido intersubjetivo colectivo",
    apply: (nodes, waves, W, H) => {
      const panicAngle = Math.random()*Math.PI*2;
      for (const n of nodes) {
        for (const v of n.vectors) v.angle = panicAngle+(Math.random()-0.5)*0.4;
        n.internalAngle = n.internalAngle*0.6+panicAngle*0.4;
        n.flashDir=-1; n.flashAmt=1.0;
      }
      for (const w of waves) { w.kx=-w.kx; w.ky=-w.ky; w.phase=Math.random()*Math.PI*2; }
      return { type:"collapse", intensity:1.0, origins:[{x:W/2,y:H/2,r:0}], color:"#ff44cc", decay:0.006 };
    }
  }
};

const EVENT_NARRATOR = {
  quake:    { text:"El campo se sacude — nadie eligió este momento",          sub:"Los vectores pierden orientación sin causa interna",               color:"#ff6633" },
  pandemic: { text:"La propagación no convence — ejerce presión de campo",    sub:"Los vectores colapsan hacia el centro colectivo",                  color:"#88ff44" },
  storm:    { text:"El campo pierde legibilidad — solo ruido ambiental",      sub:"No hay dirección dominante: la orientación se vuelve imposible",   color:"#44aaff" },
  collapse: { text:"Conformismo externo: los vectores expresados convergen",  sub:"Observa si el vector interno (punteado) resiste",                  color:"#ff44cc" },
};

// ─── Field helpers ────────────────────────────────────────────────────────────
function makeWaves() {
  return Array.from({ length: FIELD_WAVES }, () => ({
    kx:(Math.random()-0.5)*0.022, ky:(Math.random()-0.5)*0.022,
    phase:Math.random()*Math.PI*2, freq:0.4+Math.random()*0.6,
  })).map(w=>({...w, origKx:w.kx, origKy:w.ky, origFreq:w.freq}));
}

function sampleField(waves, x, y, t) {
  let v=0;
  for (const w of waves) v+=Math.sin(w.kx*x+w.ky*y+w.phase+t*w.freq);
  return v/FIELD_WAVES;
}

function fieldToStrength(fv, coupling=1.0) {
  return Math.max(0.05, FIELD_BASE+fv*FIELD_COUPLING*coupling);
}

// ─── Node factory ─────────────────────────────────────────────────────────────
function createNode(x, y, colorIdx, waves, t) {
  const fv       = sampleField(waves, x, y, t);
  // Acoplamiento: componente determinista (base neurológica) + margen aleatorio inicial
  const coupling = COUPLING_MIN + Math.random()*0.8;
  const strength = fieldToStrength(fv, coupling);
  const numVec   = Math.max(1, Math.round(6+strength*1.5));
  const initAngle = Math.random()*Math.PI*2;
  return {
    x, y, colorIdx, strength, fieldValue: fv, coupling,
    label: PALETTE[colorIdx].name,
    vectors: Array.from({length:numVec},(_,i)=>({
      angle:(Math.PI*2*i)/numVec+(Math.random()-0.5)*2,
      magnitude:28+strength*5+Math.random()*20,
      drift:(Math.random()-0.5)*DRIFT_SPEED,
    })),
    internalAngle: initAngle,
    externalPressure: 0,
    prevFieldValue: fv, flashDir:0, flashAmt:0, history:[strength],
    // Para detectar margen irreducible en el narrador
    couplingHistory: [coupling],
  };
}

function nodeRadius(s) { return Math.max(4, 10+s*3); }

function syncVectors(n) {
  const target = Math.max(1, Math.round(6+n.strength*1.5));
  while (n.vectors.length < target)
    n.vectors.push({ angle:Math.random()*Math.PI*2, magnitude:28+n.strength*5+Math.random()*20, drift:(Math.random()-0.5)*DRIFT_SPEED });
  if (n.vectors.length > target) n.vectors.length = target;
  for (const v of n.vectors) v.magnitude = 28+n.strength*5+Math.random()*18;
}

// ─── Physics ──────────────────────────────────────────────────────────────────
function angleLerp(a, b, t) {
  let d=b-a;
  while(d>Math.PI) d-=Math.PI*2;
  while(d<-Math.PI) d+=Math.PI*2;
  return a+d*t;
}

function avgAngle(vectors) {
  if (!vectors.length) return 0;
  return Math.atan2(vectors.reduce((s,v)=>s+Math.sin(v.angle),0), vectors.reduce((s,v)=>s+Math.cos(v.angle),0));
}

// ── Acoplamiento dinámico: historia de campo retroalimenta coupling ────────────
// Estrato 1 (historia) modifica coupling lentamente
// El margen aleatorio permanece como ruido irreducible
function updateCoupling(n) {
  if (n.history.length < 20) return;
  const recent = n.history.slice(-20);
  const avgRecent = recent.reduce((a,b)=>a+b,0)/20;
  if (avgRecent > FIELD_BASE*1.1) {
    // Zona de alta potencia sostenida → acoplamiento mejora (historia positiva)
    n.coupling = Math.min(COUPLING_MAX, n.coupling+COUPLING_LEARN_RATE);
  } else if (avgRecent < FIELD_BASE*0.7) {
    // Atenuación sostenida → acoplamiento se degrada (trauma de campo)
    n.coupling = Math.max(COUPLING_MIN, n.coupling-COUPLING_TRAUMA_RATE);
  }
  n.couplingHistory.push(n.coupling);
  if (n.couplingHistory.length > 90) n.couplingHistory.shift();
}

function updateFieldPotential(nodes, waves, t, traumaIntensity) {
  for (const n of nodes) {
    n.prevFieldValue = n.fieldValue;
    n.fieldValue     = sampleField(waves, n.x, n.y, t);
    const effectiveFv = n.fieldValue*n.coupling*(1-traumaIntensity*0.4);
    const newStr      = fieldToStrength(effectiveFv, 1.0);
    const delta       = newStr-n.strength;
    n.strength        = newStr;
    if (Math.abs(delta)>0.08) { n.flashDir=delta>0?1:-1; n.flashAmt=Math.min(1,Math.abs(delta)*0.5); }
    if (n.flashAmt>0) n.flashAmt=Math.max(0,n.flashAmt-0.025);
    syncVectors(n);
    // Historia de fuerza + actualización de acoplamiento por historia
    n.history.push(n.strength);
    if (n.history.length>90) n.history.shift();
    updateCoupling(n); // ← Estrato 1: historia retroalimenta acoplamiento
  }
}

function updatePhysics(nodes, traumaIntensity, traumaType) {
  for (const ni of nodes) {
    for (const v of ni.vectors) {
      v.angle+=v.drift;
      if (traumaIntensity>0&&traumaType==="storm")  v.angle+=(Math.random()-0.5)*traumaIntensity*0.18;
      if (traumaIntensity>0&&traumaType==="quake")  v.angle+=(Math.random()-0.5)*traumaIntensity*0.08;
    }
    if (traumaIntensity<0.3&&traumaType==="storm")
      for (const v of ni.vectors) v.drift=angleLerp(v.drift,(Math.random()-0.5)*DRIFT_SPEED,0.02);

    let extSin=0, extCos=0, extStr=0;
    for (const nj of nodes) {
      if (nj===ni) continue;
      const dist=Math.hypot(nj.x-ni.x,nj.y-ni.y);
      if (dist>=INFLUENCE_RADIUS) continue;
      const prox=1-dist/INFLUENCE_RADIUS;
      extSin+=Math.sin(avgAngle(nj.vectors))*nj.strength*prox;
      extCos+=Math.cos(avgAngle(nj.vectors))*nj.strength*prox;
      extStr+=nj.strength*prox;
    }
    if (extStr===0) { ni.externalPressure=0; continue; }
    const ratio=extStr/(extStr+ni.strength);
    ni.externalPressure=ratio;
    const target=Math.atan2(extSin,extCos);
    for (const v of ni.vectors) v.angle=angleLerp(v.angle,target,ratio*BASE_ALIGN);
    ni.internalAngle=angleLerp(ni.internalAngle,target,ratio*BASE_ALIGN*0.25);
  }
}

function alignmentScore(nodes) {
  let total=0, pairs=0;
  for (let i=0;i<nodes.length;i++) for (let j=i+1;j<nodes.length;j++) {
    const dist=Math.hypot(nodes[j].x-nodes[i].x,nodes[j].y-nodes[i].y);
    if (dist<INFLUENCE_RADIUS) {
      let diff=Math.abs(avgAngle(nodes[i].vectors)-avgAngle(nodes[j].vectors));
      while(diff>Math.PI) diff=Math.abs(diff-Math.PI*2);
      total+=1-diff/Math.PI; pairs++;
    }
  }
  return pairs===0?0:total/pairs;
}

// ─── Render ───────────────────────────────────────────────────────────────────
function renderField(ctx, waves, t, W, H, trauma) {
  const cols=Math.ceil(W/GRID_STEP)+1, rows=Math.ceil(H/GRID_STEP)+1;
  const ti=trauma?.intensity??0, tc=trauma?.color??"#ff6633";
  const tr=parseInt(tc.slice(1,3),16), tg=parseInt(tc.slice(3,5),16), tb=parseInt(tc.slice(5,7),16);
  for (let row=0;row<rows;row++) for (let col=0;col<cols;col++) {
    const px=col*GRID_STEP, py=row*GRID_STEP;
    const fv=sampleField(waves,px,py,t);
    let r,g,b,a;
    if (fv>=0) { r=30+fv*20; g=60+fv*80; b=120+fv*80; a=fv*0.18; }
    else { const nv=-fv; r=40+nv*30; g=10+nv*10; b=60+nv*60; a=nv*0.22; }
    if (ti>0) {
      const flicker=ti*(0.7+0.3*Math.sin(Date.now()*0.03+px*0.01+py*0.01));
      r=r*(1-flicker)+tr*flicker; g=g*(1-flicker)+tg*flicker; b=b*(1-flicker)+tb*flicker;
      a=Math.min(1,a+flicker*0.25);
    }
    ctx.fillStyle=`rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
    ctx.fillRect(px,py,GRID_STEP+1,GRID_STEP+1);
  }
}

function renderShockwaves(ctx, trauma, frame) {
  if (!trauma||trauma.intensity<=0) return;
  const ti=trauma.intensity, col=trauma.color;
  for (const o of trauma.origins) {
    o.r+=trauma.type==="pandemic"?5:trauma.type==="collapse"?-4:7;
    const r=Math.abs(o.r); if (r<=0) continue;
    ctx.save();
    ctx.globalAlpha=ti*0.7*Math.max(0,1-r/Math.max(500,r+1));
    ctx.strokeStyle=col; ctx.lineWidth=2+ti*3;
    ctx.shadowBlur=20+ti*15; ctx.shadowColor=col;
    ctx.beginPath(); ctx.arc(o.x,o.y,r,0,Math.PI*2); ctx.stroke();
    if (r>50) { ctx.globalAlpha*=0.4; ctx.lineWidth=1; ctx.beginPath(); ctx.arc(o.x,o.y,r-50,0,Math.PI*2); ctx.stroke(); }
    ctx.restore();
  }
  if (trauma.type==="storm"&&ti>0.3&&Math.random()<ti*0.35) {
    ctx.save(); ctx.globalAlpha=ti*0.15; ctx.fillStyle=col; ctx.fillRect(0,0,9999,9999); ctx.restore();
  }
  if (trauma.type==="collapse") {
    ctx.save(); ctx.globalAlpha=ti*0.5; ctx.strokeStyle=col; ctx.lineWidth=1.5; ctx.shadowBlur=10; ctx.shadowColor=col;
    for (let ring=0;ring<3;ring++) {
      const rr=(1-ti)*200+ring*40; ctx.globalAlpha=ti*(0.5-ring*0.15);
      ctx.beginPath(); ctx.arc(trauma.origins[0].x,trauma.origins[0].y,rr,0,Math.PI*2); ctx.stroke();
    }
    ctx.restore();
  }
}

function renderEventLabel(ctx, trauma, W, H) {
  if (!trauma||trauma.intensity<0.4) return;
  const alpha=Math.min(1,(trauma.intensity-0.4)/0.3), ev=EVENTS[trauma.type];
  ctx.save(); ctx.globalAlpha=alpha;
  ctx.font=`bold ${Math.round(14+trauma.intensity*8)}px 'Courier New',monospace`;
  ctx.textAlign="center"; ctx.fillStyle=trauma.color; ctx.shadowBlur=20; ctx.shadowColor=trauma.color;
  ctx.fillText(`${ev.icon} ${ev.label.toUpperCase()}`,W/2,H*0.5-10);
  ctx.font="10px 'Courier New',monospace"; ctx.fillStyle="#ffffffcc"; ctx.shadowBlur=8;
  ctx.fillText(ev.desc,W/2,H*0.5+16);
  ctx.restore();
}

function drawArrow(ctx, x, y, angle, len, color, glow, alpha) {
  const ex=x+Math.cos(angle)*len, ey=y+Math.sin(angle)*len, h=7, ha=0.38;
  ctx.save(); ctx.globalAlpha=alpha??1;
  ctx.strokeStyle=color; ctx.lineWidth=1.5; ctx.shadowBlur=9; ctx.shadowColor=glow; ctx.lineCap="round";
  ctx.beginPath(); ctx.moveTo(x,y); ctx.lineTo(ex,ey); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ex,ey); ctx.lineTo(ex-h*Math.cos(angle-ha),ey-h*Math.sin(angle-ha));
  ctx.moveTo(ex,ey); ctx.lineTo(ex-h*Math.cos(angle+ha),ey-h*Math.sin(angle+ha));
  ctx.stroke(); ctx.restore();
}

function drawResultant(ctx, node) {
  if (!node.vectors.length) return;
  const col=PALETTE[node.colorIdx], ang=avgAngle(node.vectors), len=58+node.strength*4;
  const ex=node.x+Math.cos(ang)*len, ey=node.y+Math.sin(ang)*len, h=12, ha=0.3;
  ctx.save(); ctx.globalAlpha=0.88;
  ctx.strokeStyle=col.glow; ctx.lineWidth=3; ctx.shadowBlur=18; ctx.shadowColor=col.glow; ctx.lineCap="round";
  ctx.beginPath(); ctx.moveTo(node.x,node.y); ctx.lineTo(ex,ey); ctx.stroke();
  ctx.beginPath();
  ctx.moveTo(ex,ey); ctx.lineTo(ex-h*Math.cos(ang-ha),ey-h*Math.sin(ang-ha));
  ctx.moveTo(ex,ey); ctx.lineTo(ex-h*Math.cos(ang+ha),ey-h*Math.sin(ang+ha));
  ctx.stroke(); ctx.restore();
}

function drawInternalVector(ctx, node) {
  if (node.externalPressure<=CONFORMISM_THRESHOLD) return;
  const ang=node.internalAngle, expressedAng=avgAngle(node.vectors);
  let angDiff=Math.abs(ang-expressedAng);
  while(angDiff>Math.PI) angDiff=Math.abs(angDiff-Math.PI*2);
  if (angDiff<0.26) return;
  const pressureAlpha=Math.min(0.75,(node.externalPressure-CONFORMISM_THRESHOLD)*2.5);
  const len=44+node.strength*2.5;
  const ex=node.x+Math.cos(ang)*len, ey=node.y+Math.sin(ang)*len, h=8, ha=0.35;
  ctx.save(); ctx.globalAlpha=pressureAlpha;
  ctx.strokeStyle="#cccccc"; ctx.lineWidth=1.4; ctx.shadowBlur=6; ctx.shadowColor="#ffffff44";
  ctx.setLineDash([4,6]); ctx.lineCap="round";
  ctx.beginPath(); ctx.moveTo(node.x,node.y); ctx.lineTo(ex,ey); ctx.stroke();
  ctx.setLineDash([]); ctx.lineWidth=1.2;
  ctx.beginPath();
  ctx.moveTo(ex,ey); ctx.lineTo(ex-h*Math.cos(ang-ha),ey-h*Math.sin(ang-ha));
  ctx.moveTo(ex,ey); ctx.lineTo(ex-h*Math.cos(ang+ha),ey-h*Math.sin(ang+ha));
  ctx.stroke(); ctx.restore();
}

function drawDominanceArrow(ctx, n1, n2, dist) {
  const [dom,weak]=n1.strength>=n2.strength?[n1,n2]:[n2,n1];
  const mx=(n1.x+n2.x)/2, my=(n1.y+n2.y)/2;
  const ang=Math.atan2(weak.y-dom.y,weak.x-dom.x), prox=1-dist/INFLUENCE_RADIUS;
  const col=PALETTE[dom.colorIdx], h=7, ha=0.4, off=12;
  ctx.save(); ctx.globalAlpha=prox*0.35;
  ctx.strokeStyle=col.glow; ctx.lineWidth=1.2; ctx.shadowBlur=5; ctx.shadowColor=col.glow; ctx.setLineDash([2,5]);
  ctx.beginPath(); ctx.moveTo(mx-off*Math.cos(ang),my-off*Math.sin(ang)); ctx.lineTo(mx+off*Math.cos(ang),my+off*Math.sin(ang)); ctx.stroke();
  ctx.setLineDash([]);
  const tx=mx+off*Math.cos(ang), ty=my+off*Math.sin(ang);
  ctx.beginPath();
  ctx.moveTo(tx,ty); ctx.lineTo(tx-h*Math.cos(ang-ha),ty-h*Math.sin(ang-ha));
  ctx.moveTo(tx,ty); ctx.lineTo(tx-h*Math.cos(ang+ha),ty-h*Math.sin(ang+ha));
  ctx.stroke(); ctx.restore();
}

// ─── Node highlight ring (hover) ──────────────────────────────────────────────
function drawHoverRing(ctx, node, frame) {
  const col = PALETTE[node.colorIdx];
  const r   = nodeRadius(node.strength);
  const pulse = 1 + 0.08*Math.sin(frame*0.12);
  ctx.save();
  ctx.globalAlpha = 0.55;
  ctx.strokeStyle = col.core;
  ctx.lineWidth   = 2;
  ctx.shadowBlur  = 24;
  ctx.shadowColor = col.glow;
  ctx.setLineDash([5, 4]);
  ctx.beginPath();
  ctx.arc(node.x, node.y, r*3.6*pulse, 0, Math.PI*2);
  ctx.stroke();
  ctx.restore();
}

function drawNode(ctx, node, t) {
  const {x,y,colorIdx,strength,flashDir,flashAmt,fieldValue}=node;
  const col=PALETTE[colorIdx], r=nodeRadius(strength);
  const pulse=1+0.05*Math.sin(t*0.04+colorIdx*1.4);
  const haloColor=fieldValue>0?`rgba(80,200,255,${0.12+fieldValue*0.18})`:`rgba(120,40,200,${0.1+(-fieldValue)*0.18})`;
  ctx.fillStyle=haloColor; ctx.beginPath(); ctx.arc(x,y,r*5*pulse,0,Math.PI*2); ctx.fill();
  if (flashAmt>0) {
    const fc=flashDir>0?"#aaffcc":"#ff6666";
    ctx.save(); ctx.globalAlpha=flashAmt*0.6; ctx.strokeStyle=fc; ctx.lineWidth=2; ctx.shadowBlur=20; ctx.shadowColor=fc;
    ctx.beginPath(); ctx.arc(x,y,r*2.8,0,Math.PI*2); ctx.stroke(); ctx.restore();
  }
  ctx.strokeStyle=col.core+"40"; ctx.lineWidth=1;
  ctx.beginPath(); ctx.arc(x,y,r*1.85*pulse,0,Math.PI*2); ctx.stroke();
  ctx.shadowBlur=20+Math.min(strength,12)*2; ctx.shadowColor=col.glow;
  ctx.fillStyle=col.core; ctx.beginPath(); ctx.arc(x,y,r,0,Math.PI*2); ctx.fill();
  ctx.shadowBlur=0;
  ctx.fillStyle="#00000088";
  ctx.font=`bold ${Math.round(8+Math.min(strength,10))}px 'Courier New',monospace`;
  ctx.textAlign="center"; ctx.textBaseline="middle";
  ctx.fillText(strength<10?strength.toFixed(1):Math.round(strength),x,y);
  ctx.textBaseline="alphabetic";
}

function drawSparkline(ctx, history, colorIdx, ox, oy, w, h) {
  if (history.length<2) return;
  const col=PALETTE[colorIdx], maxV=Math.max(...history,1);
  ctx.save(); ctx.globalAlpha=0.55; ctx.strokeStyle=col.core; ctx.lineWidth=1;
  ctx.shadowBlur=4; ctx.shadowColor=col.glow; ctx.beginPath();
  history.forEach((v,i)=>{ const px=ox+(i/(history.length-1))*w, py=oy+h-(v/maxV)*h; i===0?ctx.moveTo(px,py):ctx.lineTo(px,py); });
  ctx.stroke(); ctx.restore();
}

// ─── Mini UI components ───────────────────────────────────────────────────────
function FieldBar({value}) {
  const pct=Math.round((value+1)*50), color=value>0?"#4dc8ff":"#a060ff";
  return (<div style={{width:60,height:3,background:"#ffffff10",borderRadius:2,overflow:"hidden"}}>
    <div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:2,transition:"width 0.3s ease"}}/>
  </div>);
}
function CouplingBar({value}) {
  const pct=Math.round(((value-COUPLING_MIN)/(COUPLING_MAX-COUPLING_MIN))*100);
  const color=value>1.0?"#ffcc44":value>0.85?"#aaffcc":"#ff8888";
  return (<div style={{width:32,height:3,background:"#ffffff10",borderRadius:2,overflow:"hidden"}}>
    <div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:2,transition:"width 0.5s ease"}}/>
  </div>);
}
function PressureBar({value}) {
  const pct=Math.round(value*100), color=value>0.5?"#ff6666":value>0.32?"#ffaa44":"#44cc88";
  return (<div style={{width:32,height:3,background:"#ffffff10",borderRadius:2,overflow:"hidden"}}>
    <div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:2,transition:"width 0.3s ease"}}/>
  </div>);
}

// ─── Tooltip — muestra datos relevantes del nodo al hover ─────────────────────
function NodeTooltip({ node, canvasRect }) {
  if (!node || !canvasRect) return null;
  const col  = PALETTE[node.colorIdx];
  const W    = canvasRect.width, H = canvasRect.height;

  // Posicionamiento: evitar que salga de la pantalla
  let left = node.x + 22, top = node.y - 10;
  if (left + 230 > W) left = node.x - 240;
  if (top + 340  > H) top  = H - 350;
  if (top < 0) top = 10;

  const fieldZone  = node.fieldValue > 0.22 ? "Zona de potencia" : node.fieldValue < -0.22 ? "Zona de atenuación" : "Zona neutra";
  const fieldColor = node.fieldValue > 0.22 ? "#4dc8ff" : node.fieldValue < -0.22 ? "#b080ff" : "#aaaaaa";
  const couplingLabel = node.coupling > 1.0 ? "Alto" : node.coupling > 0.85 ? "Medio" : "Bajo";
  const pressureLabel = node.externalPressure > 0.5 ? "Alta" : node.externalPressure > 0.32 ? "Media (conformismo)" : "Baja";
  const pressureColor = node.externalPressure > 0.5 ? "#ff6666" : node.externalPressure > 0.32 ? "#ffaa44" : "#44cc88";
  const conformism = node.externalPressure > CONFORMISM_THRESHOLD;
  const vectorCount = node.vectors?.length ?? 0;
  const fieldTrend = node.couplingHistory?.length > 3
    ? (node.couplingHistory[node.couplingHistory.length-1] > node.couplingHistory[node.couplingHistory.length-4]
        ? "↑ creciendo" : "↓ decreciendo")
    : "—";

  const row = (label, value, valColor="#ffffffcc") => (
    <div key={label} style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:5,gap:12}}>
      <span style={{color:"#aaddffaa",fontSize:10,letterSpacing:"0.08em",flexShrink:0}}>{label}</span>
      <span style={{color:valColor,fontSize:11,fontWeight:"bold",textAlign:"right"}}>{value}</span>
    </div>
  );

  const divider = () => <div style={{height:1,background:"#ffffff10",margin:"8px 0"}}/>;

  return (
    <div style={{
      position: "absolute",
      left,
      top,
      width: 222,
      background: "#06101aee",
      border: `1px solid ${col.core}55`,
      borderLeft: `3px solid ${col.core}`,
      borderRadius: 6,
      padding: "12px 14px",
      backdropFilter: "blur(12px)",
      pointerEvents: "none",
      zIndex: 100,
      boxShadow: `0 0 28px ${col.glow}33, 0 4px 24px #000c`,
      fontFamily: "'Courier New', monospace",
    }}>
      {/* Header */}
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
        <div style={{width:11,height:11,borderRadius:"50%",background:col.core,boxShadow:`0 0 10px ${col.glow}`,flexShrink:0}}/>
        <div style={{color:col.core,fontSize:14,fontWeight:"bold",letterSpacing:"0.12em"}}>{node.label}</div>
        <div style={{marginLeft:"auto",fontSize:9,color:fieldColor,letterSpacing:"0.06em",textAlign:"right"}}>{fieldZone}</div>
      </div>

      {/* Fuerza propia */}
      <div style={{marginBottom:10}}>
        <div style={{color:"#7dd8ffaa",fontSize:9,letterSpacing:"0.14em",marginBottom:5,textTransform:"uppercase"}}>— Voluntad (fuerza propia)</div>
        {row("Magnitud actual", node.strength.toFixed(2), col.core)}
        {row("Vectores activos", vectorCount, "#ffffffcc")}
      </div>

      {divider()}

      {/* Campo potencial */}
      <div style={{marginBottom:10}}>
        <div style={{color:"#7dd8ffaa",fontSize:9,letterSpacing:"0.14em",marginBottom:5,textTransform:"uppercase"}}>— Campo potencial existencial</div>
        {row("Valor en posición", node.fieldValue.toFixed(3), fieldColor)}
        {row("Zona",             fieldZone,                   fieldColor)}
      </div>

      {divider()}

      {/* Acoplamiento — tres estratos */}
      <div style={{marginBottom:10}}>
        <div style={{color:"#ffcc44aa",fontSize:9,letterSpacing:"0.14em",marginBottom:5,textTransform:"uppercase"}}>— Acoplamiento (× {node.coupling.toFixed(3)})</div>
        {row("Nivel",           couplingLabel,    node.coupling>1.0?"#ffcc44":node.coupling>0.85?"#aaffcc":"#ff8888")}
        {row("Historia→campo",  fieldTrend,       "#ffcc44aa")}
        <div style={{fontSize:9,color:"#ffffff44",lineHeight:1.6,marginTop:4,fontStyle:"italic"}}>
          margen irreducible: activo
        </div>
      </div>

      {divider()}

      {/* Presión colectiva */}
      <div>
        <div style={{color:"#ffaaaaaa",fontSize:9,letterSpacing:"0.14em",marginBottom:5,textTransform:"uppercase"}}>— Presión colectiva</div>
        {row("Intensidad", `${Math.round(node.externalPressure*100)}%`, pressureColor)}
        {row("Estado",     pressureLabel,                               pressureColor)}
        {conformism && (
          <div style={{
            marginTop:6, padding:"5px 8px",
            background:"#ffaa4420", border:"1px solid #ffaa4444",
            borderRadius:3, fontSize:9, color:"#ffaa44cc",
            lineHeight:1.5, letterSpacing:"0.05em"
          }}>
            ≠ vector interno diverge<br/>
            <span style={{color:"#ffffff66"}}>conformismo externo activo</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ConsciousnessVectors() {
  const canvasRef    = useRef(null);
  const nodesRef     = useRef(null);
  const wavesRef     = useRef(makeWaves());
  const animRef      = useRef(null);
  const dragRef      = useRef(null);
  const frameRef     = useRef(0);
  const traumaRef    = useRef(null);
  const [uiNodes, setUiNodes]         = useState([]);
  const [score,   setScore]           = useState(0);
  const [traumaLabel, setTraumaLabel] = useState(null);
  const [cooldown,    setCooldown]    = useState(false);
  const [narrator, setNarrator]       = useState({ text:"", subtitle:"", color:"#aaddff", visible:false });
  const [hoveredNode,  setHoveredNode]  = useState(null);   // índice del nodo bajo cursor
  const [canvasRect,   setCanvasRect]   = useState(null);

  const lastNarratorTimeRef = useRef(0);
  const narratorTimerRef    = useRef(null);
  const showNarratorRef     = useRef(null);

  const showNarrator = useCallback((text, subtitle, color="#aaddff") => {
    const now = Date.now();
    if (now-lastNarratorTimeRef.current<4500) return;
    lastNarratorTimeRef.current = now;
    if (narratorTimerRef.current) clearTimeout(narratorTimerRef.current);
    setNarrator({ text, subtitle, color, visible:true });
    narratorTimerRef.current = setTimeout(()=>setNarrator(p=>({...p,visible:false})), 3800);
  }, []);

  showNarratorRef.current = showNarrator;

  const initNodes = useCallback((w, h) => {
    const waves=wavesRef.current;
    nodesRef.current=[
      createNode(w*0.25, h*0.30, 0, waves, 0),
      createNode(w*0.70, h*0.28, 1, waves, 0),
      createNode(w*0.35, h*0.68, 2, waves, 0),
      createNode(w*0.72, h*0.65, 3, waves, 0),
    ];
  }, []);

  const getNodeAt = useCallback((px, py) => {
    const nodes=nodesRef.current; if(!nodes) return null;
    for (let i=nodes.length-1;i>=0;i--)
      if (Math.hypot(px-nodes[i].x,py-nodes[i].y)<nodeRadius(nodes[i].strength)*2.8) return i;
    return null;
  }, []);

  const triggerEvent = useCallback((evKey) => {
    if (cooldown) return;
    const nodes=nodesRef.current, waves=wavesRef.current, canvas=canvasRef.current;
    if (!nodes||!canvas) return;
    const W=canvas.width, H=canvas.height;
    const trauma=EVENTS[evKey].apply(nodes,waves,W,H);
    traumaRef.current=trauma;
    setTraumaLabel(evKey);
    setCooldown(true);
    const en=EVENT_NARRATOR[evKey];
    showNarrator(en.text,en.sub,en.color);
    setTimeout(()=>setCooldown(false),2800);
    setTimeout(()=>setTraumaLabel(null),2200);
  }, [cooldown, showNarrator]);

  useEffect(()=>{
    const canvas=canvasRef.current; if (!canvas) return;
    const ctx=canvas.getContext("2d");
    const resize=()=>{
      canvas.width=canvas.offsetWidth; canvas.height=canvas.offsetHeight;
      setCanvasRect({ width:canvas.offsetWidth, height:canvas.offsetHeight });
      if (!nodesRef.current) initNodes(canvas.width,canvas.height);
    };
    resize();
    if (!nodesRef.current) initNodes(canvas.width,canvas.height);
    window.addEventListener("resize",resize);

    const animate=()=>{
      const nodes=nodesRef.current;
      const frame=frameRef.current++;
      if (!nodes){ animRef.current=requestAnimationFrame(animate); return; }
      const t=frame*FIELD_SPEED*60;
      const trauma=traumaRef.current;
      const ti=trauma?.intensity??0;

      if (trauma&&trauma.intensity>0) {
        trauma.intensity=Math.max(0,trauma.intensity-trauma.decay);
        if (trauma.intensity<=0) traumaRef.current=null;
      }

      updateFieldPotential(nodes,wavesRef.current,t,ti);
      updatePhysics(nodes,ti,trauma?.type);

      if (frame%30===0) {
        const sc=alignmentScore(nodes);
        setScore(sc);
        setUiNodes(nodes.map(n=>({
          label:n.label, colorIdx:n.colorIdx,
          strength:n.strength, fieldValue:n.fieldValue,
          coupling:n.coupling, externalPressure:n.externalPressure,
          flashDir:n.flashDir, vectors:n.vectors, couplingHistory:n.couplingHistory,
          internalAngle:n.internalAngle,
        })));

        // ── Narrador de física emergente ──────────────────────────────────
        const show=showNarratorRef.current; if (!show) { animRef.current=requestAnimationFrame(animate); return; }

        const strongest=nodes.reduce((a,b)=>a.strength>b.strength?a:b);
        const othersStr=nodes.filter(n=>n!==strongest).reduce((s,n)=>s+n.strength,0);
        if (strongest.externalPressure>0.52&&othersStr>strongest.strength*1.35) {
          show(`La suma coordinada supera a ${strongest.label}`,"Fuerzas débiles alineadas vencen a la conciencia más fuerte","#aaddff");
        } else {
          const conformist=nodes.find(n=>{
            if (n.externalPressure<=CONFORMISM_THRESHOLD) return false;
            let d=Math.abs(n.internalAngle-avgAngle(n.vectors));
            while(d>Math.PI) d=Math.abs(d-Math.PI*2);
            return d>0.52;
          });
          if (conformist) {
            show(`${conformist.label} cede externamente`,"Su orientación interna diverge de lo que expresa — conformismo activo","#ffaa44");
          } else {
            // ── NUEVO: margen irreducible — dos nodos con coupling similar, fuerza distinta ──
            const sorted=[...nodes].sort((a,b)=>Math.abs(a.coupling-b.coupling));
            if (sorted.length>=2) {
              const [n1,n2]=sorted;
              const sameField=Math.abs(n1.fieldValue-n2.fieldValue)<0.18;
              const sameCoupling=Math.abs(n1.coupling-n2.coupling)<0.12;
              const diffStrength=Math.abs(n1.strength-n2.strength)>1.0;
              if (sameField&&sameCoupling&&diffStrength) {
                show(
                  "Mismo campo, acoplamiento similar — fuerza distinta",
                  "El margen irreducible actúa: lo que el modelo no puede predecir",
                  "#c0aaff"
                );
              }
            }
            const attenuated=nodes.find(n=>n.fieldValue<-0.44);
            if (attenuated) {
              show(`${attenuated.label} entra en zona de atenuación`,"El campo suprime su fuerza existencial en esta posición","#b080ff");
            } else if (sc>0.86) {
              show("Las conciencias convergen","El campo alcanza coherencia — los vectores se alinean","#7df9c4");
            } else if (!traumaRef.current&&sc>0.28&&sc<0.55&&
                nodes.some(n=>n.history.length>3&&n.history[n.history.length-1]>n.history[n.history.length-4])) {
              show("El campo se reorganiza","Cada conciencia recupera su vector a su propio ritmo","#ffcc44");
            }
          }
        }
      }

      const W=canvas.width, H=canvas.height;
      ctx.clearRect(0,0,W,H);
      ctx.fillStyle="#04080f"; ctx.fillRect(0,0,W,H);
      renderField(ctx,wavesRef.current,t,W,H,trauma);

      // Grid
      ctx.save(); ctx.strokeStyle="#ffffff04"; ctx.lineWidth=1;
      for(let x=0;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
      for(let y=0;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
      ctx.restore();

      renderShockwaves(ctx,trauma,frame);

      // Influence radii
      for(const n of nodes){
        ctx.save(); ctx.strokeStyle=PALETTE[n.colorIdx].glow+"0d"; ctx.lineWidth=1; ctx.setLineDash([2,7]);
        ctx.beginPath(); ctx.arc(n.x,n.y,INFLUENCE_RADIUS,0,Math.PI*2); ctx.stroke();
        ctx.setLineDash([]); ctx.restore();
      }
      // Connections
      for(let i=0;i<nodes.length;i++) for(let j=i+1;j<nodes.length;j++){
        const dist=Math.hypot(nodes[j].x-nodes[i].x,nodes[j].y-nodes[i].y);
        if(dist>=INFLUENCE_RADIUS) continue;
        const prox=1-dist/INFLUENCE_RADIUS;
        ctx.save(); ctx.globalAlpha=prox*0.16; ctx.strokeStyle="#aaddff"; ctx.lineWidth=1; ctx.setLineDash([3,9]);
        ctx.beginPath(); ctx.moveTo(nodes[i].x,nodes[i].y); ctx.lineTo(nodes[j].x,nodes[j].y); ctx.stroke();
        ctx.setLineDash([]); ctx.restore();
        drawDominanceArrow(ctx,nodes[i],nodes[j],dist);
      }
      // Hover ring (under vectors)
      const hovIdx=dragRef.current?.idx ?? (nodesRef.current ? nodesRef.current._hoverIdx : null);
      if (hovIdx!=null&&nodes[hovIdx]) drawHoverRing(ctx,nodes[hovIdx],frame);

      for(const n of nodes){
        const col=PALETTE[n.colorIdx];
        for(const v of n.vectors) drawArrow(ctx,n.x,n.y,v.angle,v.magnitude,col.core,col.glow,0.48);
      }
      for(const n of nodes) drawResultant(ctx,n);
      for(const n of nodes) drawInternalVector(ctx,n);
      for(const n of nodes) drawNode(ctx,n,frame);

      // Labels
      ctx.textAlign="center";
      for(const n of nodes){
        const col=PALETTE[n.colorIdx];
        ctx.font=`700 13px 'Courier New',monospace`;
        ctx.shadowBlur=7; ctx.shadowColor=col.glow; ctx.fillStyle=col.core;
        ctx.fillText(n.label,n.x,n.y+nodeRadius(n.strength)+18); ctx.shadowBlur=0;
      }
      // Sparklines
      const slW=58,slH=20,slY0=H-30-slH, totalW=nodes.length*(slW+10)-10, slX0=(W-totalW)/2;
      for(let i=0;i<nodes.length;i++) drawSparkline(ctx,nodes[i].history,nodes[i].colorIdx,slX0+i*(slW+10),slY0,slW,slH);
      renderEventLabel(ctx,trauma,W,H);
      animRef.current=requestAnimationFrame(animate);
    };

    animRef.current=requestAnimationFrame(animate);
    return ()=>{ cancelAnimationFrame(animRef.current); window.removeEventListener("resize",resize); };
  }, [initNodes]);

  // ─── Mouse / touch handlers ────────────────────────────────────────────────
  const onMouseDown = useCallback((e)=>{
    const r=canvasRef.current.getBoundingClientRect();
    const idx=getNodeAt(e.clientX-r.left,e.clientY-r.top);
    if (idx!==null){ const n=nodesRef.current[idx]; dragRef.current={idx,ox:e.clientX-r.left-n.x,oy:e.clientY-r.top-n.y}; }
  },[getNodeAt]);

  const onMouseMove = useCallback((e)=>{
    const r=canvasRef.current.getBoundingClientRect();
    const px=e.clientX-r.left, py=e.clientY-r.top;
    if (dragRef.current) {
      nodesRef.current[dragRef.current.idx].x=px-dragRef.current.ox;
      nodesRef.current[dragRef.current.idx].y=py-dragRef.current.oy;
    } else {
      const idx=getNodeAt(px,py);
      // Store hover index on the nodes array itself so the canvas loop can draw the ring
      if (nodesRef.current) nodesRef.current._hoverIdx=idx;
      setHoveredNode(idx);
      canvasRef.current.style.cursor=idx!==null?"grab":"default";
    }
  },[getNodeAt]);

  const onMouseUp   = useCallback(()=>{ dragRef.current=null; },[]);
  const onMouseLeave= useCallback(()=>{ dragRef.current=null; setHoveredNode(null); if(nodesRef.current) nodesRef.current._hoverIdx=null; },[]);

  const onTouchStart = useCallback((e)=>{
    const tc=e.touches[0], r=canvasRef.current.getBoundingClientRect();
    const idx=getNodeAt(tc.clientX-r.left,tc.clientY-r.top);
    if (idx!==null){ const n=nodesRef.current[idx]; dragRef.current={idx,ox:tc.clientX-r.left-n.x,oy:tc.clientY-r.top-n.y}; }
  },[getNodeAt]);

  const onTouchMove = useCallback((e)=>{
    e.preventDefault(); if(!dragRef.current) return;
    const tc=e.touches[0], r=canvasRef.current.getBoundingClientRect();
    nodesRef.current[dragRef.current.idx].x=tc.clientX-r.left-dragRef.current.ox;
    nodesRef.current[dragRef.current.idx].y=tc.clientY-r.top-dragRef.current.oy;
  },[]);

  const pct=Math.round(score*100);
  const hoveredUiNode = hoveredNode!=null ? uiNodes[hoveredNode] : null;
  const hoveredNodePos = hoveredNode!=null && nodesRef.current ? {
    x: nodesRef.current[hoveredNode]?.x ?? 0,
    y: nodesRef.current[hoveredNode]?.y ?? 0,
  } : null;

  return (
    <div style={{width:"100%",height:"100vh",background:"#04080f",fontFamily:"'Courier New',monospace",position:"relative",overflow:"hidden"}}>
      <canvas ref={canvasRef}
        style={{width:"100%",height:"100%",display:"block"}}
        onMouseDown={onMouseDown} onMouseMove={onMouseMove}
        onMouseUp={onMouseUp}    onMouseLeave={onMouseLeave}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onMouseUp}/>

      {/* ── Title ── */}
      <div style={{position:"absolute",top:18,left:0,right:0,textAlign:"center",pointerEvents:"none"}}>
        <div style={{fontSize:13,letterSpacing:"0.25em",color:"#ddeeffcc",textTransform:"uppercase",marginBottom:3}}>
          Vectores de la Conciencia
        </div>
        {/* CAMBIO 1: subtítulo nombra la tensión generativa */}
        <div style={{fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.1em",fontStyle:"italic"}}>
          ¿El campo modula la conciencia — o la conciencia construye el campo?
        </div>
      </div>

      {/* ── Node stats — panel izquierdo ── */}
      <div style={{position:"absolute",top:68,left:14,pointerEvents:"none"}}>
        <div style={{fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.18em",marginBottom:6,textTransform:"uppercase"}}>
          Fuerza · Acoplamiento · Presión
        </div>
        {uiNodes.map((n,i)=>{
          const col=PALETTE[n.colorIdx];
          const showConformism=(n.externalPressure??0)>CONFORMISM_THRESHOLD;
          const isHovered=hoveredNode===i;
          return (
            <div key={i} style={{
              display:"flex",alignItems:"center",gap:5,marginBottom:8,
              opacity: isHovered ? 1 : 0.75,
              transition:"opacity 0.2s",
            }}>
              <div style={{width:11,height:11,borderRadius:"50%",background:col.core,boxShadow:`0 0 ${isHovered?12:7}px ${col.glow}`,flexShrink:0}}/>
              <div style={{fontSize:11,color:col.core,minWidth:52,flexShrink:0}}>{n.label}</div>
              <div style={{width:Math.min((n.strength??0)*7,66),height:3,background:col.glow,borderRadius:1,opacity:0.6,transition:"width 0.3s ease",flexShrink:0}}/>
              <div style={{fontSize:10,color:col.core+"99",minWidth:26}}>{(n.strength??0).toFixed(1)}</div>
              <FieldBar value={n.fieldValue??0}/>
              <div style={{fontSize:9,color:n.fieldValue>0?"#4dc8ffcc":"#b080ffcc",minWidth:28}}>
                {(n.fieldValue??0).toFixed(2)}
              </div>
              <CouplingBar value={n.coupling??1}/>
              <div style={{fontSize:9,color:"#ffcc44cc",minWidth:22}}>×{(n.coupling??1).toFixed(2)}</div>
              <PressureBar value={n.externalPressure??0}/>
              {showConformism&&<div style={{fontSize:9,color:"#ffaa44cc",letterSpacing:"0.05em",marginLeft:2}}>≠ int</div>}
            </div>
          );
        })}
        <div style={{marginTop:10,fontSize:9,color:"#aaddffaa",lineHeight:1.8,borderTop:"1px solid #ffffff10",paddingTop:6}}>
          <div style={{color:"#ffffffcc",marginBottom:2}}>vector resultante:</div>
          <div>─── expresado (sólido)</div>
          <div style={{color:"#ccccccaa"}}>- - - interno (punteado)</div>
          <div style={{color:"#ffaa44cc",marginTop:3}}>≠ int = conformismo externo</div>
        </div>
      </div>

      {/* ── Narrador dinámico ── */}
      <div style={{
        position:"absolute", bottom:110, left:"50%", transform:"translateX(-50%)",
        textAlign:"center", pointerEvents:"none",
        opacity:narrator.visible?1:0, transition:"opacity 0.7s ease",
        background:"#04080fcc", border:`1px solid ${narrator.color}44`,
        borderRadius:5, padding:"10px 22px", backdropFilter:"blur(8px)",
        maxWidth:480, whiteSpace:"nowrap", zIndex:10,
      }}>
        <div style={{fontSize:13,color:narrator.color,fontWeight:"bold",letterSpacing:"0.06em",marginBottom:5,textShadow:`0 0 14px ${narrator.color}88`}}>
          {narrator.text}
        </div>
        <div style={{fontSize:10,color:"#ffffffaa",letterSpacing:"0.08em",fontStyle:"italic"}}>
          {narrator.subtitle}
        </div>
      </div>

      {/* ── Leyenda derecha — CAMBIO 2: incluye tensión generativa ── */}
      <div style={{position:"absolute",top:68,right:14,fontSize:11,color:"#cce8ffcc",lineHeight:2.0,textAlign:"right",pointerEvents:"none",textShadow:"0 1px 4px #000a"}}>
        <div style={{color:"#7dd8ffee",marginBottom:2,fontWeight:"bold"}}>campo potencial existencial</div>
        <div>cian = zona de potencia</div>
        <div>violeta = zona de atenuación</div>
        <div style={{marginTop:5}}>flash verde = ganancia de fuerza</div>
        <div>flash rojo = pérdida de fuerza</div>
        <div style={{marginTop:5,color:"#ffcc44aa"}}>× = acoplamiento individual</div>
        <div style={{color:"#ffcc44aa",fontSize:10}}>crece con historia en zona alta</div>
        <div style={{color:"#ffcc44aa",fontSize:10}}>decrece con trauma sostenido</div>
        <div style={{marginTop:5,color:"#c0aaffaa",fontSize:10,lineHeight:1.6,fontStyle:"italic"}}>
          arrastra las esferas —<br/>
          ¿las cambia el campo<br/>
          o ellas cambian el campo?
        </div>
        <div style={{marginTop:5,color:"#aaddffaa",fontSize:10}}>pasa el cursor sobre un nodo</div>
      </div>

      {/* ── Sparkline label ── */}
      <div style={{position:"absolute",bottom:68,left:"50%",transform:"translateX(-50%)",fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.18em",pointerEvents:"none",textTransform:"uppercase",whiteSpace:"nowrap",textShadow:"0 1px 4px #000"}}>
        historial de fuerza
      </div>

      {/* ── Convergencia ── */}
      <div style={{position:"absolute",right:20,bottom:30,textAlign:"right",pointerEvents:"none"}}>
        <div style={{fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.18em",marginBottom:6,textTransform:"uppercase",textShadow:"0 1px 4px #000"}}>Convergencia</div>
        <div style={{width:120,height:4,background:"#ffffff08",borderRadius:2,marginLeft:"auto",marginBottom:5}}>
          <div style={{height:"100%",width:`${pct}%`,borderRadius:2,background:"linear-gradient(90deg,#4dc8ff,#b8aaff)",boxShadow:"0 0 8px #4dc8ff50",transition:"width 0.7s ease"}}/>
        </div>
        <div style={{fontSize:22,color:"#cceeff",fontWeight:"bold",textShadow:"0 0 12px #4dc8ff88"}}>
          {pct}<span style={{fontSize:12,color:"#aaddffbb"}}>%</span>
        </div>
      </div>

      {/* ── Eventos externos ── */}
      <div style={{position:"absolute",left:14,bottom:20,display:"flex",flexDirection:"column",gap:7}}>
        <div style={{fontSize:10,color:"#aaddffaa",letterSpacing:"0.15em",textTransform:"uppercase",textShadow:"0 1px 4px #000",marginBottom:2}}>Evento externo</div>
        {Object.entries(EVENTS).map(([key,ev])=>{
          const active=traumaLabel===key;
          return (
            <button key={key} onClick={()=>triggerEvent(key)} style={{
              background:active?ev.color+"33":"#00000055",
              border:`1px solid ${active?ev.color:ev.color+"77"}`,
              color:"#ffffffcc", fontFamily:"'Courier New',monospace",
              fontSize:11, letterSpacing:"0.1em", padding:"6px 14px",
              borderRadius:3, cursor:cooldown?"not-allowed":"pointer",
              opacity:cooldown&&!active?0.45:1,
              boxShadow:active?`0 0 14px ${ev.color}66`:"none",
              transition:"all 0.2s", whiteSpace:"nowrap",
              textTransform:"uppercase", textAlign:"left", backdropFilter:"blur(4px)",
            }}>
              <span style={{marginRight:6}}>{ev.icon}</span>
              <span style={{color:active?ev.color:ev.color+"dd"}}>{ev.label}</span>
            </button>
          );
        })}
      </div>

      {/* ── NUEVO: Tooltip de nodo bajo cursor ── */}
      {hoveredUiNode && hoveredNodePos && canvasRect && (
        <NodeTooltip
          node={{ ...hoveredUiNode, ...hoveredNodePos }}
          canvasRect={canvasRect}
        />
      )}
    </div>
  );
}
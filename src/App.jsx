import React, { useEffect, useRef, useState, useCallback } from "react";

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
const COUPLING_MIN         = 0.6;
const COUPLING_MAX         = 1.4;
const COUPLING_LEARN_RATE  = 0.0003;
const COUPLING_TRAUMA_RATE = 0.0002;

// ── Opción C: velocidad de restauración de ondas para eventos físicos ─────────
// Un valor pequeño produce un proceso gradual perceptible
const WAVE_RESTORE_RATE = 0.00022;

const PALETTE = [
  { core: "#ffd97d", glow: "#ffb300", name: "Ana"    },
  { core: "#7df9c4", glow: "#1aff9a", name: "Bruno"  },
  { core: "#b8aaff", glow: "#7b5ea7", name: "Carmen" },
  { core: "#ff8fa3", glow: "#ff2d55", name: "Diego"  },
];

// ─── Estado del campo — tres posibilidades ────────────────────────────────────
const FS = { ORIGINAL:"original", RESTORING:"restoring", ALTERED:"altered" };

// ─── Eventos — recoverable distingue física de tejido intersubjetivo ──────────
const EVENTS = {
  quake: {
    label:"Terremoto", icon:"⚡", color:"#ff6633",
    desc:"Perturbación física — el campo se recupera",
    recoverable: true,
    apply:(nodes,waves,W,H)=>{
      const ox=W*(0.2+Math.random()*0.6),oy=H*(0.2+Math.random()*0.6);
      for(const n of nodes){ for(const v of n.vectors) v.angle=Math.random()*Math.PI*2; n.internalAngle+=(Math.random()-0.5)*Math.PI*1.2; n.flashDir=-1;n.flashAmt=1.0; }
      for(const w of waves) w.phase+=(Math.random()-0.5)*Math.PI*5;
      return{type:"quake",intensity:1.0,origins:[{x:ox,y:oy,r:0},{x:ox+40,y:oy-30,r:-30}],color:"#ff6633",decay:0.007};
    }
  },
  pandemic: {
    label:"Pandemia", icon:"🦠", color:"#88ff44",
    desc:"Tejido intersubjetivo — huella permanente",
    recoverable: false,
    apply:(nodes,waves,W,H)=>{
      const cx=W/2,cy=H/2;
      for(const n of nodes){ const toward=Math.atan2(cy-n.y,cx-n.x); for(const v of n.vectors) v.angle=toward+(Math.random()-0.5)*1.2; n.internalAngle=n.internalAngle*0.7+toward*0.3; n.flashDir=-1;n.flashAmt=0.8; }
      for(const w of waves){w.kx*=-0.6;w.ky*=-0.6;}
      const origins=Array.from({length:4},()=>({x:W*(0.1+Math.random()*0.8),y:H*(0.1+Math.random()*0.8),r:Math.random()*-60}));
      return{type:"pandemic",intensity:1.0,origins,color:"#88ff44",decay:0.005};
    }
  },
  storm: {
    label:"Tormenta EM", icon:"🌩", color:"#44aaff",
    desc:"Perturbación física — el campo se recupera",
    recoverable: true,
    apply:(nodes,waves,W,H)=>{
      for(const n of nodes){ for(const v of n.vectors){v.angle+=(Math.random()-0.5)*Math.PI*1.5;v.drift=(Math.random()-0.5)*DRIFT_SPEED*12;} n.internalAngle+=(Math.random()-0.5)*Math.PI*0.5; n.flashDir=(Math.random()>0.5?1:-1);n.flashAmt=0.9; }
      for(const w of waves){w.freq*=3.5;w.phase+=Math.random()*Math.PI*3;}
      return{type:"storm",intensity:1.0,origins:[{x:W/2,y:H/2,r:0}],color:"#44aaff",decay:0.004};
    }
  },
  collapse: {
    label:"Colapso Social", icon:"💥", color:"#ff44cc",
    desc:"Tejido intersubjetivo — huella permanente",
    recoverable: false,
    apply:(nodes,waves,W,H)=>{
      const pa=Math.random()*Math.PI*2;
      for(const n of nodes){ for(const v of n.vectors) v.angle=pa+(Math.random()-0.5)*0.4; n.internalAngle=n.internalAngle*0.6+pa*0.4; n.flashDir=-1;n.flashAmt=1.0; }
      for(const w of waves){w.kx=-w.kx;w.ky=-w.ky;w.phase=Math.random()*Math.PI*2;}
      return{type:"collapse",intensity:1.0,origins:[{x:W/2,y:H/2,r:0}],color:"#ff44cc",decay:0.006};
    }
  }
};

const EVENT_NARRATOR = {
  quake:    {text:"El campo se sacude — nadie eligió este momento",          sub:"Perturbación física: el campo existencial se recuperará",          color:"#ff6633"},
  pandemic: {text:"La propagación no convence — ejerce presión de campo",   sub:"Tejido intersubjetivo alterado: el campo no volverá a ser el mismo",color:"#88ff44"},
  storm:    {text:"El campo pierde legibilidad — solo ruido ambiental",     sub:"Perturbación física: los vectores se reorientarán solos",          color:"#44aaff"},
  collapse: {text:"Colapso del tejido colectivo — huella permanente",       sub:"El campo se estabilizará, pero en otro lugar — cap. 12",          color:"#ff44cc"},
};

// ─── Waves ────────────────────────────────────────────────────────────────────
function makeWaves(){
  return Array.from({length:FIELD_WAVES},()=>({kx:(Math.random()-0.5)*0.022,ky:(Math.random()-0.5)*0.022,phase:Math.random()*Math.PI*2,freq:0.4+Math.random()*0.6}))
    .map(w=>({...w,origKx:w.kx,origKy:w.ky,origFreq:w.freq}));
}
function sampleField(waves,x,y,t){
  let v=0; for(const w of waves) v+=Math.sin(w.kx*x+w.ky*y+w.phase+t*w.freq); return v/FIELD_WAVES;
}
function fieldToStrength(fv,coupling=1.0){return Math.max(0.05,FIELD_BASE+fv*FIELD_COUPLING*coupling);}

// ── Opción C: restaurar ondas gradualmente hacia sus valores originales ────────
function restoreWaves(waves){
  let done=true;
  for(const w of waves){
    const dKx=w.origKx-w.kx,dKy=w.origKy-w.ky,dF=w.origFreq-w.freq;
    if(Math.abs(dKx)>0.000008||Math.abs(dKy)>0.000008||Math.abs(dF)>0.000008){
      w.kx+=dKx*WAVE_RESTORE_RATE*60; w.ky+=dKy*WAVE_RESTORE_RATE*60; w.freq+=dF*WAVE_RESTORE_RATE*60; done=false;
    }
  }
  return done;
}
// Para eventos no recuperables: el nuevo estado de ondas pasa a ser "el original"
function consolidateWaves(waves){for(const w of waves){w.origKx=w.kx;w.origKy=w.ky;w.origFreq=w.freq;}}

// ─── Node factory ─────────────────────────────────────────────────────────────
function createNode(x,y,colorIdx,waves,t){
  const fv=sampleField(waves,x,y,t),coupling=COUPLING_MIN+Math.random()*0.8,strength=fieldToStrength(fv,coupling);
  const numVec=Math.max(1,Math.round(6+strength*1.5)),initAngle=Math.random()*Math.PI*2;
  return{x,y,colorIdx,strength,fieldValue:fv,coupling,label:PALETTE[colorIdx].name,
    vectors:Array.from({length:numVec},(_,i)=>({angle:(Math.PI*2*i)/numVec+(Math.random()-0.5)*2,magnitude:28+strength*5+Math.random()*20,drift:(Math.random()-0.5)*DRIFT_SPEED})),
    internalAngle:initAngle,externalPressure:0,prevFieldValue:fv,flashDir:0,flashAmt:0,history:[strength],couplingHistory:[coupling]};
}
function nodeRadius(s){return Math.max(4,10+s*3);}
function syncVectors(n){
  const t=Math.max(1,Math.round(6+n.strength*1.5));
  while(n.vectors.length<t) n.vectors.push({angle:Math.random()*Math.PI*2,magnitude:28+n.strength*5+Math.random()*20,drift:(Math.random()-0.5)*DRIFT_SPEED});
  if(n.vectors.length>t) n.vectors.length=t;
  for(const v of n.vectors) v.magnitude=28+n.strength*5+Math.random()*18;
}

// ─── Physics ──────────────────────────────────────────────────────────────────
function angleLerp(a,b,t){let d=b-a;while(d>Math.PI)d-=Math.PI*2;while(d<-Math.PI)d+=Math.PI*2;return a+d*t;}
function avgAngle(vecs){if(!vecs.length)return 0;return Math.atan2(vecs.reduce((s,v)=>s+Math.sin(v.angle),0),vecs.reduce((s,v)=>s+Math.cos(v.angle),0));}

function updateCoupling(n){
  if(n.history.length<20)return;
  const avg=n.history.slice(-20).reduce((a,b)=>a+b,0)/20;
  if(avg>FIELD_BASE*1.1) n.coupling=Math.min(COUPLING_MAX,n.coupling+COUPLING_LEARN_RATE);
  else if(avg<FIELD_BASE*0.7) n.coupling=Math.max(COUPLING_MIN,n.coupling-COUPLING_TRAUMA_RATE);
  n.couplingHistory.push(n.coupling);
  if(n.couplingHistory.length>90) n.couplingHistory.shift();
}

function updateFieldPotential(nodes,waves,t,ti){
  for(const n of nodes){
    n.prevFieldValue=n.fieldValue; n.fieldValue=sampleField(waves,n.x,n.y,t);
    const newStr=fieldToStrength(n.fieldValue*n.coupling*(1-ti*0.4),1.0);
    const delta=newStr-n.strength; n.strength=newStr;
    if(Math.abs(delta)>0.08){n.flashDir=delta>0?1:-1;n.flashAmt=Math.min(1,Math.abs(delta)*0.5);}
    if(n.flashAmt>0) n.flashAmt=Math.max(0,n.flashAmt-0.025);
    syncVectors(n);
    n.history.push(n.strength); if(n.history.length>90) n.history.shift();
    updateCoupling(n);
  }
}

function updatePhysics(nodes,ti,traumaType){
  for(const ni of nodes){
    for(const v of ni.vectors){
      v.angle+=v.drift;
      if(ti>0&&traumaType==="storm") v.angle+=(Math.random()-0.5)*ti*0.18;
      if(ti>0&&traumaType==="quake") v.angle+=(Math.random()-0.5)*ti*0.08;
    }
    if(ti<0.3&&traumaType==="storm") for(const v of ni.vectors) v.drift=angleLerp(v.drift,(Math.random()-0.5)*DRIFT_SPEED,0.02);
    let eS=0,eC=0,eStr=0;
    for(const nj of nodes){
      if(nj===ni)continue;
      const dist=Math.hypot(nj.x-ni.x,nj.y-ni.y);
      if(dist>=INFLUENCE_RADIUS)continue;
      const prox=1-dist/INFLUENCE_RADIUS;
      eS+=Math.sin(avgAngle(nj.vectors))*nj.strength*prox;
      eC+=Math.cos(avgAngle(nj.vectors))*nj.strength*prox;
      eStr+=nj.strength*prox;
    }
    if(eStr===0){ni.externalPressure=0;continue;}
    const ratio=eStr/(eStr+ni.strength); ni.externalPressure=ratio;
    const target=Math.atan2(eS,eC);
    for(const v of ni.vectors) v.angle=angleLerp(v.angle,target,ratio*BASE_ALIGN);
    ni.internalAngle=angleLerp(ni.internalAngle,target,ratio*BASE_ALIGN*0.25);
  }
}

function alignmentScore(nodes){
  let total=0,pairs=0;
  for(let i=0;i<nodes.length;i++) for(let j=i+1;j<nodes.length;j++){
    const dist=Math.hypot(nodes[j].x-nodes[i].x,nodes[j].y-nodes[i].y);
    if(dist<INFLUENCE_RADIUS){let diff=Math.abs(avgAngle(nodes[i].vectors)-avgAngle(nodes[j].vectors));while(diff>Math.PI)diff=Math.abs(diff-Math.PI*2);total+=1-diff/Math.PI;pairs++;}
  }
  return pairs===0?0:total/pairs;
}

// ─── Render ───────────────────────────────────────────────────────────────────
function renderField(ctx,waves,t,W,H,trauma,fieldState){
  const cols=Math.ceil(W/GRID_STEP)+1,rows=Math.ceil(H/GRID_STEP)+1;
  const ti=trauma?.intensity??0,tc=trauma?.color??"#ff6633";
  const tr=parseInt(tc.slice(1,3),16),tg=parseInt(tc.slice(3,5),16),tb=parseInt(tc.slice(5,7),16);
  const altTint=fieldState===FS.ALTERED?0.06:0;
  for(let row=0;row<rows;row++) for(let col=0;col<cols;col++){
    const px=col*GRID_STEP,py=row*GRID_STEP,fv=sampleField(waves,px,py,t);
    let r,g,b,a;
    if(fv>=0){r=30+fv*20;g=60+fv*80;b=120+fv*80;a=fv*0.18;}
    else{const nv=-fv;r=40+nv*30;g=10+nv*10;b=60+nv*60;a=nv*0.22;}
    if(ti>0){const fl=ti*(0.7+0.3*Math.sin(Date.now()*0.03+px*0.01+py*0.01));r=r*(1-fl)+tr*fl;g=g*(1-fl)+tg*fl;b=b*(1-fl)+tb*fl;a=Math.min(1,a+fl*0.25);}
    if(altTint>0){r+=18*altTint;g+=4*altTint;a=Math.min(1,a+altTint*0.06);}
    ctx.fillStyle=`rgba(${Math.round(r)},${Math.round(g)},${Math.round(b)},${a})`;
    ctx.fillRect(px,py,GRID_STEP+1,GRID_STEP+1);
  }
}

// Aura pulsante cuando el campo se está restaurando
function renderRestorationAura(ctx,W,H,fieldState,frame){
  if(fieldState!==FS.RESTORING)return;
  const alpha=0.09+0.05*Math.sin(frame*0.035);
  const g=ctx.createRadialGradient(W/2,H/2,0,W/2,H/2,Math.max(W,H)*0.7);
  g.addColorStop(0,`rgba(255,140,80,0)`);
  g.addColorStop(1,`rgba(255,100,50,${alpha})`);
  ctx.save();ctx.fillStyle=g;ctx.fillRect(0,0,W,H);ctx.restore();
}

function renderShockwaves(ctx,trauma,frame){
  if(!trauma||trauma.intensity<=0)return;
  const ti=trauma.intensity,col=trauma.color;
  for(const o of trauma.origins){
    o.r+=trauma.type==="pandemic"?5:trauma.type==="collapse"?-4:7;
    const r=Math.abs(o.r);if(r<=0)continue;
    ctx.save();ctx.globalAlpha=ti*0.7*Math.max(0,1-r/Math.max(500,r+1));
    ctx.strokeStyle=col;ctx.lineWidth=2+ti*3;ctx.shadowBlur=20+ti*15;ctx.shadowColor=col;
    ctx.beginPath();ctx.arc(o.x,o.y,r,0,Math.PI*2);ctx.stroke();
    if(r>50){ctx.globalAlpha*=0.4;ctx.lineWidth=1;ctx.beginPath();ctx.arc(o.x,o.y,r-50,0,Math.PI*2);ctx.stroke();}
    ctx.restore();
  }
  if(trauma.type==="storm"&&ti>0.3&&Math.random()<ti*0.35){ctx.save();ctx.globalAlpha=ti*0.15;ctx.fillStyle=col;ctx.fillRect(0,0,9999,9999);ctx.restore();}
  if(trauma.type==="collapse"){
    ctx.save();ctx.globalAlpha=ti*0.5;ctx.strokeStyle=col;ctx.lineWidth=1.5;ctx.shadowBlur=10;ctx.shadowColor=col;
    for(let ring=0;ring<3;ring++){const rr=(1-ti)*200+ring*40;ctx.globalAlpha=ti*(0.5-ring*0.15);ctx.beginPath();ctx.arc(trauma.origins[0].x,trauma.origins[0].y,rr,0,Math.PI*2);ctx.stroke();}
    ctx.restore();
  }
}

function renderEventLabel(ctx,trauma,W,H){
  if(!trauma||trauma.intensity<0.4)return;
  const alpha=Math.min(1,(trauma.intensity-0.4)/0.3),ev=EVENTS[trauma.type];
  ctx.save();ctx.globalAlpha=alpha;
  ctx.font=`bold ${Math.round(14+trauma.intensity*8)}px 'Courier New',monospace`;
  ctx.textAlign="center";ctx.fillStyle=trauma.color;ctx.shadowBlur=20;ctx.shadowColor=trauma.color;
  ctx.fillText(`${ev.icon} ${ev.label.toUpperCase()}`,W/2,H*0.5-10);
  ctx.font="10px 'Courier New',monospace";ctx.fillStyle="#ffffffcc";ctx.shadowBlur=8;
  ctx.fillText(ev.desc,W/2,H*0.5+16);ctx.restore();
}

function drawArrow(ctx,x,y,angle,len,color,glow,alpha){
  const ex=x+Math.cos(angle)*len,ey=y+Math.sin(angle)*len,h=7,ha=0.38;
  ctx.save();ctx.globalAlpha=alpha??1;ctx.strokeStyle=color;ctx.lineWidth=1.5;ctx.shadowBlur=9;ctx.shadowColor=glow;ctx.lineCap="round";
  ctx.beginPath();ctx.moveTo(x,y);ctx.lineTo(ex,ey);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(ex-h*Math.cos(angle-ha),ey-h*Math.sin(angle-ha));ctx.moveTo(ex,ey);ctx.lineTo(ex-h*Math.cos(angle+ha),ey-h*Math.sin(angle+ha));ctx.stroke();ctx.restore();
}

function drawResultant(ctx,node){
  if(!node.vectors.length)return;
  const col=PALETTE[node.colorIdx],ang=avgAngle(node.vectors),len=58+node.strength*4;
  const ex=node.x+Math.cos(ang)*len,ey=node.y+Math.sin(ang)*len,h=12,ha=0.3;
  ctx.save();ctx.globalAlpha=0.88;ctx.strokeStyle=col.glow;ctx.lineWidth=3;ctx.shadowBlur=18;ctx.shadowColor=col.glow;ctx.lineCap="round";
  ctx.beginPath();ctx.moveTo(node.x,node.y);ctx.lineTo(ex,ey);ctx.stroke();
  ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(ex-h*Math.cos(ang-ha),ey-h*Math.sin(ang-ha));ctx.moveTo(ex,ey);ctx.lineTo(ex-h*Math.cos(ang+ha),ey-h*Math.sin(ang+ha));ctx.stroke();ctx.restore();
}

function drawInternalVector(ctx,node){
  if(node.externalPressure<=CONFORMISM_THRESHOLD)return;
  const ang=node.internalAngle;
  let diff=Math.abs(ang-avgAngle(node.vectors));while(diff>Math.PI)diff=Math.abs(diff-Math.PI*2);
  if(diff<0.26)return;
  const pa=Math.min(0.75,(node.externalPressure-CONFORMISM_THRESHOLD)*2.5),len=44+node.strength*2.5;
  const ex=node.x+Math.cos(ang)*len,ey=node.y+Math.sin(ang)*len,h=8,ha=0.35;
  ctx.save();ctx.globalAlpha=pa;ctx.strokeStyle="#cccccc";ctx.lineWidth=1.4;ctx.shadowBlur=6;ctx.shadowColor="#ffffff44";ctx.setLineDash([4,6]);ctx.lineCap="round";
  ctx.beginPath();ctx.moveTo(node.x,node.y);ctx.lineTo(ex,ey);ctx.stroke();ctx.setLineDash([]);ctx.lineWidth=1.2;
  ctx.beginPath();ctx.moveTo(ex,ey);ctx.lineTo(ex-h*Math.cos(ang-ha),ey-h*Math.sin(ang-ha));ctx.moveTo(ex,ey);ctx.lineTo(ex-h*Math.cos(ang+ha),ey-h*Math.sin(ang+ha));ctx.stroke();ctx.restore();
}

function drawDominanceArrow(ctx,n1,n2,dist){
  const[dom,weak]=n1.strength>=n2.strength?[n1,n2]:[n2,n1];
  const mx=(n1.x+n2.x)/2,my=(n1.y+n2.y)/2,ang=Math.atan2(weak.y-dom.y,weak.x-dom.x),prox=1-dist/INFLUENCE_RADIUS;
  const col=PALETTE[dom.colorIdx],h=7,ha=0.4,off=12;
  ctx.save();ctx.globalAlpha=prox*0.35;ctx.strokeStyle=col.glow;ctx.lineWidth=1.2;ctx.shadowBlur=5;ctx.shadowColor=col.glow;ctx.setLineDash([2,5]);
  ctx.beginPath();ctx.moveTo(mx-off*Math.cos(ang),my-off*Math.sin(ang));ctx.lineTo(mx+off*Math.cos(ang),my+off*Math.sin(ang));ctx.stroke();ctx.setLineDash([]);
  const tx=mx+off*Math.cos(ang),ty=my+off*Math.sin(ang);
  ctx.beginPath();ctx.moveTo(tx,ty);ctx.lineTo(tx-h*Math.cos(ang-ha),ty-h*Math.sin(ang-ha));ctx.moveTo(tx,ty);ctx.lineTo(tx-h*Math.cos(ang+ha),ty-h*Math.sin(ang+ha));ctx.stroke();ctx.restore();
}

function drawHoverRing(ctx,node,frame){
  const col=PALETTE[node.colorIdx],r=nodeRadius(node.strength),pulse=1+0.08*Math.sin(frame*0.12);
  ctx.save();ctx.globalAlpha=0.55;ctx.strokeStyle=col.core;ctx.lineWidth=2;ctx.shadowBlur=24;ctx.shadowColor=col.glow;ctx.setLineDash([5,4]);
  ctx.beginPath();ctx.arc(node.x,node.y,r*3.6*pulse,0,Math.PI*2);ctx.stroke();ctx.restore();
}

function drawNode(ctx,node,t){
  const{x,y,colorIdx,strength,flashDir,flashAmt,fieldValue}=node;
  const col=PALETTE[colorIdx],r=nodeRadius(strength),pulse=1+0.05*Math.sin(t*0.04+colorIdx*1.4);
  const halo=fieldValue>0?`rgba(80,200,255,${0.12+fieldValue*0.18})`:`rgba(120,40,200,${0.1+(-fieldValue)*0.18})`;
  ctx.fillStyle=halo;ctx.beginPath();ctx.arc(x,y,r*5*pulse,0,Math.PI*2);ctx.fill();
  if(flashAmt>0){const fc=flashDir>0?"#aaffcc":"#ff6666";ctx.save();ctx.globalAlpha=flashAmt*0.6;ctx.strokeStyle=fc;ctx.lineWidth=2;ctx.shadowBlur=20;ctx.shadowColor=fc;ctx.beginPath();ctx.arc(x,y,r*2.8,0,Math.PI*2);ctx.stroke();ctx.restore();}
  ctx.strokeStyle=col.core+"40";ctx.lineWidth=1;ctx.beginPath();ctx.arc(x,y,r*1.85*pulse,0,Math.PI*2);ctx.stroke();
  ctx.shadowBlur=20+Math.min(strength,12)*2;ctx.shadowColor=col.glow;ctx.fillStyle=col.core;ctx.beginPath();ctx.arc(x,y,r,0,Math.PI*2);ctx.fill();ctx.shadowBlur=0;
  ctx.fillStyle="#00000088";ctx.font=`bold ${Math.round(8+Math.min(strength,10))}px 'Courier New',monospace`;
  ctx.textAlign="center";ctx.textBaseline="middle";ctx.fillText(strength<10?strength.toFixed(1):Math.round(strength),x,y);ctx.textBaseline="alphabetic";
}

function drawSparkline(ctx,history,colorIdx,ox,oy,w,h){
  if(history.length<2)return;
  const col=PALETTE[colorIdx],maxV=Math.max(...history,1);
  ctx.save();ctx.globalAlpha=0.55;ctx.strokeStyle=col.core;ctx.lineWidth=1;ctx.shadowBlur=4;ctx.shadowColor=col.glow;ctx.beginPath();
  history.forEach((v,i)=>{const px=ox+(i/(history.length-1))*w,py=oy+h-(v/maxV)*h;i===0?ctx.moveTo(px,py):ctx.lineTo(px,py);});
  ctx.stroke();ctx.restore();
}

// ─── Mini UI components ───────────────────────────────────────────────────────
function Bar({pct,color,w=60,h=3}){return(<div style={{width:w,height:h,background:"#ffffff10",borderRadius:2,overflow:"hidden"}}><div style={{width:`${pct}%`,height:"100%",background:color,borderRadius:2,transition:"width 0.35s ease"}}/></div>);}
function FieldBar({v}){return<Bar pct={Math.round((v+1)*50)} color={v>0?"#4dc8ff":"#a060ff"} w={60}/>;}
function CouplingBar({v}){const pct=Math.round(((v-COUPLING_MIN)/(COUPLING_MAX-COUPLING_MIN))*100);return<Bar pct={pct} color={v>1.0?"#ffcc44":v>0.85?"#aaffcc":"#ff8888"} w={32}/>;}
function PressureBar({v}){return<Bar pct={Math.round(v*100)} color={v>0.5?"#ff6666":v>0.32?"#ffaa44":"#44cc88"} w={32}/>;}

// ── Indicador de estado del campo ─────────────────────────────────────────────
function FieldStateIndicator({state}){
  const cfg={
    [FS.ORIGINAL]: {label:"Campo original",      color:"#4dc8ff",icon:"◎",desc:"sin perturbaciones permanentes"},
    [FS.RESTORING]:{label:"Campo restaurándose",  color:"#ff9955",icon:"↺",desc:"perturbación física — proceso gradual"},
    [FS.ALTERED]:  {label:"Campo alterado",       color:"#ff44cc",icon:"≠",desc:"tejido intersubjetivo — huella permanente"},
  };
  const c=cfg[state];
  return(
    <div style={{position:"absolute",top:18,right:14,display:"flex",alignItems:"center",gap:7,
      background:"#06101acc",border:`1px solid ${c.color}44`,borderLeft:`3px solid ${c.color}`,
      borderRadius:4,padding:"7px 12px",backdropFilter:"blur(8px)",pointerEvents:"none",zIndex:20}}>
      <div style={{fontSize:15,color:c.color,textShadow:`0 0 12px ${c.color}`,
        display:"inline-block",animation:state===FS.RESTORING?"spin 2.4s linear infinite":"none"}}>
        {c.icon}
      </div>
      <div>
        <div style={{fontSize:11,color:c.color,fontWeight:"bold",letterSpacing:"0.08em",fontFamily:"'Courier New',monospace"}}>{c.label}</div>
        <div style={{fontSize:9,color:"#ffffff44",letterSpacing:"0.05em",fontFamily:"'Courier New',monospace",marginTop:2}}>{c.desc}</div>
      </div>
      <style>{`@keyframes spin{from{transform:rotate(0deg)}to{transform:rotate(360deg)}}`}</style>
    </div>
  );
}

// ── Tooltip de nodo ───────────────────────────────────────────────────────────
function NodeTooltip({node,canvasRect}){
  if(!node||!canvasRect)return null;
  const col=PALETTE[node.colorIdx],W=canvasRect.width,H=canvasRect.height;
  let left=node.x+22,top=node.y-10;
  if(left+232>W)left=node.x-242;if(top+350>H)top=H-355;if(top<0)top=10;
  const fz=node.fieldValue>0.22?"Zona de potencia":node.fieldValue<-0.22?"Zona de atenuación":"Zona neutra";
  const fc=node.fieldValue>0.22?"#4dc8ff":node.fieldValue<-0.22?"#b080ff":"#aaaaaa";
  const cLabel=node.coupling>1.0?"Alto":node.coupling>0.85?"Medio":"Bajo";
  const pLabel=node.externalPressure>0.5?"Alta":node.externalPressure>0.32?"Media (conformismo)":"Baja";
  const pColor=node.externalPressure>0.5?"#ff6666":node.externalPressure>0.32?"#ffaa44":"#44cc88";
  const trend=node.couplingHistory?.length>3?(node.couplingHistory[node.couplingHistory.length-1]>node.couplingHistory[node.couplingHistory.length-4]?"↑ creciendo":"↓ decreciendo"):"—";
  const row=(lbl,val,vc="#ffffffcc")=>(<div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:5,gap:12}}><span style={{color:"#aaddffaa",fontSize:10,letterSpacing:"0.07em",flexShrink:0}}>{lbl}</span><span style={{color:vc,fontSize:11,fontWeight:"bold",textAlign:"right"}}>{val}</span></div>);
  const div=()=><div style={{height:1,background:"#ffffff10",margin:"8px 0"}}/>;
  return(
    <div style={{position:"absolute",left,top,width:224,background:"#06101aee",
      border:`1px solid ${col.core}55`,borderLeft:`3px solid ${col.core}`,
      borderRadius:6,padding:"12px 14px",backdropFilter:"blur(12px)",
      pointerEvents:"none",zIndex:100,boxShadow:`0 0 28px ${col.glow}33,0 4px 24px #000c`,
      fontFamily:"'Courier New',monospace"}}>
      <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10}}>
        <div style={{width:10,height:10,borderRadius:"50%",background:col.core,boxShadow:`0 0 10px ${col.glow}`}}/>
        <div style={{color:col.core,fontSize:14,fontWeight:"bold",letterSpacing:"0.12em"}}>{node.label}</div>
        <div style={{marginLeft:"auto",fontSize:9,color:fc}}>{fz}</div>
      </div>
      <div style={{marginBottom:10}}>
        <div style={{color:"#7dd8ffaa",fontSize:9,letterSpacing:"0.12em",marginBottom:5,textTransform:"uppercase"}}>— Voluntad</div>
        {row("Magnitud",node.strength.toFixed(2),col.core)}
        {row("Vectores",node.vectors?.length??0)}
      </div>
      {div()}
      <div style={{marginBottom:10}}>
        <div style={{color:"#7dd8ffaa",fontSize:9,letterSpacing:"0.12em",marginBottom:5,textTransform:"uppercase"}}>— Campo potencial existencial</div>
        {row("Valor",node.fieldValue.toFixed(3),fc)}
        {row("Zona",fz,fc)}
      </div>
      {div()}
      <div style={{marginBottom:10}}>
        <div style={{color:"#ffcc44aa",fontSize:9,letterSpacing:"0.12em",marginBottom:5,textTransform:"uppercase"}}>— Acoplamiento × {node.coupling.toFixed(3)}</div>
        {row("Nivel",cLabel,node.coupling>1.0?"#ffcc44":node.coupling>0.85?"#aaffcc":"#ff8888")}
        {row("Historia",trend,"#ffcc44aa")}
        <div style={{fontSize:9,color:"#ffffff33",marginTop:4,fontStyle:"italic"}}>margen irreducible activo</div>
      </div>
      {div()}
      <div>
        <div style={{color:"#ffaaaaaa",fontSize:9,letterSpacing:"0.12em",marginBottom:5,textTransform:"uppercase"}}>— Presión colectiva</div>
        {row("Intensidad",`${Math.round(node.externalPressure*100)}%`,pColor)}
        {row("Estado",pLabel,pColor)}
        {node.externalPressure>CONFORMISM_THRESHOLD&&(
          <div style={{marginTop:6,padding:"5px 8px",background:"#ffaa4420",border:"1px solid #ffaa4444",borderRadius:3,fontSize:9,color:"#ffaa44cc",lineHeight:1.5}}>
            ≠ vector interno diverge<br/><span style={{color:"#ffffff55"}}>conformismo externo activo</span>
          </div>
        )}
      </div>
    </div>
  );
}

// ─── Main component ───────────────────────────────────────────────────────────
export default function ConsciousnessVectors(){
  const canvasRef=useRef(null),nodesRef=useRef(null),wavesRef=useRef(makeWaves()),animRef=useRef(null);
  const dragRef=useRef(null),frameRef=useRef(0),traumaRef=useRef(null);
  const fieldRestoringRef=useRef(false);   // true → restauración activa (quake/storm)
  const fieldAlteredRef  =useRef(false);   // true → campo permanentemente alterado

  const [uiNodes,setUiNodes]=useState([]);
  const [score,setScore]=useState(0);
  const [traumaLabel,setTraumaLabel]=useState(null);
  const [cooldown,setCooldown]=useState(false);
  const [narrator,setNarrator]=useState({text:"",subtitle:"",color:"#aaddff",visible:false});
  const [hoveredNode,setHoveredNode]=useState(null);
  const [canvasRect,setCanvasRect]=useState(null);
  const [fieldState,setFieldState]=useState(FS.ORIGINAL);

  const lastNarrTimeRef=useRef(0),narrTimerRef=useRef(null),showNarrRef=useRef(null);

  const showNarrator=useCallback((text,subtitle,color="#aaddff")=>{
    const now=Date.now();if(now-lastNarrTimeRef.current<4500)return;
    lastNarrTimeRef.current=now;if(narrTimerRef.current)clearTimeout(narrTimerRef.current);
    setNarrator({text,subtitle,color,visible:true});
    narrTimerRef.current=setTimeout(()=>setNarrator(p=>({...p,visible:false})),3800);
  },[]);
  showNarrRef.current=showNarrator;

  const initNodes=useCallback((w,h)=>{
    const waves=wavesRef.current;
    nodesRef.current=[createNode(w*0.25,h*0.30,0,waves,0),createNode(w*0.70,h*0.28,1,waves,0),createNode(w*0.35,h*0.68,2,waves,0),createNode(w*0.72,h*0.65,3,waves,0)];
  },[]);

  const getNodeAt=useCallback((px,py)=>{
    const nodes=nodesRef.current;if(!nodes)return null;
    for(let i=nodes.length-1;i>=0;i--) if(Math.hypot(px-nodes[i].x,py-nodes[i].y)<nodeRadius(nodes[i].strength)*2.8)return i;
    return null;
  },[]);

  const triggerEvent=useCallback((evKey)=>{
    if(cooldown)return;
    const nodes=nodesRef.current,waves=wavesRef.current,canvas=canvasRef.current;
    if(!nodes||!canvas)return;
    const ev=EVENTS[evKey],trauma=ev.apply(nodes,waves,canvas.width,canvas.height);
    traumaRef.current=trauma;setTraumaLabel(evKey);setCooldown(true);

    // ── Opción C ─────────────────────────────────────────────────────────────
    if(ev.recoverable){
      fieldRestoringRef.current=true;
      setFieldState(FS.RESTORING);
    } else {
      fieldRestoringRef.current=false;
      fieldAlteredRef.current=true;
      consolidateWaves(waves);   // el nuevo estado de ondas se vuelve el nuevo "original"
      setFieldState(FS.ALTERED);
    }

    const en=EVENT_NARRATOR[evKey];
    showNarrator(en.text,en.sub,en.color);
    setTimeout(()=>setCooldown(false),2800);
    setTimeout(()=>setTraumaLabel(null),2200);
  },[cooldown,showNarrator]);

  useEffect(()=>{
    const canvas=canvasRef.current;if(!canvas)return;
    const ctx=canvas.getContext("2d");
    const resize=()=>{canvas.width=canvas.offsetWidth;canvas.height=canvas.offsetHeight;setCanvasRect({width:canvas.offsetWidth,height:canvas.offsetHeight});if(!nodesRef.current)initNodes(canvas.width,canvas.height);};
    resize();if(!nodesRef.current)initNodes(canvas.width,canvas.height);
    window.addEventListener("resize",resize);

    const animate=()=>{
      const nodes=nodesRef.current,frame=frameRef.current++;
      if(!nodes){animRef.current=requestAnimationFrame(animate);return;}
      const t=frame*FIELD_SPEED*60,trauma=traumaRef.current,ti=trauma?.intensity??0;

      if(trauma&&trauma.intensity>0){trauma.intensity=Math.max(0,trauma.intensity-trauma.decay);if(trauma.intensity<=0)traumaRef.current=null;}

      // ── Opción C: restauración gradual de ondas ───────────────────────────
      if(fieldRestoringRef.current){
        const done=restoreWaves(wavesRef.current);
        if(done){
          fieldRestoringRef.current=false;
          if(!fieldAlteredRef.current)setFieldState(FS.ORIGINAL);
          showNarrRef.current?.("El campo recuperó su estructura","Perturbación física superada — el campo vuelve a su configuración anterior","#4dc8ff");
        }
      }

      updateFieldPotential(nodes,wavesRef.current,t,ti);
      updatePhysics(nodes,ti,trauma?.type);

      if(frame%30===0){
        const sc=alignmentScore(nodes);setScore(sc);
        setUiNodes(nodes.map(n=>({label:n.label,colorIdx:n.colorIdx,strength:n.strength,fieldValue:n.fieldValue,coupling:n.coupling,externalPressure:n.externalPressure,flashDir:n.flashDir,vectors:n.vectors,couplingHistory:n.couplingHistory,internalAngle:n.internalAngle})));
        const show=showNarrRef.current;if(!show){animRef.current=requestAnimationFrame(animate);return;}
        const strongest=nodes.reduce((a,b)=>a.strength>b.strength?a:b);
        const othersStr=nodes.filter(n=>n!==strongest).reduce((s,n)=>s+n.strength,0);
        if(strongest.externalPressure>0.52&&othersStr>strongest.strength*1.35)
          show(`La suma coordinada supera a ${strongest.label}`,"Fuerzas débiles alineadas vencen a la conciencia más fuerte","#aaddff");
        else{
          const conf=nodes.find(n=>{if(n.externalPressure<=CONFORMISM_THRESHOLD)return false;let d=Math.abs(n.internalAngle-avgAngle(n.vectors));while(d>Math.PI)d=Math.abs(d-Math.PI*2);return d>0.52;});
          if(conf)show(`${conf.label} cede externamente`,"Su orientación interna diverge de lo que expresa — conformismo activo","#ffaa44");
          else{
            const sorted=[...nodes].sort((a,b)=>Math.abs(a.coupling-b.coupling));
            if(sorted.length>=2){const[n1,n2]=sorted;if(Math.abs(n1.fieldValue-n2.fieldValue)<0.18&&Math.abs(n1.coupling-n2.coupling)<0.12&&Math.abs(n1.strength-n2.strength)>1.0)show("Mismo campo, acoplamiento similar — fuerza distinta","El margen irreducible actúa: lo que el modelo no puede predecir","#c0aaff");}
            const att=nodes.find(n=>n.fieldValue<-0.44);
            if(att)show(`${att.label} entra en zona de atenuación`,"El campo suprime su fuerza existencial en esta posición","#b080ff");
            else if(sc>0.86)show("Las conciencias convergen","El campo alcanza coherencia — los vectores se alinean","#7df9c4");
            else if(!traumaRef.current&&sc>0.28&&sc<0.55&&nodes.some(n=>n.history.length>3&&n.history[n.history.length-1]>n.history[n.history.length-4]))show("El campo se reorganiza","Cada conciencia recupera su vector a su propio ritmo","#ffcc44");
          }
        }
      }

      const W=canvas.width,H=canvas.height;
      ctx.clearRect(0,0,W,H);ctx.fillStyle="#04080f";ctx.fillRect(0,0,W,H);
      const curFS=fieldRestoringRef.current?FS.RESTORING:fieldAlteredRef.current?FS.ALTERED:FS.ORIGINAL;
      renderField(ctx,wavesRef.current,t,W,H,trauma,curFS);
      renderRestorationAura(ctx,W,H,curFS,frame);
      ctx.save();ctx.strokeStyle="#ffffff04";ctx.lineWidth=1;
      for(let x=0;x<W;x+=48){ctx.beginPath();ctx.moveTo(x,0);ctx.lineTo(x,H);ctx.stroke();}
      for(let y=0;y<H;y+=48){ctx.beginPath();ctx.moveTo(0,y);ctx.lineTo(W,y);ctx.stroke();}
      ctx.restore();
      renderShockwaves(ctx,trauma,frame);
      for(const n of nodes){ctx.save();ctx.strokeStyle=PALETTE[n.colorIdx].glow+"0d";ctx.lineWidth=1;ctx.setLineDash([2,7]);ctx.beginPath();ctx.arc(n.x,n.y,INFLUENCE_RADIUS,0,Math.PI*2);ctx.stroke();ctx.setLineDash([]);ctx.restore();}
      for(let i=0;i<nodes.length;i++)for(let j=i+1;j<nodes.length;j++){
        const dist=Math.hypot(nodes[j].x-nodes[i].x,nodes[j].y-nodes[i].y);if(dist>=INFLUENCE_RADIUS)continue;
        const prox=1-dist/INFLUENCE_RADIUS;
        ctx.save();ctx.globalAlpha=prox*0.16;ctx.strokeStyle="#aaddff";ctx.lineWidth=1;ctx.setLineDash([3,9]);ctx.beginPath();ctx.moveTo(nodes[i].x,nodes[i].y);ctx.lineTo(nodes[j].x,nodes[j].y);ctx.stroke();ctx.setLineDash([]);ctx.restore();
        drawDominanceArrow(ctx,nodes[i],nodes[j],dist);
      }
      const hIdx=dragRef.current?.idx??(nodesRef.current?nodesRef.current._hoverIdx:null);
      if(hIdx!=null&&nodes[hIdx])drawHoverRing(ctx,nodes[hIdx],frame);
      for(const n of nodes){const col=PALETTE[n.colorIdx];for(const v of n.vectors)drawArrow(ctx,n.x,n.y,v.angle,v.magnitude,col.core,col.glow,0.48);}
      for(const n of nodes)drawResultant(ctx,n);
      for(const n of nodes)drawInternalVector(ctx,n);
      for(const n of nodes)drawNode(ctx,n,frame);
      ctx.textAlign="center";
      for(const n of nodes){const col=PALETTE[n.colorIdx];ctx.font="700 13px 'Courier New',monospace";ctx.shadowBlur=7;ctx.shadowColor=col.glow;ctx.fillStyle=col.core;ctx.fillText(n.label,n.x,n.y+nodeRadius(n.strength)+18);ctx.shadowBlur=0;}
      const slW=58,slH=20,slY0=H-30-slH,totW=nodes.length*(slW+10)-10,slX0=(W-totW)/2;
      for(let i=0;i<nodes.length;i++)drawSparkline(ctx,nodes[i].history,nodes[i].colorIdx,slX0+i*(slW+10),slY0,slW,slH);
      renderEventLabel(ctx,trauma,W,H);
      animRef.current=requestAnimationFrame(animate);
    };
    animRef.current=requestAnimationFrame(animate);
    return()=>{cancelAnimationFrame(animRef.current);window.removeEventListener("resize",resize);};
  },[initNodes]);

  const onMouseDown=useCallback((e)=>{const r=canvasRef.current.getBoundingClientRect(),idx=getNodeAt(e.clientX-r.left,e.clientY-r.top);if(idx!==null){const n=nodesRef.current[idx];dragRef.current={idx,ox:e.clientX-r.left-n.x,oy:e.clientY-r.top-n.y};}},[getNodeAt]);
  const onMouseMove=useCallback((e)=>{const r=canvasRef.current.getBoundingClientRect(),px=e.clientX-r.left,py=e.clientY-r.top;if(dragRef.current){nodesRef.current[dragRef.current.idx].x=px-dragRef.current.ox;nodesRef.current[dragRef.current.idx].y=py-dragRef.current.oy;}else{const idx=getNodeAt(px,py);if(nodesRef.current)nodesRef.current._hoverIdx=idx;setHoveredNode(idx);canvasRef.current.style.cursor=idx!==null?"grab":"default";}},[getNodeAt]);
  const onMouseUp=useCallback(()=>{dragRef.current=null;},[]);
  const onMouseLeave=useCallback(()=>{dragRef.current=null;setHoveredNode(null);if(nodesRef.current)nodesRef.current._hoverIdx=null;},[]);
  const onTouchStart=useCallback((e)=>{const tc=e.touches[0],r=canvasRef.current.getBoundingClientRect(),idx=getNodeAt(tc.clientX-r.left,tc.clientY-r.top);if(idx!==null){const n=nodesRef.current[idx];dragRef.current={idx,ox:tc.clientX-r.left-n.x,oy:tc.clientY-r.top-n.y};}},[getNodeAt]);
  const onTouchMove=useCallback((e)=>{e.preventDefault();if(!dragRef.current)return;const tc=e.touches[0],r=canvasRef.current.getBoundingClientRect();nodesRef.current[dragRef.current.idx].x=tc.clientX-r.left-dragRef.current.ox;nodesRef.current[dragRef.current.idx].y=tc.clientY-r.top-dragRef.current.oy;},[]);

  const pct=Math.round(score*100);
  const hovUiNode=hoveredNode!=null?uiNodes[hoveredNode]:null;
  const hovPos=hoveredNode!=null&&nodesRef.current?{x:nodesRef.current[hoveredNode]?.x??0,y:nodesRef.current[hoveredNode]?.y??0}:null;

  return(
    <div style={{width:"100%",height:"100vh",background:"#04080f",fontFamily:"'Courier New',monospace",position:"relative",overflow:"hidden"}}>
      <canvas ref={canvasRef} style={{width:"100%",height:"100%",display:"block"}}
        onMouseDown={onMouseDown} onMouseMove={onMouseMove} onMouseUp={onMouseUp} onMouseLeave={onMouseLeave}
        onTouchStart={onTouchStart} onTouchMove={onTouchMove} onTouchEnd={onMouseUp}/>

      {/* Title */}
      <div style={{position:"absolute",top:18,left:0,right:0,textAlign:"center",pointerEvents:"none"}}>
        <div style={{fontSize:13,letterSpacing:"0.25em",color:"#ddeeffcc",textTransform:"uppercase",marginBottom:3}}>Vectores de la Conciencia</div>
        <div style={{fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.1em",fontStyle:"italic"}}>¿El campo modula la conciencia — o la conciencia construye el campo?</div>
      </div>

      {/* Estado del campo — Opción C */}
      <FieldStateIndicator state={fieldState}/>

      {/* Panel izquierdo */}
      <div style={{position:"absolute",top:68,left:14,pointerEvents:"none"}}>
        <div style={{fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.18em",marginBottom:6,textTransform:"uppercase"}}>Fuerza · Acoplamiento · Presión</div>
        {uiNodes.map((n,i)=>{
          const col=PALETTE[n.colorIdx],sc=(n.externalPressure??0)>CONFORMISM_THRESHOLD,isH=hoveredNode===i;
          return(<div key={i} style={{display:"flex",alignItems:"center",gap:5,marginBottom:8,opacity:isH?1:0.75,transition:"opacity 0.2s"}}>
            <div style={{width:11,height:11,borderRadius:"50%",background:col.core,boxShadow:`0 0 ${isH?12:7}px ${col.glow}`,flexShrink:0}}/>
            <div style={{fontSize:11,color:col.core,minWidth:52,flexShrink:0}}>{n.label}</div>
            <div style={{width:Math.min((n.strength??0)*7,66),height:3,background:col.glow,borderRadius:1,opacity:0.6,transition:"width 0.3s ease",flexShrink:0}}/>
            <div style={{fontSize:10,color:col.core+"99",minWidth:26}}>{(n.strength??0).toFixed(1)}</div>
            <FieldBar v={n.fieldValue??0}/>
            <div style={{fontSize:9,color:n.fieldValue>0?"#4dc8ffcc":"#b080ffcc",minWidth:28}}>{(n.fieldValue??0).toFixed(2)}</div>
            <CouplingBar v={n.coupling??1}/>
            <div style={{fontSize:9,color:"#ffcc44cc",minWidth:22}}>×{(n.coupling??1).toFixed(2)}</div>
            <PressureBar v={n.externalPressure??0}/>
            {sc&&<div style={{fontSize:9,color:"#ffaa44cc",marginLeft:2}}>≠ int</div>}
          </div>);
        })}
        <div style={{marginTop:10,fontSize:9,color:"#aaddffaa",lineHeight:1.8,borderTop:"1px solid #ffffff10",paddingTop:6}}>
          <div style={{color:"#ffffffcc",marginBottom:2}}>vector resultante:</div>
          <div>─── expresado (sólido)</div>
          <div style={{color:"#ccccccaa"}}>- - - interno (punteado)</div>
          <div style={{color:"#ffaa44cc",marginTop:3}}>≠ int = conformismo externo</div>
        </div>
      </div>

      {/* Narrador */}
      <div style={{position:"absolute",bottom:110,left:"50%",transform:"translateX(-50%)",textAlign:"center",pointerEvents:"none",opacity:narrator.visible?1:0,transition:"opacity 0.7s ease",background:"#04080fcc",border:`1px solid ${narrator.color}44`,borderRadius:5,padding:"10px 22px",backdropFilter:"blur(8px)",maxWidth:520,whiteSpace:"nowrap",zIndex:10}}>
        <div style={{fontSize:13,color:narrator.color,fontWeight:"bold",letterSpacing:"0.06em",marginBottom:5,textShadow:`0 0 14px ${narrator.color}88`}}>{narrator.text}</div>
        <div style={{fontSize:10,color:"#ffffffaa",letterSpacing:"0.08em",fontStyle:"italic"}}>{narrator.subtitle}</div>
      </div>

      {/* Leyenda derecha */}
      <div style={{position:"absolute",top:72,right:14,fontSize:11,color:"#cce8ffcc",lineHeight:2.0,textAlign:"right",pointerEvents:"none",textShadow:"0 1px 4px #000a",marginTop:44}}>
        <div style={{color:"#7dd8ffee",marginBottom:2,fontWeight:"bold"}}>campo potencial existencial</div>
        <div>cian = zona de potencia</div>
        <div>violeta = zona de atenuación</div>
        <div style={{marginTop:5}}>flash verde = ganancia de fuerza</div>
        <div>flash rojo = pérdida de fuerza</div>
        <div style={{marginTop:5,color:"#ffcc44aa"}}>× = acoplamiento individual</div>
        <div style={{color:"#ffcc44aa",fontSize:10}}>crece con historia positiva</div>
        <div style={{color:"#ffcc44aa",fontSize:10}}>decrece con trauma sostenido</div>
        <div style={{marginTop:6,color:"#ff9955cc",fontSize:10,lineHeight:1.7,borderTop:"1px solid #ffffff10",paddingTop:6}}>
          ⚡ 🌩 campo se restaura<br/>
          🦠 💥 huella permanente
        </div>
        <div style={{marginTop:5,color:"#c0aaffaa",fontSize:10,lineHeight:1.6,fontStyle:"italic"}}>arrastra las esferas —<br/>¿las cambia el campo<br/>o ellas cambian el campo?</div>
        <div style={{marginTop:5,color:"#aaddffaa",fontSize:10}}>pasa el cursor sobre un nodo</div>
      </div>

      {/* Sparkline label */}
      <div style={{position:"absolute",bottom:68,left:"50%",transform:"translateX(-50%)",fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.18em",pointerEvents:"none",textTransform:"uppercase",whiteSpace:"nowrap",textShadow:"0 1px 4px #000"}}>historial de fuerza</div>

      {/* Autor y referencia */}
      <div style={{position:"absolute",left:"50%",bottom:18,transform:"translateX(-50%)",fontSize:10,color:"#d9ecffcc",textAlign:"center",lineHeight:1.7,background:"#050b14b8",border:"1px solid #7dd8ff33",borderRadius:6,padding:"7px 12px",backdropFilter:"blur(6px)",zIndex:11}}>
        <span>Si quieres saber mas sobre el tema y libros, da click </span>
        <a href="https://www.amazon.com/author/s_angeloz" target="_blank" rel="noopener noreferrer" style={{color:"#7dd8ff",textDecoration:"underline",fontWeight:"bold"}}>
          aqui
        </a>
        <div style={{fontSize:9,color:"#a9cfffcc"}}>
          Copyright abril 2026{" "}
          <a href="https://www.amazon.com/author/s_angeloz" target="_blank" rel="noopener noreferrer" style={{color:"#9dd9ff",textDecoration:"none"}}>
            Serge Angeloz
          </a>
        </div>
      </div>

      {/* Convergencia */}
      <div style={{position:"absolute",right:20,bottom:30,textAlign:"right",pointerEvents:"none"}}>
        <div style={{fontSize:10,color:"#7dd8ffcc",letterSpacing:"0.18em",marginBottom:6,textTransform:"uppercase",textShadow:"0 1px 4px #000"}}>Convergencia</div>
        <div style={{width:120,height:4,background:"#ffffff08",borderRadius:2,marginLeft:"auto",marginBottom:5}}>
          <div style={{height:"100%",width:`${pct}%`,borderRadius:2,background:"linear-gradient(90deg,#4dc8ff,#b8aaff)",boxShadow:"0 0 8px #4dc8ff50",transition:"width 0.7s ease"}}/>
        </div>
        <div style={{fontSize:22,color:"#cceeff",fontWeight:"bold",textShadow:"0 0 12px #4dc8ff88"}}>{pct}<span style={{fontSize:12,color:"#aaddffbb"}}>%</span></div>
      </div>

      {/* Eventos externos */}
      <div style={{position:"absolute",left:14,bottom:20,display:"flex",flexDirection:"column",gap:6}}>
        <div style={{fontSize:10,color:"#aaddffaa",letterSpacing:"0.15em",textTransform:"uppercase",textShadow:"0 1px 4px #000",marginBottom:2}}>Evento externo</div>
        {Object.entries(EVENTS).map(([key,ev])=>{
          const active=traumaLabel===key,perm=!ev.recoverable;
          return(<button key={key} onClick={()=>triggerEvent(key)} style={{background:active?ev.color+"33":"#00000055",border:`1px solid ${active?ev.color:ev.color+"77"}`,color:"#ffffffcc",fontFamily:"'Courier New',monospace",fontSize:11,letterSpacing:"0.1em",padding:"6px 14px",borderRadius:3,cursor:cooldown?"not-allowed":"pointer",opacity:cooldown&&!active?0.45:1,boxShadow:active?`0 0 14px ${ev.color}66`:"none",transition:"all 0.2s",whiteSpace:"nowrap",textTransform:"uppercase",textAlign:"left",backdropFilter:"blur(4px)"}}>
            <span style={{marginRight:6}}>{ev.icon}</span>
            <span style={{color:active?ev.color:ev.color+"dd"}}>{ev.label}</span>
            <span style={{marginLeft:8,fontSize:9,color:perm?"#ff88cc66":"#88ccff66"}}>{perm?"≠ perm":"↺ rec"}</span>
          </button>);
        })}
        <div style={{fontSize:9,color:"#ffffff22",marginTop:2,letterSpacing:"0.05em"}}>↺ rec = se restaura &nbsp;·&nbsp; ≠ perm = huella permanente</div>
      </div>

      {/* Tooltip */}
      {hovUiNode&&hovPos&&canvasRect&&<NodeTooltip node={{...hovUiNode,...hovPos}} canvasRect={canvasRect}/>}
    </div>
  );
}
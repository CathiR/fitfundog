import { useState, useEffect, useRef, useCallback, startTransition } from "react";
import { supabase, writeState } from "./supabase";
import Befundung from "./Befundung";
import { openPrintView, closePrintView } from "./printView";
import { useBackLayer } from "./backButton";
import { draftPatientIds, dropPatientDrafts, dropAllDrafts } from "./befundDrafts";
import { setErrorContext, reportLoadError } from "./errorLog";

// Praxis-Slug wird automatisch anhand der Domain erkannt
const PRACTICE_SLUG = window.location.hostname.includes("animalbalance") ? "animalbalance" : "fitfundog";
const APP_VERSION = "2026-12-25-112";
setErrorContext({ version: APP_VERSION, practice: PRACTICE_SLUG }); // steht in jeder Meldung des Fehlerprotokolls (seit 110)

// Zeitlimit für Supabase-Anfragen beim Start (seit 081) — ohne hängt die App bei Server-Störungen endlos auf dem Ladebildschirm
const LOAD_TIMEOUT_MS = 15000;
const withTimeout = (p, ms = LOAD_TIMEOUT_MS) => Promise.race([p, new Promise((_, rej) => setTimeout(() => rej(new Error("timeout")), ms))]);

const REFRESH_MS = 60000; // Rückkehr in die App lädt neue Daten, höchstens einmal pro Minute (seit 110)
const OWNER_PARTS = ["logs", "history", "feedback", "surveys", "sheets"]; // nur fehlende Teile, die Besitzer sehen, erzeugen dort einen Hinweis

const localGet = (k) => { try { return localStorage.getItem(k); } catch { return null; } }; // Browserspeicher kann gesperrt sein

if ("serviceWorker" in navigator) window.addEventListener("load", () => navigator.serviceWorker.register("/sw.js").catch(() => {}));

const VAPID_PUBLIC_KEY = "BPOAPZ3DeTf-FL_rmbeEufuh-bhAEH-zrUR-TPTsRVfNCotxh_jJ-7A5AHu9pWNyM24HxX_E5Ls1dy4Mt82b1F4";
// ── Color derivation ──
const hexToHsl=(hex)=>{
  let r=parseInt(hex.slice(1,3),16)/255,g=parseInt(hex.slice(3,5),16)/255,b=parseInt(hex.slice(5,7),16)/255;
  const max=Math.max(r,g,b),min=Math.min(r,g,b);let h,s,l=(max+min)/2;
  if(max===min){h=s=0;}else{const d=max-min;s=l>0.5?d/(2-max-min):d/(max+min);
    switch(max){case r:h=((g-b)/d+(g<b?6:0))/6;break;case g:h=((b-r)/d+2)/6;break;case b:h=((r-g)/d+4)/6;break;}}
  return[Math.round(h*360),Math.round(s*100),Math.round(l*100)];
};
const hslToHex=(h,s,l)=>{s/=100;l/=100;const k=n=>(n+h/30)%12,a=s*Math.min(l,1-l),f=n=>l-a*Math.max(-1,Math.min(k(n)-3,Math.min(9-k(n),1)));return"#"+[f(0),f(8),f(4)].map(x=>Math.round(x*255).toString(16).padStart(2,"0")).join("");};
const deriveColors=(hex)=>{
  if(!hex||!/^#[0-9a-fA-F]{6}$/.test(hex))hex="#5fb8b9";
  const[h,s,l]=hexToHsl(hex);
  return{
    dark:hslToHex(h,Math.min(s+10,100),Math.max(l-30,10)),
    mid:hslToHex(h,Math.min(s+5,100),Math.max(l-12,15)),
    light:hslToHex(h,Math.max(s-20,15),Math.min(l+30,94)),
    pale:hslToHex(h,Math.max(s-30,8),Math.min(l+38,97)),
    accent:hslToHex(h,Math.max(s-10,20),Math.min(l+15,82)),
    navBg:hslToHex(h,Math.min(s+5,100),Math.max(l-22,15)),
    border:hslToHex(h,Math.max(s-15,20),Math.min(l+20,88)),
    muted:hslToHex(h,Math.max(s-20,15),Math.max(l-15,25)),
    disabled:hslToHex(h,Math.max(s-30,10),Math.min(l+18,85)),
  };
};
let BRAND="#5fb8b9",DARK="#1E4A4B",MID="#3D8E8F";
let LIGHT="#E6F6F6",PALE="#F3FBFB",ACCENT="#8FD4D5";
let NAV_BG="#2A6364",BORDER="#B8DFE0",MUTED="#3D7070",DISABLED="#7ECBCC";
const applyColors=(brand)=>{
  if(!brand||!/^#[0-9a-fA-F]{6}$/.test(brand))return;
  const c=deriveColors(brand);
  BRAND=brand;DARK=c.dark;MID=c.mid;LIGHT=c.light;PALE=c.pale;ACCENT=c.accent;
  NAV_BG=c.navBg;BORDER=c.border;MUTED=c.muted;DISABLED=c.disabled;
};
const ICON_BASE = "https://tkgwdmntglzfeulpgfpw.supabase.co/storage/v1/object/public/app-icons/";
const CATEGORIES = ["Regeneration", "Balance", "Kräftigung", "Koordination", "Mobilisation"];
const TARGET_REGIONS = ["Ganzer Körper", "Hinterhand", "Vorderhand", "Rumpf", "Vorderpfoten", "Rücken"];
const EMPTY_PATIENT = { name: "", breed: "", age: "", birth_date: "", owner: "", condition: "", avatar: "🐕", ownerEmail: "", ownerPassword: "", owner_lang: "de", survey_type: "mobility" };
const EMPTY_SHEET = { title:"", title_en:"", title_es:"", key_points:["","",""], content:"", content_en:"", content_es:"", image_url:"", image_focus:null, is_global:false, reviewed_at:null };
const EMPTY_TEMPLATE = { title: "", categories: [], target_regions: [], difficulty: "Leicht", description: "", instructions: [""], image_url: "", video_url: "" };
const getDifficultyColor=()=>({"Leicht":BRAND,"Mittel":MID,"Schwer":"#C0392B"});
let difficultyColor=getDifficultyColor();

// ── PatientCard OUTSIDE App to allow useState and avoid IIFE ──
const PatientCard = ({ p, userEmail, info, patExs, onPrint, onMail, onEdit, onDelete, onHistory, onBefund, missBefund, hasDraft, missEdu, onEdu }) => {
  const [open, setOpen] = useState(false);
  return (
    <div className="card" style={{padding:"13px 14px 12px"}}>
      {/* Zeile 1: Avatar + Name + Buttons */}
      {/* Passt der Name nicht neben die Knöpfe, stehen sie eine Zeile tiefer (seit 112) */}
      <div style={{display:"flex",flexWrap:"wrap",gap:"6px 10px",alignItems:"center"}}>
        <div style={{width:38,height:38,borderRadius:10,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",fontSize:20,flexShrink:0}}>{p.avatar||"🐕"}</div>
        <div style={{flex:"1 0 auto",maxWidth:"calc(100% - 48px)"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#102828",overflowWrap:"anywhere"}}>{p.name}</div>
        </div>
        <div style={{display:"flex",gap:4,flexShrink:0,marginLeft:"auto"}}>
          {info.count>0&&<button className="iBtn" title="Verlauf anzeigen" onClick={onHistory} style={{background:LIGHT}}><Icon name="chart" size={13} color={DARK}/></button>}
          <button className="iBtn" title="Befundung" aria-label="Befundung" onClick={onBefund} style={{background:"#F6E6E2"}}><Icon name="paw" size={13} color="#A8401A"/></button>
          <button className="iBtn" title="Übungsplan drucken" onClick={onPrint} style={{background:"#E8F5E9"}}><Icon name="print" size={13} color="#2E7D32"/></button>
          {userEmail&&<button className="iBtn" title="Plan-Info per Mail senden" onClick={onMail} style={{background:"#E3F2FD"}}><Icon name="mail" size={13} color="#1565C0"/></button>}
          <button className="iBtn" onClick={onEdit} style={{background:BRAND+"20"}}><Icon name="edit" size={13} color={MID}/></button>
          <button className="iBtn" onClick={onDelete} style={{background:"#FFE8E8"}}><Icon name="trash" size={13} color="#C0392B"/></button>
        </div>
      </div>
      {/* Zeile 2: Meta + Badges, eingerückt unter Avatar */}
      <div style={{marginTop:5,paddingLeft:48,display:"flex",flexDirection:"column",gap:4}}>
        <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>
          {[p.breed,p.owner,p.condition].filter(Boolean).join(" · ")}
        </div>
        <div style={{display:"flex",gap:5,flexWrap:"wrap",alignItems:"center"}}>
          {userEmail
            ?<span className="tag" style={{background:"#E8F5E9",color:"#2E7D32",display:"inline-flex",alignItems:"center",gap:3}}><Icon name="mail" size={10} color="#2E7D32"/>{userEmail}</span>
            :p.user_id?null:<span className="tag" style={{background:"#FFF3E0",color:"#E65100"}}>Kein Login</span>}
          {info.count>0
            ?<button className="btn" onClick={()=>setOpen(o=>!o)} style={{display:"inline-flex",alignItems:"center",gap:4,background:BRAND+"18",borderRadius:20,padding:"2px 9px",fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MID}}>
                <Icon name="tip" size={10} color={MID}/>{info.count} {info.count===1?"Übung":"Übungen"} · {info.lastDateStr}
                <svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke={MID} strokeWidth="2.5" strokeLinecap="round"><polyline points={open?"18 15 12 9 6 15":"6 9 12 15 18 9"}/></svg>
              </button>
            :<span className="tag" style={{background:"#F5F5F5",color:"#aaa"}}>Keine Übungen</span>}
          {(hasDraft||missBefund)&&<button className="btn" onClick={onBefund} style={{background:hasDraft?"#A8401A":"#F6E6E2",color:hasDraft?"white":"#A8401A",borderRadius:20,padding:"2px 9px",fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700}}>{hasDraft?"Befund nicht gespeichert":"Kein Befund"}</button>}
          {missEdu&&<button className="btn" onClick={onEdu} style={{background:"#FFF3E0",color:"#E65100",borderRadius:20,padding:"2px 9px",fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700}}>Kein Merkblatt</button>}
        </div>
      </div>
      {open&&patExs.length>0&&(
        <div style={{marginTop:10,borderTop:`1px solid ${BORDER}`,paddingTop:10,display:"flex",flexDirection:"column",gap:6}}>
          {patExs.map(ex=>(
            <div key={ex.id} style={{display:"flex",alignItems:"center",gap:8}}>
              <div style={{width:6,height:6,borderRadius:"50%",background:BRAND,flexShrink:0}}/>
              <div style={{flex:1,fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"#102828"}}>{ex.title}</div>
              <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,flexShrink:0}}>{new Date(ex.created_at).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"numeric"})}</div>
            </div>
          ))}
          <button className="btn" onClick={onHistory} style={{alignSelf:"flex-start",display:"inline-flex",alignItems:"center",gap:5,background:LIGHT,borderRadius:20,padding:"4px 11px",fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:DARK,marginTop:2}}>
            <Icon name="chart" size={11} color={DARK}/>Verlauf anzeigen
          </button>
        </div>
      )}
    </div>
  );
};

// ── PatientHistory OUTSIDE App (seit 062): 12-Wochen-Verlauf Adhärenz + Schmerz ──
const PatientHistory = ({ patExs, data, loading }) => {
  if(loading)return <div style={{padding:30,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:13}}>Verlauf wird geladen...</div>;
  if(!data)return null;
  const fmtD=(d)=>`${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
  const monday=(d)=>{const x=new Date(d);const day=x.getDay();x.setDate(x.getDate()+(day===0?-6:1-day));x.setHours(0,0,0,0);return x;};
  const thisMon=monday(new Date());
  const weeks=[];
  for(let i=11;i>=0;i--){
    const start=new Date(thisMon);start.setDate(start.getDate()-7*i);
    const end=new Date(start);end.setDate(end.getDate()+6);
    const endNext=new Date(start);endNext.setDate(endNext.getDate()+7);
    const sStr=fmtD(start),eStr=fmtD(end);
    const active=patExs.filter(ex=>new Date(ex.created_at)<=endNext
      &&(!ex.active_from||ex.active_from<=eStr)
      &&(!ex.active_until||ex.active_until>=sStr));
    const soll=active.reduce((s,ex)=>s+(ex.repeat_count||1),0);
    let ist=0;
    for(const ex of active){
      const n=data.logs.filter(l=>l.exercise_id===ex.id&&l.done&&l.done_date>=sStr&&l.done_date<=eStr).length;
      ist+=Math.min(n,ex.repeat_count||1);
    }
    const fb=data.feedbacks.filter(f=>{const t=new Date(f.created_at);return t>=start&&t<endNext;});
    const pain=fb.length?fb.reduce((s,f)=>s+(f.pain_level||0),0)/fb.length:null;
    weeks.push({start,soll,ist,pct:soll>0?Math.min(100,Math.round(ist/soll*100)):null,pain});
  }
  const withSoll=weeks.filter(w=>w.pct!==null);
  const avgPct=withSoll.length?Math.round(withSoll.reduce((s,w)=>s+w.pct,0)/withSoll.length):null;
  const withPain=weeks.filter(w=>w.pain!==null);
  const avgPain=withPain.length?(withPain.reduce((s,w)=>s+w.pain,0)/withPain.length).toFixed(1).replace(".",","):null;
  // SVG-Geometrie: Schmerz-Lane oben (y 10..46), Balken-Lane (y 56..134)
  const W=348,slot=W/12,barW=18;
  const exTitle=(id)=>patExs.find(e=>e.id===id)?.title||"Übung";
  return(
    <div>
      <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12.5,color:MUTED,marginBottom:10}}>
        Letzte 12 Wochen{avgPct!==null?<> · Ø <b style={{color:DARK}}>{avgPct}%</b> erledigt</>:null}{avgPain!==null?<> · Ø Schmerz <b style={{color:DARK}}>{avgPain}</b></>:null}
      </div>
      <svg viewBox={`0 0 ${W} 152`} style={{width:"100%",height:"auto",display:"block"}}>
        {/* Trennlinie + 100%-Linie */}
        <line x1="0" y1="50" x2={W} y2="50" stroke={BORDER} strokeWidth="1"/>
        <line x1="0" y1="56" x2={W} y2="56" stroke={BORDER} strokeWidth="0.5" strokeDasharray="3 3"/>
        {weeks.map((w,i)=>{
          const cx=i*slot+slot/2;
          const isNow=i===11;
          return(
            <g key={i}>
              {w.pct!==null
                ?<rect x={cx-barW/2} y={134-Math.max(3,w.pct*0.78)} width={barW} height={Math.max(3,w.pct*0.78)} rx="4" fill={BRAND} opacity={isNow?1:0.75}/>
                :<rect x={cx-barW/2} y={131} width={barW} height={3} rx="1.5" fill={DISABLED||BORDER}/>}
              {w.pain!==null&&(
                <circle cx={cx} cy={46-(w.pain-1)/4*34} r="4.5" fill={w.pain>=4?"#C0392B":DARK}/>
              )}
              {(i%4===3||isNow)&&(
                <text x={cx} y="148" textAnchor="middle" fontFamily="'DM Sans',sans-serif" fontSize="9" fill={MUTED}>
                  {isNow?"Jetzt":w.start.toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"})}
                </text>
              )}
            </g>
          );
        })}
      </svg>
      <div style={{display:"flex",gap:14,flexWrap:"wrap",marginTop:8,fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>
        <span style={{display:"inline-flex",alignItems:"center",gap:5}}><span style={{width:10,height:10,borderRadius:3,background:BRAND,display:"inline-block"}}/>Erledigt (% pro Woche)</span>
        <span style={{display:"inline-flex",alignItems:"center",gap:5}}><span style={{width:9,height:9,borderRadius:"50%",background:DARK,display:"inline-block"}}/>Ø Schmerz (1–5)</span>
        <span style={{display:"inline-flex",alignItems:"center",gap:5}}><span style={{width:9,height:9,borderRadius:"50%",background:"#C0392B",display:"inline-block"}}/>Schmerz ab 4</span>
      </div>
      {(data.surveys||[]).length>0&&(()=>{
        const sv=data.surveys;
        const latest=sv[sv.length-1],prev=sv.length>1?sv[sv.length-2]:null;
        const delta=prev?latest.total_score-prev.total_score:null;
        const svW=348,xs=sv.map((_,i)=>sv.length===1?svW/2:14+i*(svW-28)/(sv.length-1));
        const ys=sv.map(x=>12+(x.total_score/52)*42);
        return(
        <div style={{marginTop:16,borderTop:`1px solid ${BORDER}`,paddingTop:12}}>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12.5,fontWeight:700,color:DARK,marginBottom:2}}>Mobilitäts-Check</div>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginBottom:8}}>
            Score 0–52, niedriger = besser · Aktuell <b style={{color:DARK}}>{latest.total_score}</b>
            {delta!==null&&<span style={{color:delta<0?"#2E7D32":delta>0?"#C0392B":MUTED,fontWeight:700}}> ({delta<0?"↓":delta>0?"↑":"±"}{Math.abs(delta)} seit letztem Mal)</span>}
          </div>
          <svg viewBox={`0 0 ${svW} 78`} style={{width:"100%",height:"auto",display:"block"}}>
            <line x1="0" y1="58" x2={svW} y2="58" stroke={BORDER} strokeWidth="0.5"/>
            {sv.length>1&&<polyline points={sv.map((_,i)=>`${xs[i]},${ys[i]}`).join(" ")} fill="none" stroke={BRAND} strokeWidth="2"/>}
            {sv.map((x,i)=>(
              <g key={x.id}>
                <circle cx={xs[i]} cy={ys[i]} r="4.5" fill={DARK}/>
                <text x={xs[i]} y={ys[i]-8} textAnchor="middle" fontFamily="'DM Sans',sans-serif" fontSize="9.5" fontWeight="700" fill={DARK}>{x.total_score}</text>
                {(i===0||i===sv.length-1)&&<text x={xs[i]} y="72" textAnchor="middle" fontFamily="'DM Sans',sans-serif" fontSize="9" fill={MUTED}>{new Date(x.created_at).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"})}</text>}
              </g>
            ))}
          </svg>
        </div>
        );
      })()}
      {data.feedbacks.length>0&&(
        <div style={{marginTop:16,borderTop:`1px solid ${BORDER}`,paddingTop:12}}>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12.5,fontWeight:700,color:DARK,marginBottom:8}}>Letzte Rückmeldungen</div>
          <div style={{display:"flex",flexDirection:"column",gap:8}}>
            {data.feedbacks.slice(0,10).map(f=>(
              <div key={f.id} style={{display:"flex",gap:8,alignItems:"flex-start"}}>
                <span className="tag" style={{background:f.pain_level>=4?"#FFE8E8":LIGHT,color:f.pain_level>=4?"#C0392B":DARK,flexShrink:0,fontWeight:700}}>{f.pain_level}/5</span>
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"#102828"}}>{exTitle(f.exercise_id)}{(f.comment||"")&&<> — <span style={{color:MUTED}}>{f.comment}</span></>}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:10.5,color:MUTED,marginTop:1}}>{new Date(f.created_at).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"numeric"})}</div>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}
      {data.feedbacks.length===0&&withSoll.length===0&&(
        <div style={{padding:"14px 0",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:13}}>Noch keine Daten — sobald der Besitzer Übungen abhakt oder Rückmeldungen gibt, erscheint hier der Verlauf.</div>
      )}
    </div>
  );
};

// ── Video-Upload (seit 063) ──
const VIDEO_BUCKET_PATH = "/storage/v1/object/public/exercise-videos/";
const isDirectVideo = (url) => !!url && (url.includes(VIDEO_BUCKET_PATH) || /\.(mp4|mov|webm)(\?|$)/i.test(url));

// ── Phasen-Logik (seit 064): aktive Zeitfenster pro Übung ──
const todayLocalStr = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`; };
// Lokale Datumshelfer (seit 083): nie toISOString() fuer Kalendertage – das liefert UTC und verschiebt
// Tag/Woche nachts sowie ueber die Zeitumstellung hinweg.
const localDateStr = (d) => `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;
const parseLocalDate = (iso) => new Date(iso+"T12:00:00"); // Mittag: robust gegen Zeitumstellung
const addDaysStr = (iso, n) => { const d = parseLocalDate(iso); d.setDate(d.getDate()+n); return localDateStr(d); };
const mondayStrOf = (date) => { const d = new Date(date); d.setHours(12,0,0,0); const day = d.getDay(); d.setDate(d.getDate()+(day===0?-6:1-day)); return localDateStr(d); };
const exPhase = (ex) => {
  const t = todayLocalStr();
  if (ex.active_from && t < ex.active_from) return "upcoming";
  if (ex.active_until && t > ex.active_until) return "ended";
  return "active";
};
// ── Geburtsdatum statt Alter (seit 091): Alter wird aus birth_date berechnet, altes Freitext-Alter bleibt Fallback ──
const AGE_UNITS = { de:["Jahr","Jahre","Monat","Monate"], en:["year","years","month","months"], es:["año","años","mes","meses"] };
const ageFromBirthDate = (iso, lang="de") => {
  if (!iso) return "";
  const b = parseLocalDate(iso), n = new Date();
  if (isNaN(b) || b > n) return "";
  let months = (n.getFullYear()-b.getFullYear())*12 + (n.getMonth()-b.getMonth());
  if (n.getDate() < b.getDate()) months--;
  const u = AGE_UNITS[lang] || AGE_UNITS.de;
  if (months < 12) return `${months} ${months===1?u[2]:u[3]}`;
  const y = Math.floor(months/12);
  return `${y} ${y===1?u[0]:u[1]}`;
};
const patientAgeLabel = (p, lang="de") => {
  if (p?.birth_date) return ageFromBirthDate(p.birth_date, lang);
  const a = (p?.age||"").trim();
  if (!a) return "";
  return /^\d+([.,]\d+)?$/.test(a) ? `${a} ${(AGE_UNITS[lang]||AGE_UNITS.de)[1]}` : a;
};
const BirthDateField = ({ value, onChange, legacyAge, inp, SL }) => {
  const age = ageFromBirthDate(value);
  return (<div>
    <SL text="Geburtsdatum"/>
    <input type="date" className="date-field" value={value||""} max={todayLocalStr()} onChange={e=>onChange(e.target.value)} style={{...inp,display:"block",minWidth:0,maxWidth:"100%",minHeight:48,WebkitAppearance:"none",appearance:"none"}}/>
    {age
      ? <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginTop:5}}>Alter: {age}</div>
      : (!value && legacyAge ? <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginTop:5}}>Bisher erfasstes Alter: {legacyAge}</div> : null)}
  </div>);
};
const fmtShortDate = (iso) => { const [y,m,d] = iso.split("-"); return `${d}.${m}.`; };

// ── Mobilitäts-Check (seit 066): 13 Fragen, Skala 0–4, Score 0–52 (niedriger = besser) ──
const SURVEY_SCALE = {
  de:["Gar nicht","Leicht","Mäßig","Stark","Sehr stark"],
  en:["Not at all","Mild","Moderate","Severe","Very severe"],
  es:["Nada","Leve","Moderado","Fuerte","Muy fuerte"]
};
const SURVEY_QUESTIONS = {
  de:[
    "Wie steif ist Ihr Hund nach dem Aufstehen aus dem Liegen?",
    "Wie steif oder lahm ist Ihr Hund nach körperlicher Belastung?",
    "Wie stark lahmt Ihr Hund beim normalen Gehen?",
    "Wie stark lahmt Ihr Hund beim Traben oder Rennen?",
    "Wie schwer fällt Ihrem Hund das Aufstehen?",
    "Wie schwer fällt Ihrem Hund das Treppensteigen?",
    "Wie schwer fällt Ihrem Hund das Springen (z.B. ins Auto, aufs Sofa)?",
    "Wie stark ist die Spielfreude Ihres Hundes vermindert?",
    "Wie stark ist die Lust auf Spaziergänge vermindert?",
    "Wie stark mussten Sie Spaziergänge im Vergleich zu früher verkürzen?",
    "Wie stark beeinträchtigt kaltes oder feuchtes Wetter die Beweglichkeit?",
    "Wie erschöpft ist Ihr Hund nach Aktivität?",
    "Wie stark ist Ihr Hund insgesamt im Alltag eingeschränkt?"
  ],
  en:[
    "How stiff is your dog after getting up from lying down?",
    "How stiff or lame is your dog after physical exercise?",
    "How much does your dog limp when walking?",
    "How much does your dog limp when trotting or running?",
    "How difficult is it for your dog to get up?",
    "How difficult is it for your dog to climb stairs?",
    "How difficult is jumping for your dog (e.g. into the car, onto the sofa)?",
    "How much is your dog's willingness to play reduced?",
    "How much is your dog's enthusiasm for walks reduced?",
    "How much have you had to shorten walks compared to before?",
    "How much does cold or damp weather affect your dog's mobility?",
    "How exhausted is your dog after activity?",
    "How limited is your dog overall in everyday life?"
  ],
  es:[
    "¿Qué tan rígido está su perro al levantarse después de estar tumbado?",
    "¿Qué tan rígido o cojo está su perro después del ejercicio físico?",
    "¿Cuánto cojea su perro al caminar?",
    "¿Cuánto cojea su perro al trotar o correr?",
    "¿Cuánto le cuesta a su perro levantarse?",
    "¿Cuánto le cuesta a su perro subir escaleras?",
    "¿Cuánto le cuesta a su perro saltar (p.ej. al coche, al sofá)?",
    "¿Cuánto ha disminuido las ganas de jugar de su perro?",
    "¿Cuánto ha disminuido el entusiasmo por los paseos?",
    "¿Cuánto ha tenido que acortar los paseos en comparación con antes?",
    "¿Cuánto afecta el clima frío o húmedo a la movilidad?",
    "¿Qué tan agotado está su perro después de la actividad?",
    "¿Qué tan limitado está su perro en general en el día a día?"
  ]
};

const VideoUploadField = ({ id, value, uploading, onUpload, onRemove }) => {
  const isOwn = !!value && value.includes(VIDEO_BUCKET_PATH);
  return (
    <div style={{marginTop:8}}>
      {isOwn && (
        <video src={value} controls playsInline preload="metadata" muted style={{width:"100%",borderRadius:10,background:"#102828",height:200,display:"block",marginBottom:8}}/>
      )}
      <div style={{display:"flex",gap:8,alignItems:"center",flexWrap:"wrap"}}>
        <input id={id} type="file" accept="video/mp4,video/quicktime,video/webm" style={{display:"none"}}
          onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)onUpload(f);}}/>
        <label htmlFor={uploading?undefined:id} className="btn" style={{display:"inline-flex",alignItems:"center",gap:6,background:BRAND+"18",borderRadius:10,padding:"9px 14px",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:MID,cursor:uploading?"default":"pointer",opacity:uploading?0.6:1}}>
          <Icon name="play" size={13} color={MID}/>{uploading?"Wird hochgeladen...":(isOwn?"Video ersetzen":"Video hochladen")}
        </label>
        {isOwn && !uploading && (
          <button className="btn" onClick={onRemove} style={{display:"inline-flex",alignItems:"center",gap:6,background:"#FFE8E8",borderRadius:10,padding:"9px 14px",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#C0392B"}}>
            <Icon name="trash" size={13} color="#C0392B"/>Entfernen
          </button>
        )}
      </div>
      <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:5}}>MP4/MOV/WebM, max. 25 MB — vorher als 720p exportieren</div>
    </div>
  );
};

// ── SearchInput OUTSIDE App to prevent focus loss on re-render ──
const SearchInput = ({ value, onChange, placeholder }) => (
  <div style={{ position: "relative", marginBottom: 10 }}>
    <input
      value={value}
      onChange={e => onChange(e.target.value)}
      placeholder={placeholder || "Suchen..."}
      style={{ width: "100%", padding: "11px 14px 11px 36px", borderRadius: 12, border: `1.5px solid ${BORDER}`, fontSize: 16, fontFamily: "'DM Sans',sans-serif", outline: "none", background: "white", color: "#102828", WebkitTextFillColor: "#102828", boxSizing: "border-box" }}
    />
    <svg style={{ position: "absolute", left: 11, top: "50%", transform: "translateY(-50%)" }} width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={MUTED} strokeWidth="2" strokeLinecap="round"><circle cx="11" cy="11" r="8"/><line x1="21" y1="21" x2="16.65" y2="16.65"/></svg>
  </div>
);

// ── PatientPicker (seit 087): Suche mit direkt antippbarer Trefferliste statt Suche + Dropdown ──
const PatientPicker = ({ patients, value, onSelect, filter }) => {
  const [q, setQ] = useState("");
  const meta = (p) => [p.breed, p.owner].filter(Boolean).join(" · ");
  if (value) return (
    <div style={{display:"flex",alignItems:"center",gap:10,background:"white",border:`1.5px solid ${BRAND}`,borderRadius:12,padding:"10px 12px"}}>
      <div style={{width:34,height:34,borderRadius:9,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,flexShrink:0}}>{value.avatar||"🐕"}</div>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,color:"#102828"}}>{value.name}</div>
        {meta(value)&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{meta(value)}</div>}
      </div>
      <button className="btn" onClick={()=>{onSelect(null);setQ("");}} style={{background:LIGHT,borderRadius:9,padding:"9px 12px",fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:700,color:DARK,flexShrink:0}}>Ändern</button>
    </div>
  );
  const s = q.trim().toLowerCase();
  let list = filter ? patients.filter(filter) : patients;
  if (s) list = list.filter(p => (p.name||"").toLowerCase().includes(s) || (p.owner||"").toLowerCase().includes(s) || (p.breed||"").toLowerCase().includes(s));
  // Ohne Suchbegriff die zuletzt angelegten zuerst (seit 089) – neue Patienten bekommen meist gleich etwas zugewiesen.
  // Mit Suchbegriff bleibt die alphabetische Reihenfolge der Treffer.
  if (!s) list = [...list].sort((a, b) => (b.created_at || "").localeCompare(a.created_at || ""));
  const shown = list.slice(0, s ? 12 : 6);
  return (
    <div>
      <SearchInput value={q} onChange={setQ} placeholder="Name, Besitzer oder Rasse..."/>
      {!s&&shown.length>0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".6px",textTransform:"uppercase",margin:"2px 0 6px"}}>Zuletzt angelegt</div>}
      <div style={{display:"flex",flexDirection:"column",gap:6}}>
        {shown.map(p => (
          <button key={p.id} className="btn" onClick={()=>onSelect(p)} style={{display:"flex",alignItems:"center",gap:10,background:"white",borderRadius:12,padding:"10px 12px",textAlign:"left",boxShadow:`0 1px 8px ${BRAND}1A`,minHeight:48}}>
            <div style={{width:30,height:30,borderRadius:8,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",fontSize:16,flexShrink:0}}>{p.avatar||"🐕"}</div>
            <div style={{flex:1,minWidth:0}}>
              <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,fontWeight:600,color:"#102828"}}>{p.name}</div>
              {meta(p)&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{meta(p)}</div>}
            </div>
            <Icon name="chevron" size={14} color={ACCENT}/>
          </button>
        ))}
      </div>
      {list.length>shown.length&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,textAlign:"center",padding:"8px 0 0"}}>{list.length-shown.length} weitere – bitte Suche {s?"verfeinern":"nutzen"}</div>}
      {list.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,textAlign:"center",padding:"10px 0"}}>Keine Patienten gefunden.</div>}
    </div>
  );
};

// ── Bild-Upload (seit 088): wie beim Video, Ablage im Bucket exercise-images ──
const ImageUploadField = ({ id, value, uploading, onUpload }) => (
  <div style={{marginTop:8,display:"flex",gap:10,alignItems:"center",flexWrap:"wrap"}}>
    {value&&<img src={value} alt="" style={{width:56,height:56,borderRadius:10,objectFit:"contain",background:LIGHT,padding:2,flexShrink:0}}/>}
    <input id={id} type="file" accept="image/jpeg,image/png,image/webp" style={{display:"none"}}
      onChange={e=>{const f=e.target.files?.[0];e.target.value="";if(f)onUpload(f);}}/>
    <label htmlFor={uploading?undefined:id} className="btn" style={{display:"inline-flex",alignItems:"center",gap:6,background:BRAND+"18",borderRadius:10,padding:"11px 14px",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:MID,cursor:uploading?"default":"pointer",opacity:uploading?0.6:1}}>
      <Icon name="plus" size={13} color={MID}/>{uploading?"Wird hochgeladen...":(value?"Bild ersetzen":"Bild hochladen")}
    </label>
    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,flexBasis:"100%"}}>JPG, PNG oder WebP – große Fotos werden automatisch verkleinert</div>
  </div>
);

// ── Bild-Fokuspunkt fuer Merkblaetter (seit 095): Antippen legt fest, welcher Bildteil beim Beschneiden sichtbar bleibt ──
const focusPos = (f) => f || "50% 50%";
const ImageFocusPicker = ({ url, value, onChange }) => {
  const [x, y] = focusPos(value).split(" ").map(v => parseFloat(v));
  const pick = (e) => {
    const r = e.currentTarget.getBoundingClientRect();
    const px = Math.round(Math.min(100, Math.max(0, (e.clientX - r.left) / r.width * 100)));
    const py = Math.round(Math.min(100, Math.max(0, (e.clientY - r.top) / r.height * 100)));
    onChange(`${px}% ${py}%`);
  };
  const lbl = {fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginBottom:5};
  return (
    <div style={{marginTop:10,background:LIGHT,borderRadius:12,padding:12}}>
      <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828",marginBottom:3}}>Bildausschnitt</div>
      <div style={{...lbl,marginBottom:8}}>Tippe auf die wichtigste Stelle im Bild, z. B. den Kopf. Sie bleibt beim Zuschneiden immer sichtbar.</div>
      <div style={{display:"flex",justifyContent:"center"}}>
        <div onClick={pick} style={{position:"relative",display:"inline-block",cursor:"crosshair",lineHeight:0}}>
          <img src={url} alt="" draggable={false} style={{maxWidth:"100%",maxHeight:260,borderRadius:8,display:"block",userSelect:"none"}}/>
          <div style={{position:"absolute",left:`${x}%`,top:`${y}%`,width:26,height:26,marginLeft:-13,marginTop:-13,borderRadius:"50%",border:"3px solid white",boxShadow:"0 0 0 2px #102828, 0 2px 6px rgba(0,0,0,.4)",pointerEvents:"none"}}/>
        </div>
      </div>
      <div style={{display:"flex",gap:10,marginTop:12,alignItems:"flex-end"}}>
        <div style={{flex:1,minWidth:0}}>
          <div style={lbl}>Vorschau Besitzer</div>
          <img src={url} alt="" style={{width:"100%",height:110,objectFit:"cover",objectPosition:focusPos(value),borderRadius:8,display:"block"}}/>
        </div>
        <div>
          <div style={lbl}>Liste</div>
          <img src={url} alt="" style={{width:46,height:46,objectFit:"cover",objectPosition:focusPos(value),borderRadius:10,display:"block"}}/>
        </div>
      </div>
    </div>
  );
};

// ── Auffälligkeiten (seit 088): Schmerzmeldungen und Inaktivität auf einen Blick ──
const ALERT_DAYS = 14, ALERT_PAIN = 4;
const AlertsCard = ({ pain, idle, onOpen }) => {
  const total = pain.length + idle.length;
  const [open, setOpen] = useState(false); // standardmaessig eingeklappt (seit 107)
  const row = (key, p, text, strong) => (
    <button key={key} className="btn" onClick={()=>onOpen(p)} style={{display:"flex",alignItems:"center",gap:10,width:"100%",textAlign:"left",padding:"9px 0",borderTop:`1px solid ${LIGHT}`,minHeight:44}}>
      <div style={{width:8,height:8,borderRadius:"50%",background:strong?"#C0392B":"#E0A030",flexShrink:0}}/>
      <div style={{flex:1,minWidth:0}}>
        <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>{p.name}{p.owner?<span style={{fontWeight:400,color:MUTED}}> · {p.owner}</span>:null}</div>
        <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED}}>{text}</div>
      </div>
      <Icon name="chevron" size={13} color={ACCENT}/>
    </button>
  );
  const head = {fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".6px",textTransform:"uppercase",margin:"10px 0 2px"};
  return (
    <div className="card" style={{padding:"12px 14px",marginBottom:12,border:total>0?`1.5px solid ${pain.length?"#E8B4B0":"#EBD3A0"}`:"none"}}>
      <button className="btn" onClick={()=>setOpen(o=>!o)} style={{display:"flex",alignItems:"center",gap:8,width:"100%",textAlign:"left"}}>
        <Icon name="info" size={16} color={total>0?(pain.length?"#C0392B":"#B98A1E"):MUTED}/>
        <div style={{flex:1,fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:DARK}}>Auffälligkeiten</div>
        {total>0
          ?<span className="tag" style={{background:pain.length?"#FFE8E8":"#FBF3E1",color:pain.length?"#C0392B":"#8A6410",fontWeight:700}}>{total}</span>
          :<span style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED}}>keine</span>}
        {total>0&&<Icon name={open?"chevdown":"chevron"} size={13} color={MUTED}/>}
      </button>
      {total>0&&open&&(
        <div>
          {pain.length>0&&<div style={head}>Schmerz ab {ALERT_PAIN} gemeldet (letzte {ALERT_DAYS} Tage)</div>}
          {pain.map(a=>row("p"+a.patient.id,a.patient,`Schmerz ${a.level}/5 am ${a.dateStr} · ${a.exTitle}${a.comment?` — „${a.comment}"`:""}`,true))}
          {idle.length>0&&<div style={head}>Seit {ALERT_DAYS} Tagen nichts abgehakt</div>}
          {idle.map(a=>row("i"+a.patient.id,a.patient,a.lastStr?`zuletzt am ${a.lastStr} · ${a.exCount} aktive Übung${a.exCount!==1?"en":""}`:`in den letzten 15 Wochen nichts abgehakt · ${a.exCount} aktive Übung${a.exCount!==1?"en":""}`,false))}
        </div>
      )}
    </div>
  );
};

// ── Mail-Vorlagen je Sprache (seit 090) ──
// Deutsch bleibt unter dem bisherigen Schlüssel (nie umbenennen); EN/ES liegen unter eigenen Schlüsseln derselben Praxis.
const MAIL_LANGS = [["de","Deutsch"],["en","English"],["es","Español"]];
const mailKey = (l) => l==="de" ? "plan_mail_template" : `plan_mail_template_${l}`;
const EMPTY_MAIL_TEMPLATES = { de:{subject:"",body:""}, en:{subject:"",body:""}, es:{subject:"",body:""} };
// Sprachwahl für die Besitzerin (Bearbeiten/Anlegen eines Tiers)
const OwnerLangField = ({ value, onChange }) => (
  <div>
    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".7px",textTransform:"uppercase",marginBottom:7}}>Sprache der Besitzerin (für Mails)</div>
    <div style={{display:"flex",gap:6}}>
      {MAIL_LANGS.map(([l,label])=>(
        <button key={l} className="mode-btn" onClick={()=>onChange(l)} style={{borderColor:(value||"de")===l?BRAND:BORDER,background:(value||"de")===l?BRAND:"white",color:(value||"de")===l?"#102828":MUTED,minHeight:40}}>{label}</button>
      ))}
    </div>
  </div>
);

// ── Missing (seit 087): sagt unter einem grauen Speichern-Knopf, was noch fehlt ──
const Missing = ({ items }) => {
  const m = (items||[]).filter(Boolean);
  if (!m.length) return null;
  return <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,textAlign:"center"}}>Es fehlt noch: {m.join(", ")}</div>;
};
// Was für ein neues Login noch fehlt (seit 112). optional: Bleibt beides leer, entsteht das Tier ohne Login
const missingLogin = (email, password, optional) =>
  optional && !(email||"").trim() && !password ? [] : [!(email||"").trim() && "Email", (password||"").length < 6 && "Passwort (mind. 6 Zeichen)"].filter(Boolean);

// ── Custom Select with visible arrow ──
const CustomSelect = ({ value, onChange, children, style = {} }) => (
  <div style={{ position: "relative" }}>
    <select
      value={value}
      onChange={onChange}
      style={{
        width: "100%", padding: "12px 40px 12px 14px", borderRadius: 12,
        border: `1.5px solid ${BORDER}`, fontSize: 16, fontFamily: "'DM Sans',sans-serif",
        outline: "none", background: "white", color: "#102828",
        WebkitTextFillColor: "#102828", appearance: "none", cursor: "pointer",
        boxSizing: "border-box", ...style
      }}
    >
      {children}
    </select>
    <div style={{ position: "absolute", right: 12, top: "50%", transform: "translateY(-50%)", pointerEvents: "none", width: 28, height: 28, borderRadius: 8, background: BRAND + "20", display: "flex", alignItems: "center", justifyContent: "center" }}>
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke={BRAND} strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9"/></svg>
    </div>
  </div>
);

const Icon = ({ name, size = 20, color = BRAND }) => {
  const s = { width: size, height: size };
  const icons = {
    home: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M3 9l9-7 9 7v11a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z"/><polyline points="9 22 9 12 15 12 15 22"/></svg>,
    practice: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M22 12h-4l-3 9L9 3l-3 9H2"/></svg>,
    info: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="8" x2="12" y2="12"/><line x1="12" y1="16" x2="12.01" y2="16"/></svg>,
    trash: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="3 6 5 6 21 6"/><path d="M19 6l-1 14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2L5 6"/><path d="M10 11v6M14 11v6M9 6V4a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg>,
    edit: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M11 4H4a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h14a2 2 0 0 0 2-2v-7"/><path d="M18.5 2.5a2.121 2.121 0 0 1 3 3L12 15l-4 1 1-4 9.5-9.5z"/></svg>,
    plus: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>,
    assign: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z"/><polyline points="14 2 14 8 20 8"/><line x1="16" y1="13" x2="8" y2="13"/><line x1="16" y1="17" x2="8" y2="17"/></svg>,
    check: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>,
    close: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>,
    play: <svg {...s} viewBox="0 0 24 24" fill={color} stroke="none"><polygon points="5 3 19 12 5 21 5 3"/></svg>,
    clock: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><circle cx="12" cy="12" r="10"/><polyline points="12 6 12 12 16 14"/></svg>,
    lang: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg>,
    chevdown: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"><polyline points="6 9 12 15 18 9"/></svg>,
    chevron: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2.5" strokeLinecap="round"><polyline points="9 18 15 12 9 6"/></svg>,
    paw: <svg {...s} viewBox="0 0 24 24" fill={color}><circle cx="5.5" cy="6.5" r="2"/><circle cx="12" cy="4.5" r="2"/><circle cx="18.5" cy="6.5" r="2"/><circle cx="3.5" cy="12.5" r="1.5"/><path d="M12 8c-3.5 0-7 3-7 6.5 0 2.5 2 4.5 4.5 4.5h5c2.5 0 4.5-2 4.5-4.5C19 11 15.5 8 12 8z"/></svg>,
    tip: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 18h6M10 22h4M12 2a7 7 0 0 1 7 7c0 2.4-1.2 4.5-3 5.7V17a1 1 0 0 1-1 1H9a1 1 0 0 1-1-1v-2.3A7 7 0 0 1 12 2z"/></svg>,
    rest: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M12 22C6.5 22 2 17.5 2 12S6.5 2 12 2s10 4.5 10 10-4.5 10-10 10z"/><path d="M12 6v6l4 2"/></svg>,
    filter: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="22 3 2 3 10 12.46 10 19 14 21 14 12.46 22 3"/></svg>,
    target: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><circle cx="12" cy="12" r="6"/><circle cx="12" cy="12" r="2"/></svg>,
    logout: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M9 21H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2h4"/><polyline points="16 17 21 12 16 7"/><line x1="21" y1="12" x2="9" y2="12"/></svg>,
    user: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
    mail: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg>,
    lock: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="3" y="11" width="18" height="11" rx="2" ry="2"/><path d="M7 11V7a5 5 0 0 1 10 0v4"/></svg>,
    repeat: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polyline points="17 1 21 5 17 9"/><path d="M3 11V9a4 4 0 0 1 4-4h14"/><polyline points="7 23 3 19 7 15"/><path d="M21 13v2a4 4 0 0 1-4 4H3"/></svg>,
    bell: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9"/><path d="M13.73 21a2 2 0 0 1-3.46 0"/></svg>,
    belloff: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M13.73 21a2 2 0 0 1-3.46 0"/><path d="M18.63 13A17.89 17.89 0 0 1 18 8"/><path d="M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14"/><path d="M18 8a6 6 0 0 0-9.33-5"/><line x1="1" y1="1" x2="23" y2="23"/></svg>,
    profile: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d="M20 21v-2a4 4 0 0 0-4-4H8a4 4 0 0 0-4 4v2"/><circle cx="12" cy="7" r="4"/></svg>,
    print: <svg {...s} viewBox='0 0 24 24' fill='none' stroke={color} strokeWidth='2' strokeLinecap='round' strokeLinejoin='round'><polyline points='6 9 6 2 18 2 18 9'/><path d='M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2'/><rect x='6' y='14' width='12' height='8'/></svg>,
    chart: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round"><line x1="5" y1="20" x2="5" y2="12"/><line x1="12" y1="20" x2="12" y2="6"/><line x1="19" y1="20" x2="19" y2="15"/><line x1="3" y1="20" x2="21" y2="20"/></svg>,
    star: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><polygon points="12 2 15.09 8.26 22 9.27 17 14.14 18.18 21.02 12 17.77 5.82 21.02 7 14.14 2 9.27 8.91 8.26 12 2"/></svg>,
    copy: <svg {...s} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><rect x="9" y="9" width="13" height="13" rx="2"/><path d="M5 15H4a2 2 0 0 1-2-2V4a2 2 0 0 1 2-2h9a2 2 0 0 1 2 2v1"/></svg>,
  };
  return icons[name] || null;
};

const T = {
  de: { saysThanks:(n)=>`${n} sagt Danke!`, calAgo:"vor 15 Wochen", calToday:"heute", calLegendDone:"Woche geschafft", calLegendCurrent:"diese Woche", logoutTitle:"Abmelden?", logoutText:"Du brauchst danach wieder deine Email und dein Passwort.", logoutConfirm:"Abmelden", logoutError:"Abmelden hat nicht geklappt: keine Verbindung zum Server. Bitte prüfe dein Internet und versuche es erneut.", keyPointsTitle:"Das Wichtigste", fbIntro:"Dein Feedback hilft dabei die App weiterzuentwickeln. Was funktioniert gut, was könnte besser sein?", fbPlaceholder:"Dein Feedback...", fbSend:"Feedback senden", delWarnTitle:"Achtung – diese Aktion ist unwiderruflich", delWarnText:"Dein Konto und alle damit verbundenen Daten werden dauerhaft gelöscht. Deine Therapiedaten bleiben bei deiner Therapeutin erhalten.", delWord:"LÖSCHEN", delConfirmLabel:(w)=>`Zur Bestätigung "${w}" eingeben`, delBusy:"Wird gelöscht...", delButton:"Konto unwiderruflich löschen", delError:(m)=>`Dein Konto kann nicht automatisch gelöscht werden. Bitte kontaktiere deine Therapeutin unter ${m} zur manuellen Löschung.`, pushIosFirst:"Bitte füge die App zuerst zum Home-Bildschirm hinzu (Safari → Teilen → Zum Home-Bildschirm). Danach öffne die App über das Home-Bildschirm-Icon und aktiviere die Erinnerungen erneut.", pushUnsupported:"Dein Browser unterstützt keine Push-Benachrichtigungen. Bitte nutze Safari auf iOS 16.4+ oder Chrome auf Android.", pushNotAllowed:"Benachrichtigungen wurden nicht erlaubt. Bitte erlaube sie und versuche es erneut.", pushEnableError:"Fehler beim Aktivieren: ", pwChanged:"Passwort geändert", appSub:"Tierphysiotherapie & Osteopathie", loadErrorTitle:"Verbindung gestört", loadErrorText:"Die App kann gerade keine Verbindung zur Praxis herstellen. Deine Daten sind sicher — bitte versuche es in ein paar Minuten erneut.", loadErrorRetry:"Erneut versuchen", saveErrorToast:"Das konnte nicht gespeichert werden. Bitte erneut versuchen.", loadPartial:"Einige Daten konnten nicht geladen werden.", loadStale:"Die Daten konnten nicht aktualisiert werden. Du siehst den letzten Stand.", notLoaded:"Konnte nicht geladen werden.", ticksMissing:"Die Haken sind noch nicht geladen. Bitte tippe oben auf „Erneut versuchen“.", previewTitle:(n)=>`Für ${n} speichern?`, previewTick:(n)=>`Du bist in der Vorschau. Die Änderung an den Haken wird wirklich bei ${n} gespeichert und erscheint im Verlauf.`, previewFeedback:(n)=>`Du bist in der Vorschau. Diese Rückmeldung wird wirklich bei ${n} gespeichert und erscheint im Verlauf.`, previewSurvey:(n)=>`Du bist in der Vorschau. Dieser Check-up wird wirklich bei ${n} gespeichert und erscheint im Verlauf.`, previewYes:"Ja, speichern", navOwner:"Home", navTherapist:"Praxis", navInfo:"Info", navProfile:"Profil", navAdmin:"Admin", progress:"Heutiger Fortschritt", exercisesDone:"Übungen abgeschlossen", allDone:(n)=>`Alle Übungen erledigt! ${n} sagt Danke!`, noPatient:"Noch kein Patient angelegt", noExercises:"Noch keine Übungen zugewiesen.", noFilterMatch:"Keine Übung passt zum Filter.", all:"Alle", selectPatient:"Patient auswählen...", noPatientSelected:"Bitte einen Patienten auswählen.", homeExercises:(n)=>`Heimübungen (${n})`, noExercisesYet:"Noch keine Übungen.", step:"Schritt für Schritt", description:"Beschreibung", watchVideo:"Video ansehen", phaseFrom:(d)=>`ab ${d}`, phaseEnded:"Phase beendet", surveyCardTitle:(n)=>`Kurzer Check-up für ${n}`, surveyCardText:"13 kurze Fragen zur Beweglichkeit — ca. 3 Minuten. Hilft deiner Praxis, den Verlauf objektiv zu beurteilen.", surveyStart:"Jetzt ausfüllen", surveyTitle:"Mobilitäts-Check", surveyIntro:"Denke an die letzten 2 Wochen. 0 = gar nicht, 4 = sehr stark.", surveySubmit:"Absenden", surveyThanks:"Danke! Check-up gespeichert.", surveyProgress:(a,b)=>`${a} von ${b} beantwortet`, surveyPrevAnswer:(v,lab)=>`Beim letzten Mal: ${v} – ${lab}`, surveyPrevIntro:(d)=>`Dein letzter Check-up war am ${d}. Deine vorherigen Antworten siehst du zum Vergleich unter jeder Frage.`, markDone:"Erledigt!", markUndone:"Zurücksetzen", saving:"Wird gespeichert...", assignBtn:"Übung zuweisen", freq:"Dauer (Text)", freqPh:"z.B. täglich morgens", step1:"1. Patient", step2:"2. Übung auswählen", step3:"3. Dauer", step4:"4. Häufigkeit pro Woche", noCategoryEx:"Keine Übungen in dieser Kategorie.", cancel:"Abbrechen", delete:"Löschen", remove:"Entfernen", filterCategory:"Kategorie", filterRegion:"Zielregion", langLabel:"Sprache", tipsTitle:"Tipps & Wissen", tipsSub:"Wichtige Hinweise für das Training", tabTips:"Tipps", tabPause:"Pausen", tabKnowledge:"Wissen", knowledgeHeading:(n)=>`Wissenswertes für ${n}`, tabVerlauf:"Verlauf", verlaufHeading:(n)=>`${n}s Verlauf`, verlaufWeeksLabel:"Letzte 8 Wochen", verlaufSummary:(p)=>`In den letzten 8 Wochen wurden ${p}% der Übungen erledigt.`, verlaufNoData:"Hier erscheint der Verlauf, sobald die ersten Übungen abgehakt wurden.", tapWeekHint:"Woche antippen für Details", weekDetailCurrent:"Diese Woche im Detail", weekDetailFor:(d)=>`Woche vom ${d}`, pauseHero:"Pause ist Training!", pauseHeroText:"Pause ist der Zeitraum, in dem die eigentliche Leistungssteigerung stattfindet. Ohne ausreichende Pausen droht Überlastung statt Fortschritt.",
    plans:"Behandlungspläne", noPlans:"Noch keine Behandlungspläne erstellt.", noTemplates:"Noch keine Übungsvorlagen erstellt.", newExercise:"Neue Übung erstellen", editExercise:"Übung bearbeiten", addExercise:"Übung hinzufügen", printPlan:"Übungsplan drucken", searchPatient:"Patient suchen & auswählen", unknownExercise:"Unbekannte Übung", reminderActive:"Täglich aktiv — nur bei offenen Übungen", reminderInactive:"Erinnert dich täglich an deine Übungen", deleteAccount:"Konto löschen", deleteAccountConfirm:"Konto unwiderruflich löschen", deleting:"Wird gelöscht...", deleteWord:"LÖSCHEN", pwSecurityHint:"Aus Sicherheitsgründen bitte ein eigenes Passwort vergeben.", changePw:"Bitte Passwort ändern", feedbackPlaceholder:"Dein Feedback...", feedbackTitle:"Feedback geben", feedbackSub:"Dein Feedback hilft dabei die App weiterzuentwickeln.", feedbackSend:"Feedback senden", deleteAccountWarningTitle:"Achtung – diese Aktion ist unwiderruflich", deleteAccountWarningText:"Dein Konto und alle damit verbundenen Daten werden dauerhaft gelöscht. Deine Therapiedaten bleiben bei deiner Therapeutin erhalten.", deleteConfirmLabel:(word)=>`Zur Bestätigung "${word}" eingeben`,
    alertPwMin:"Passwort muss mindestens 6 Zeichen haben.", alertAddHomescreen:"Bitte füge die App zuerst zum Home-Bildschirm hinzu (Safari → Teilen → Zum Home-Bildschirm). Danach öffne die App über das Home-Bildschirm-Icon und aktiviere die Erinnerungen erneut.", alertNoPush:"Dein Browser unterstützt keine Push-Benachrichtigungen. Bitte nutze Safari auf iOS 16.4+ oder Chrome auf Android.", alertPushBlocked:"Benachrichtigungen sind blockiert. Bitte erlaube sie in den Geräte-Einstellungen (Android: Apps → FitFunDog → Benachrichtigungen | iPhone: Einstellungen → Mitteilungen → FitFunDog).", alertDeleteFail:"Dein Konto kann nicht automatisch gelöscht werden. Bitte kontaktiere deine Therapeutin unter info@fit-fun-dog.de zur manuellen Löschung.",
    noAccount:"Kein Konto? Bitte wende dich an deine Therapeutin.", forgotPw:"Passwort vergessen?", resetSent:"Reset-Email gesendet – bitte Postfach prüfen.", adminTitle:"Admin", adminSub:"Einstellungen & App-Verwaltung", legalTitle:"Rechtliches", feedbackAppTitle:"Feedback zur App", feedbackAppSub:"Direkt an die Entwicklerin senden.",
    thisWeek:"Diese Woche", ofExercises:(n)=>`von ${n} Übungen`, allDoneShort:"Alle erledigt!", streakLabel:"Wochen-Streak", streakDay:"Woche in Folge", streakDays:"Wochen in Folge", streakNone:"Noch kein Streak", last28:"Letzte 16 Wochen", thisWeekShort:"diese Woche",
    reportSymptom:"Befund melden", reminders:"Erinnerungen", reminderTime:"Erinnerungszeit", reminderHint:"Die Erinnerung wird nur gesendet wenn noch Übungen offen sind.", reminderEnable:"Erinnerungen aktivieren", reminderDisable:"Erinnerungen deaktivieren", newsTitle:"Neuigkeiten", newsEmpty:"Noch keine Neuigkeiten.", newsPushActive:"Du wirst benachrichtigt, wenn es Neuigkeiten gibt.", newsPushInactive:"Keine Benachrichtigung bei Neuigkeiten.", newsPushEnable:"Benachrichtigung aktivieren", newsPushDisable:"Benachrichtigung deaktivieren", newsPromptTitle:"Neuigkeiten nicht verpassen?", newsPromptText:"Lass dich benachrichtigen, wenn es Neuigkeiten aus der Praxis gibt, z. B. Urlaub oder geänderte Zeiten.", newsPromptYes:"Ja, aktivieren", newsPromptLater:"Später", oclock:"Uhr",
    iosNotInstalled:"Noch nicht als App installiert", iosInstallHint:"Für Erinnerungen muss die App auf dem Home-Bildschirm installiert sein.", iosInstallStep:"Safari → Teilen-Symbol → Zum Home-Bildschirm", iosInstallAfter:"Danach die App über das Icon öffnen und hier Erinnerungen aktivieren.",
    greetMorning:"Guten Morgen", greetDay:"Guten Tag", greetEvening:"Guten Abend",
    privacyLink:"Datenschutz", imprintLink:"Impressum", adminPreviewHint:"Vorschau — so sehen Ihre Kunden die App", bookAppointment:"Termin buchen",
    painLevel:"Schmerzlevel", commentOptional:"Kommentar (optional)", saveFinding:"Befund speichern", save:"Speichern", newPasswordPh:"Neues Passwort...",
    painLabels:["","Kein Schmerz","Leicht","Mittel","Stark","Sehr stark"],
    categories:["Regeneration","Balance","Kräftigung","Koordination","Mobilisation"],
    targetRegions:["Ganzer Körper","Hinterhand","Vorderhand","Rumpf","Vorderpfoten","Rücken"],
    difficulties:["Leicht","Mittel","Schwer"] },
  en: { saysThanks:(n)=>`${n} says thank you!`, calAgo:"15 weeks ago", calToday:"today", calLegendDone:"week completed", calLegendCurrent:"this week", logoutTitle:"Log out?", logoutText:"You will need your email and password to log in again.", logoutConfirm:"Log out", logoutError:"Could not log out: no connection to the server. Please check your internet and try again.", keyPointsTitle:"Key points", fbIntro:"Your feedback helps to improve the app. What works well, what could be better?", fbPlaceholder:"Your feedback...", fbSend:"Send feedback", delWarnTitle:"Warning – this cannot be undone", delWarnText:"Your account and all data linked to it will be permanently deleted. Your therapy records remain with your therapist.", delWord:"DELETE", delConfirmLabel:(w)=>`Type "${w}" to confirm`, delBusy:"Deleting...", delButton:"Delete account permanently", delError:(m)=>`Your account cannot be deleted automatically. Please contact your therapist at ${m} to have it deleted manually.`, pushIosFirst:"Please add the app to your home screen first (Safari → Share → Add to Home Screen). Then open the app from the home screen icon and enable reminders again.", pushUnsupported:"Your browser does not support push notifications. Please use Safari on iOS 16.4+ or Chrome on Android.", pushNotAllowed:"Notifications were not allowed. Please allow them and try again.", pushEnableError:"Could not enable reminders: ", pwChanged:"Password changed", appSub:"Animal Physiotherapy & Osteopathy", loadErrorTitle:"Connection problem", loadErrorText:"The app can't connect to the practice right now. Your data is safe — please try again in a few minutes.", loadErrorRetry:"Try again", saveErrorToast:"That could not be saved. Please try again.", loadPartial:"Some data could not be loaded.", loadStale:"The data could not be refreshed. You are seeing the last version.", notLoaded:"Could not be loaded.", ticksMissing:"The ticks have not been loaded yet. Please tap “Try again” at the top.", previewTitle:(n)=>`Save for ${n}?`, previewTick:(n)=>`You are in the preview. This change to the ticks will really be saved for ${n} and will appear in the history.`, previewFeedback:(n)=>`You are in the preview. This report will really be saved for ${n} and will appear in the history.`, previewSurvey:(n)=>`You are in the preview. This check-up will really be saved for ${n} and will appear in the history.`, previewYes:"Yes, save", navOwner:"Home", navTherapist:"Practice", navInfo:"Info", navProfile:"Profile", navAdmin:"Admin", progress:"Today's Progress", exercisesDone:"exercises completed", allDone:(n)=>`All done! ${n} says Thank you!`, noPatient:"No patient added yet", noExercises:"No exercises assigned yet.", noFilterMatch:"No exercise matches the filter.", all:"All", selectPatient:"Select patient...", noPatientSelected:"Please select a patient.", homeExercises:(n)=>`Home exercises (${n})`, noExercisesYet:"No exercises yet.", step:"Step by Step", description:"Description", watchVideo:"Watch video", phaseFrom:(d)=>`from ${d}`, phaseEnded:"Phase ended", surveyCardTitle:(n)=>`Quick check-up for ${n}`, surveyCardText:"13 short questions about mobility — approx. 3 minutes. Helps your practice track progress objectively.", surveyStart:"Start now", surveyTitle:"Mobility Check", surveyIntro:"Think about the last 2 weeks. 0 = not at all, 4 = very severe.", surveySubmit:"Submit", surveyThanks:"Thanks! Check-up saved.", surveyProgress:(a,b)=>`${a} of ${b} answered`, surveyPrevAnswer:(v,lab)=>`Last time: ${v} – ${lab}`, surveyPrevIntro:(d)=>`Your last check-up was on ${d}. Your previous answers are shown under each question for comparison.`, markDone:"Done!", markUndone:"Reset", saving:"Saving...", assignBtn:"Assign Exercise", freq:"Duration (text)", freqPh:"e.g. daily in the morning", step1:"1. Patient", step2:"2. Select exercise", step3:"3. Duration", step4:"4. Frequency per week", noCategoryEx:"No exercises in this category.", cancel:"Cancel", delete:"Delete", remove:"Remove", filterCategory:"Category", filterRegion:"Target Region", langLabel:"Language", tipsTitle:"Tips & Knowledge", tipsSub:"Important notes for training", tabTips:"Tips", tabPause:"Rest", tabKnowledge:"Knowledge", knowledgeHeading:(n)=>`Worth knowing for ${n}`, tabVerlauf:"History", verlaufHeading:(n)=>`${n}'s History`, verlaufWeeksLabel:"Last 8 weeks", verlaufSummary:(p)=>`${p}% of exercises were completed over the last 8 weeks.`, verlaufNoData:"History will appear here once the first exercises are checked off.", tapWeekHint:"Tap a week for details", weekDetailCurrent:"This week in detail", weekDetailFor:(d)=>`Week of ${d}`, pauseHero:"Rest is Training!", pauseHeroText:"Rest is the period where actual performance improvement happens. Without sufficient rest, overtraining replaces progress.",
    plans:"Treatment Plans", noPlans:"No treatment plans created yet.", noTemplates:"No exercise templates created yet.", newExercise:"New exercise", editExercise:"Edit exercise", addExercise:"Add exercise", printPlan:"Print plan", searchPatient:"Search & select patient", unknownExercise:"Unknown exercise", reminderActive:"Active daily — only when exercises are open", reminderInactive:"Reminds you daily of your exercises", deleteAccount:"Delete account", deleteAccountConfirm:"Permanently delete account", deleting:"Deleting...", deleteWord:"DELETE", pwSecurityHint:"For security reasons please set your own password.", changePw:"Please change password", feedbackPlaceholder:"Your feedback...", feedbackTitle:"Give feedback", feedbackSub:"Your feedback helps improve the app.", feedbackSend:"Send feedback", deleteAccountWarningTitle:"Warning – this action is irreversible", deleteAccountWarningText:"Your account and all associated data will be permanently deleted. Your therapy data will remain with your therapist.", deleteConfirmLabel:(word)=>`Type "${word}" to confirm`,
    alertPwMin:"Password must be at least 6 characters.", alertAddHomescreen:"Please add the app to your home screen first (Safari → Share → Add to Home Screen). Then open the app via the home screen icon and activate reminders again.", alertNoPush:"Your browser does not support push notifications. Please use Safari on iOS 16.4+ or Chrome on Android.", alertPushBlocked:"Notifications are blocked. Please allow them in your device settings (Android: Apps → FitFunDog → Notifications | iPhone: Settings → Notifications → FitFunDog).", alertDeleteFail:"Your account cannot be deleted automatically. Please contact your therapist at info@fit-fun-dog.de for manual deletion.",
    noAccount:"No account? Please contact your therapist.", forgotPw:"Forgot password?", resetSent:"Reset email sent – please check your inbox.", adminTitle:"Admin", adminSub:"Settings & App management", legalTitle:"Legal", feedbackAppTitle:"App feedback", feedbackAppSub:"Send directly to the developer.",
    thisWeek:"This Week", ofExercises:(n)=>`of ${n} exercises`, allDoneShort:"All done!", streakLabel:"Weekly Streak", streakDay:"week in a row", streakDays:"weeks in a row", streakNone:"No streak yet", last28:"Last 16 weeks", thisWeekShort:"this week",
    reportSymptom:"Report symptom", reminders:"Reminders", reminderTime:"Reminder time", reminderHint:"The reminder is only sent if exercises are still open.", reminderEnable:"Enable reminders", reminderDisable:"Disable reminders", newsTitle:"News", newsEmpty:"No news yet.", newsPushActive:"You will be notified when there is news.", newsPushInactive:"No notification for news.", newsPushEnable:"Enable notifications", newsPushDisable:"Disable notifications", newsPromptTitle:"Don't miss any news?", newsPromptText:"Get notified when there is news from the practice, e.g. holidays or changed hours.", newsPromptYes:"Yes, enable", newsPromptLater:"Later", oclock:"",
    iosNotInstalled:"Not installed as app yet", iosInstallHint:"For reminders the app must be installed on the home screen.", iosInstallStep:"Safari → Share → Add to Home Screen", iosInstallAfter:"Then open the app via the icon and enable reminders here.",
    greetMorning:"Good morning", greetDay:"Good afternoon", greetEvening:"Good evening",
    privacyLink:"Privacy", imprintLink:"Imprint", adminPreviewHint:"Preview — this is how your clients see the app", bookAppointment:"Book appointment",
    painLevel:"Pain level", commentOptional:"Comment (optional)", saveFinding:"Save report", save:"Save", newPasswordPh:"New password...",
    painLabels:["","No pain","Mild","Moderate","Severe","Very severe"],
    categories:["Regeneration","Balance","Strengthening","Coordination","Mobilisation"],
    targetRegions:["Whole body","Hindquarters","Forequarters","Core","Front paws","Back"],
    difficulties:["Easy","Medium","Hard"] },
  es: { saysThanks:(n)=>`¡${n} te da las gracias!`, calAgo:"hace 15 semanas", calToday:"hoy", calLegendDone:"semana completada", calLegendCurrent:"esta semana", logoutTitle:"¿Cerrar sesión?", logoutText:"Después necesitarás de nuevo tu email y tu contraseña.", logoutConfirm:"Cerrar sesión", logoutError:"No se pudo cerrar la sesión: no hay conexión con el servidor. Comprueba tu internet e inténtalo de nuevo.", keyPointsTitle:"Lo más importante", fbIntro:"Tu opinión ayuda a mejorar la app. ¿Qué funciona bien y qué podría ser mejor?", fbPlaceholder:"Tu opinión...", fbSend:"Enviar opinión", delWarnTitle:"Atención: esta acción no se puede deshacer", delWarnText:"Tu cuenta y todos los datos vinculados se eliminarán de forma permanente. Los datos de la terapia se conservan en tu clínica.", delWord:"BORRAR", delConfirmLabel:(w)=>`Escribe "${w}" para confirmar`, delBusy:"Eliminando...", delButton:"Eliminar cuenta definitivamente", delError:(m)=>`Tu cuenta no se puede eliminar automáticamente. Ponte en contacto con tu terapeuta en ${m} para eliminarla manualmente.`, pushIosFirst:"Primero añade la app a la pantalla de inicio (Safari → Compartir → Añadir a pantalla de inicio). Después abre la app desde ese icono y vuelve a activar los recordatorios.", pushUnsupported:"Tu navegador no admite notificaciones push. Usa Safari en iOS 16.4+ o Chrome en Android.", pushNotAllowed:"No se permitieron las notificaciones. Permítelas e inténtalo de nuevo.", pushEnableError:"No se pudieron activar: ", pwChanged:"Contraseña cambiada", appSub:"Fisioterapia & Osteopatía Animal", loadErrorTitle:"Problema de conexión", loadErrorText:"La app no puede conectarse con la clínica en este momento. Tus datos están seguros — inténtalo de nuevo en unos minutos.", loadErrorRetry:"Reintentar", saveErrorToast:"No se pudo guardar. Inténtalo de nuevo.", loadPartial:"Algunos datos no se pudieron cargar.", loadStale:"No se pudieron actualizar los datos. Estás viendo la última versión.", notLoaded:"No se pudo cargar.", ticksMissing:"Las marcas aún no se han cargado. Toca «Reintentar» arriba.", previewTitle:(n)=>`¿Guardar para ${n}?`, previewTick:(n)=>`Estás en la vista previa. El cambio en las marcas se guardará de verdad para ${n} y aparecerá en el historial.`, previewFeedback:(n)=>`Estás en la vista previa. Este aviso se guardará de verdad para ${n} y aparecerá en el historial.`, previewSurvey:(n)=>`Estás en la vista previa. Este chequeo se guardará de verdad para ${n} y aparecerá en el historial.`, previewYes:"Sí, guardar", navOwner:"Home", navTherapist:"Clínica", navInfo:"Info", navProfile:"Perfil", navAdmin:"Admin", progress:"Progreso de hoy", exercisesDone:"ejercicios completados", allDone:(n)=>`¡Todo listo! ${n} dice ¡Gracias!`, noPatient:"Aún no hay paciente", noExercises:"Aún no hay ejercicios.", noFilterMatch:"Ningún ejercicio coincide con el filtro.", all:"Todos", selectPatient:"Seleccionar paciente...", noPatientSelected:"Por favor selecciona un paciente.", homeExercises:(n)=>`Ejercicios en casa (${n})`, noExercisesYet:"Aún no hay ejercicios.", step:"Paso a Paso", description:"Descripción", watchVideo:"Ver video", phaseFrom:(d)=>`desde ${d}`, phaseEnded:"Fase finalizada", surveyCardTitle:(n)=>`Chequeo rápido para ${n}`, surveyCardText:"13 preguntas breves sobre movilidad — aprox. 3 minutos. Ayuda a tu clínica a evaluar el progreso objetivamente.", surveyStart:"Empezar", surveyTitle:"Chequeo de movilidad", surveyIntro:"Piensa en las últimas 2 semanas. 0 = nada, 4 = muy fuerte.", surveySubmit:"Enviar", surveyThanks:"¡Gracias! Chequeo guardado.", surveyProgress:(a,b)=>`${a} de ${b} respondidas`, surveyPrevAnswer:(v,lab)=>`La última vez: ${v} – ${lab}`, surveyPrevIntro:(d)=>`Tu último chequeo fue el ${d}. Tus respuestas anteriores se muestran bajo cada pregunta para comparar.`, markDone:"¡Hecho!", markUndone:"Resetear", saving:"Guardando...", assignBtn:"Asignar ejercicio", freq:"Duración (texto)", freqPh:"ej. diario por la mañana", step1:"1. Paciente", step2:"2. Seleccionar ejercicio", step3:"3. Duración", step4:"4. Frecuencia por semana", noCategoryEx:"No hay ejercicios en esta categoría.", cancel:"Cancelar", delete:"Eliminar", remove:"Quitar", filterCategory:"Categoría", filterRegion:"Región", langLabel:"Idioma", tipsTitle:"Consejos", tipsSub:"Notas importantes para el entrenamiento", tabTips:"Consejos", tabPause:"Descanso", tabKnowledge:"Saber", knowledgeHeading:(n)=>`Información para ${n}`, tabVerlauf:"Historial", verlaufHeading:(n)=>`Historial de ${n}`, verlaufWeeksLabel:"Últimas 8 semanas", verlaufSummary:(p)=>`En las últimas 8 semanas se completó el ${p}% de los ejercicios.`, verlaufNoData:"El historial aparecerá aquí en cuanto se marquen los primeros ejercicios.", tapWeekHint:"Toca una semana para ver detalles", weekDetailCurrent:"Esta semana en detalle", weekDetailFor:(d)=>`Semana del ${d}`, pauseHero:"¡El descanso es entrenamiento!", pauseHeroText:"El descanso es el periodo donde ocurre la mejora real del rendimiento. Sin descanso suficiente, el sobreentrenamiento reemplaza al progreso.",
    plans:"Planes de tratamiento", noPlans:"Aún no hay planes de tratamiento.", noTemplates:"Aún no hay plantillas de ejercicios.", newExercise:"Nuevo ejercicio", editExercise:"Editar ejercicio", addExercise:"Añadir ejercicio", printPlan:"Imprimir plan", searchPatient:"Buscar y seleccionar paciente", unknownExercise:"Ejercicio desconocido", reminderActive:"Activo diariamente — solo si hay ejercicios pendientes", reminderInactive:"Te recuerda tus ejercicios cada día", deleteAccount:"Eliminar cuenta", deleteAccountConfirm:"Eliminar cuenta permanentemente", deleting:"Eliminando...", deleteWord:"ELIMINAR", pwSecurityHint:"Por seguridad, establece tu propia contraseña.", changePw:"Por favor cambia la contraseña", feedbackPlaceholder:"Tu comentario...", feedbackTitle:"Dar feedback", feedbackSub:"Tu feedback ayuda a mejorar la app.", feedbackSend:"Enviar feedback", deleteAccountWarningTitle:"Atención – esta acción es irreversible", deleteAccountWarningText:"Tu cuenta y todos los datos asociados serán eliminados permanentemente. Tus datos de terapia permanecerán con tu terapeuta.", deleteConfirmLabel:(word)=>`Escribe "${word}" para confirmar`,
    alertPwMin:"La contraseña debe tener al menos 6 caracteres.", alertAddHomescreen:"Por favor añade primero la app a tu pantalla de inicio (Safari → Compartir → Añadir a pantalla de inicio). Luego abre la app desde el icono y activa los recordatorios.", alertNoPush:"Tu navegador no admite notificaciones push. Usa Safari en iOS 16.4+ o Chrome en Android.", alertPushBlocked:"Las notificaciones están bloqueadas. Actívalas en los ajustes del dispositivo (Android: Apps → FitFunDog → Notificaciones | iPhone: Ajustes → Notificaciones → FitFunDog).", alertDeleteFail:"Tu cuenta no puede eliminarse automáticamente. Contacta a tu terapeuta en info@fit-fun-dog.de para la eliminación manual.",
    noAccount:"¿Sin cuenta? Contacta a tu terapeuta.", forgotPw:"¿Olvidaste tu contraseña?", resetSent:"Email enviado – revisa tu bandeja de entrada.", adminTitle:"Admin", adminSub:"Ajustes y gestión de la app", legalTitle:"Legal", feedbackAppTitle:"Feedback de la app", feedbackAppSub:"Enviar directamente a la desarrolladora.",
    thisWeek:"Esta semana", ofExercises:(n)=>`de ${n} ejercicios`, allDoneShort:"¡Todo listo!", streakLabel:"Racha semanal", streakDay:"semana seguida", streakDays:"semanas seguidas", streakNone:"Sin racha aún", last28:"Últimas 16 semanas", thisWeekShort:"esta semana",
    reportSymptom:"Reportar síntoma", reminders:"Recordatorios", reminderTime:"Hora del recordatorio", reminderHint:"El recordatorio solo se envía si aún hay ejercicios pendientes.", reminderEnable:"Activar recordatorios", reminderDisable:"Desactivar recordatorios", newsTitle:"Novedades", newsEmpty:"Todavía no hay novedades.", newsPushActive:"Recibirás un aviso cuando haya novedades.", newsPushInactive:"Sin avisos de novedades.", newsPushEnable:"Activar avisos", newsPushDisable:"Desactivar avisos", newsPromptTitle:"¿No quieres perderte ninguna novedad?", newsPromptText:"Recibe un aviso cuando haya novedades de la consulta, p. ej. vacaciones o cambios de horario.", newsPromptYes:"Sí, activar", newsPromptLater:"Más tarde", oclock:"",
    iosNotInstalled:"Aún no instalada como app", iosInstallHint:"Para los recordatorios la app debe estar instalada en la pantalla de inicio.", iosInstallStep:"Safari → Compartir → Añadir a pantalla de inicio", iosInstallAfter:"Luego abre la app desde el icono y activa los recordatorios aquí.",
    greetMorning:"Buenos días", greetDay:"Buenas tardes", greetEvening:"Buenas noches",
    privacyLink:"Privacidad", imprintLink:"Aviso legal", adminPreviewHint:"Vista previa — así ven la app tus clientes", bookAppointment:"Reservar cita",
    painLevel:"Nivel de dolor", commentOptional:"Comentario (opcional)", saveFinding:"Guardar reporte", save:"Guardar", newPasswordPh:"Nueva contraseña...",
    painLabels:["","Sin dolor","Leve","Moderado","Fuerte","Muy fuerte"],
    categories:["Regeneración","Equilibrio","Fortalecimiento","Coordinación","Movilización"],
    targetRegions:["Cuerpo entero","Cuartos traseros","Cuartos delanteros","Núcleo","Patas delanteras","Espalda"],
    difficulties:["Fácil","Medio","Difícil"] }
};

const TIPS = {
  de:[{icon:"tip",title:"Qualität vor Tempo",text:"Langsame Bewegungen sind viel anstrengender und effektiver für den Muskelaufbau als schnelles Hin- und Herspringen."},{icon:"close",title:"Abbruch-Signal",text:"Sofort aufhören, wenn der Hund anfängt zu zittern, stark zu hecheln oder die Übung schlampig ausführt. Das sind Zeichen für Muskelermüdung."},{icon:"target",title:"Belohnung",text:"Das Futter sollte punktgenau gegeben werden, wenn der Hund die gewünschte Position erreicht hat – nicht nur als Lockmittel."}],
  en:[{icon:"tip",title:"Quality over Speed",text:"Slow movements are much more demanding and effective for muscle building."},{icon:"close",title:"Stop Signal",text:"Stop immediately if the dog starts trembling, panting heavily, or performing the exercise sloppily."},{icon:"target",title:"Reward",text:"Treats should be given precisely when the dog reaches the desired position."}],
  es:[{icon:"tip",title:"Calidad sobre Velocidad",text:"Los movimientos lentos son más exigentes y efectivos para el desarrollo muscular."},{icon:"close",title:"Señal de Parada",text:"Detener inmediatamente si el perro tiembla o realiza el ejercicio descuidadamente."},{icon:"target",title:"Recompensa",text:"El alimento debe darse con precisión cuando el perro alcanza la posición deseada."}]
};

const PAUSE = {
  de:[{icon:"rest",title:"Warum Pausen so wichtig sind",text:"Pausen sind aktiver Teil des Muskelaufbaus. Das Prinzip der Superkompensation besagt: der Körper hebt nach einer Belastung das Leistungsniveau über das ursprüngliche Maß hinaus – aber nur bei ausreichender Pause."},{icon:"clock",title:"Pausendauer",items:["Kleine Muskelgruppen: ca. 24 Stunden Regeneration","Große Muskelgruppen / intensive Kraftübungen: 48–96 Stunden","Niemals dieselbe Muskelgruppe an zwei aufeinanderfolgenden Tagen trainieren"]},{icon:"info",title:"Anzeichen für Übermüdung",items:["Zittern der Muskulatur","Hecheln oder Schmatzen (Stressanzeichen)","Unkonzentriertheit oder langsamer werdende Reaktionen","Unsaubere Ausführung – z.B. Pfoten schleifen, Ausweichbewegungen"]},{icon:"rest",title:"Pausen zwischen den Sätzen",text:"Kurze Zwischenpausen helfen die Konzentrationsfähigkeit hochzuhalten."},{icon:"assign",title:"Trainingsrhythmus",items:["Tag 1: Training","Tag 2: Pause (lockere Bewegung / Spaziergang)","Tag 3: Training","Bei intensivem Aufbau: 2 Pausentage zwischen den Einheiten"]}],
  en:[{icon:"rest",title:"Why Rest Matters",text:"Rest is an active part of muscle building. After exertion, the body raises performance above its original level – but only with sufficient rest."},{icon:"clock",title:"Rest Duration",items:["Small muscle groups: approx. 24 hours recovery","Large muscle groups: 48–96 hours","Never train the same muscle group on two consecutive days"]},{icon:"info",title:"Signs of Fatigue",items:["Muscle trembling","Panting or lip smacking","Loss of focus","Sloppy execution"]},{icon:"rest",title:"Rest Between Sets",text:"Short breaks between sets help maintain concentration."},{icon:"assign",title:"Training Rhythm",items:["Day 1: Training","Day 2: Rest","Day 3: Training"]}],
  es:[{icon:"rest",title:"Por qué el Descanso es Importante",text:"El descanso es parte activa del desarrollo muscular."},{icon:"clock",title:"Duración del Descanso",items:["Grupos pequeños: 24 horas","Grupos grandes: 48–96 horas","Nunca entrenar el mismo grupo dos días consecutivos"]},{icon:"info",title:"Señales de Fatiga",items:["Temblor muscular","Jadeo o chasquido","Pérdida de concentración","Ejecución descuidada"]},{icon:"rest",title:"Descanso Entre Series",text:"Pausas cortas ayudan a mantener la concentración."},{icon:"assign",title:"Ritmo de Entrenamiento",items:["Día 1: Entrenamiento","Día 2: Descanso","Día 3: Entrenamiento"]}]
};

const FilterDropdown = ({ label, icon, options, selected, onChange, color = BRAND, labelFn }) => {
  const [open, setOpen] = useState(false);
  const count = selected.length;
  const display = (opt) => labelFn ? labelFn(opt) : opt;
  return (
    <div style={{ position:"relative", flex:1 }} onClick={e=>e.stopPropagation()}>
      <button onClick={()=>setOpen(o=>!o)} style={{ width:"100%", padding:"9px 12px", borderRadius:10, border:`1.5px solid ${count>0?color:BORDER}`, background:count>0?color+"15":"white", display:"flex", alignItems:"center", gap:6, cursor:"pointer", fontFamily:"'DM Sans',sans-serif", fontSize:12, fontWeight:600, color:count>0?color:MUTED }}>
        <Icon name={icon} size={13} color={count>0?color:MUTED}/><span style={{flex:1,textAlign:"left"}}>{count>0?`${label} (${count})`:label}</span>
        <div style={{ width:22,height:22,borderRadius:6,background:count>0?color+"30":LIGHT,display:"flex",alignItems:"center",justifyContent:"center" }}><Icon name="chevdown" size={12} color={count>0?color:MUTED}/></div>
      </button>
      {open&&(<div style={{ position:"absolute", top:"calc(100% + 4px)", left:0, right:0, background:"white", borderRadius:12, boxShadow:"0 8px 24px rgba(0,0,0,0.12)", zIndex:30, overflow:"hidden", border:`1px solid ${LIGHT}` }}>
        {selected.length>0&&<button onClick={()=>{onChange([]);setOpen(false);}} style={{ width:"100%", padding:"9px 14px", textAlign:"left", fontFamily:"'DM Sans',sans-serif", fontSize:12, fontWeight:600, color:"#C0392B", background:"#FFF5F5", cursor:"pointer", border:"none", borderBottom:`1px solid ${LIGHT}` }}>Auswahl aufheben</button>}
        {options.map(opt=>{const active=selected.includes(opt);return(<button key={opt} onClick={()=>onChange(active?selected.filter(s=>s!==opt):[...selected,opt])} style={{ width:"100%", padding:"10px 14px", textAlign:"left", fontFamily:"'DM Sans',sans-serif", fontSize:13, fontWeight:active?600:400, color:active?color:"#102828", background:active?color+"10":"white", cursor:"pointer", border:"none", borderBottom:`1px solid ${LIGHT}`, display:"flex", alignItems:"center", gap:8 }}><div style={{ width:16,height:16,borderRadius:4,border:`2px solid ${active?color:BORDER}`,background:active?color:"transparent",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}>{active&&<Icon name="check" size={10} color="white"/>}</div>{display(opt)}</button>);})}
      </div>)}
    </div>
  );
};

const MultiSelect = ({ options, selected, onChange, color = BRAND }) => (
  <div style={{ display:"flex", flexWrap:"wrap", gap:6 }}>
    {options.map(opt=>{const active=selected.includes(opt);return <button key={opt} onClick={()=>onChange(active?selected.filter(s=>s!==opt):[...selected,opt])} style={{ padding:"6px 12px", borderRadius:99, fontSize:12, fontWeight:600, fontFamily:"'DM Sans',sans-serif", cursor:"pointer", border:`2px solid ${active?color:BORDER}`, background:active?color:"white", color:active?"#102828":MUTED }}>{opt}</button>;})}
  </div>
);

const InfoCard = ({ icon, title, text, items }) => (
  <div style={{ background:"white", borderRadius:16, boxShadow:`0 2px 16px ${BRAND}1F`, padding:"18px 20px", textAlign:"left" }}>
    <div style={{ display:"flex", alignItems:"center", gap:10, marginBottom:10 }}>
      <div style={{ width:34,height:34,borderRadius:9,background:BRAND+"18",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0 }}><Icon name={icon} size={18} color={BRAND}/></div>
      <div style={{ fontFamily:"'Playfair Display',serif", fontSize:15, fontWeight:700, color:"#102828" }}>{title}</div>
    </div>
    {text&&<div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:13, color:"#3D6060", lineHeight:1.65 }}>{text}</div>}
    {items&&<div style={{ display:"flex", flexDirection:"column", gap:7 }}>{items.map((item,j)=><div key={j} style={{ display:"flex", gap:9, alignItems:"flex-start" }}><div style={{ width:8,height:8,borderRadius:"50%",background:BRAND,flexShrink:0,marginTop:4 }}/><span style={{ fontFamily:"'DM Sans',sans-serif", fontSize:13, color:"#3D6060", lineHeight:1.55, flex:1 }}>{item}</span></div>)}</div>}
  </div>
);

const ARow=({id,adminSection,setAdminSection,title,subtitle,icon,children})=>{
  const open=adminSection===id;
  return(
    <div style={{marginBottom:10,borderRadius:14,overflow:"hidden",boxShadow:`0 2px 12px ${BRAND}1A`,background:"white"}}>
      <button className="btn" onClick={()=>setAdminSection(open?null:id)} style={{width:"100%",padding:"15px 18px",display:"flex",alignItems:"center",gap:12,background:"white",borderBottom:open?`1px solid ${BORDER}`:"none"}}>
        <div style={{width:36,height:36,borderRadius:10,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
          <Icon name={icon} size={17} color={BRAND}/>
        </div>
        <div style={{flex:1,textAlign:"left"}}>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,fontWeight:700,color:"#102828"}}>{title}</div>
          {subtitle&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:1}}>{subtitle}</div>}
        </div>
        <div style={{transform:open?"rotate(90deg)":"rotate(0deg)",transition:"transform .2s",flexShrink:0}}>
          <Icon name="chevron" size={16} color={MUTED}/>
        </div>
      </button>
      {open&&<div style={{padding:"18px 20px"}}>{children}</div>}
    </div>
  );
};
// Warum eine Anfrage an die Anmeldung gescheitert ist (seit 112): status 0 = keine Verbindung, ab 500 oder ohne Status = Server gestört
const NO_NET = "Keine Verbindung. Bitte prüfe dein Internet und versuche es erneut.";
const LoginScreen = ({practice,onLogin}) => {
  const [email,setEmail]=useState("");
  const [password,setPassword]=useState("");
  const [loading,setLoading]=useState(false);
  const [error,setError]=useState("");
  const [showPw,setShowPw]=useState(false);
  const [resetSent,setResetSent]=useState(false);
  const inp={width:"100%",padding:"13px 14px",borderRadius:10,border:`1.5px solid ${BORDER}`,fontSize:16,fontFamily:"'DM Sans',sans-serif",outline:"none",color:"#102828",background:"white",WebkitTextFillColor:"#102828",boxSizing:"border-box"};
  const handleLogin=async()=>{
    if(!email||!password){setError("Bitte Email und Passwort eingeben.");return;}
    setLoading(true);setError("");
    const{error:err}=await supabase.auth.signInWithPassword({email,password});
    if(err)setError(err.status===0?NO_NET:!err.status||err.status>=500?"Die Anmeldung ist gerade nicht erreichbar. Bitte versuche es in ein paar Minuten erneut.":"Login fehlgeschlagen. Bitte Email und Passwort prüfen.");
    setLoading(false);
  };
  return(
    <div style={{minHeight:"100vh",background:`linear-gradient(160deg,${DARK} 0%,#2A7A7B 60%,${BRAND} 100%)`,display:"flex",alignItems:"center",justifyContent:"center",padding:24}}>
      <div style={{width:"100%",maxWidth:360}}>
        <div style={{textAlign:"center",marginBottom:32}}>
          <img src={practice.logo_url||"/favicon.png"} alt={practice.practice_name} style={{height:65,objectFit:"contain",marginBottom:10}}/>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:ACCENT,letterSpacing:"1.5px",textTransform:"uppercase"}}>{practice.practice_subtitle||""}</div>
        </div>
        <div style={{background:"white",borderRadius:22,padding:"28px 24px",boxShadow:"0 20px 60px rgba(0,0,0,0.2)"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:DARK,marginBottom:4}}>Willkommen zurück</div>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:22}}>Bitte melde dich an um fortzufahren.</div>
          <form onSubmit={e=>{e.preventDefault();handleLogin();}}>
          <div style={{marginBottom:14}}><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".7px",textTransform:"uppercase",marginBottom:7}}>Email</div><input type="email" name="email" autoComplete="username" autoCapitalize="none" value={email} onChange={e=>setEmail(e.target.value)} placeholder="deine@email.de" style={inp}/></div>
          <div style={{marginBottom:20}}><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".7px",textTransform:"uppercase",marginBottom:7}}>Passwort</div><div style={{position:"relative"}}><input type={showPw?"text":"password"} name="password" autoComplete="current-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder="••••••••" style={{...inp,paddingRight:42}}/><button type="button" onClick={()=>setShowPw(p=>!p)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",padding:4,color:MUTED}}>{showPw?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>:<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}</button></div></div>
          {error&&<div style={{background:"#FFE8E8",borderRadius:10,padding:"10px 14px",marginBottom:16,fontFamily:"'DM Sans',sans-serif",fontSize:13,color:"#C0392B"}}>{error}</div>}
          <button type="submit" disabled={loading} style={{width:"100%",padding:"14px",borderRadius:12,background:loading?BORDER:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15,border:"none",cursor:"pointer"}}>{loading?"Wird angemeldet...":"Anmelden"}</button>
          </form>
        </div>
        <div style={{textAlign:"center",marginTop:14}}>
          {resetSent
            ?<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"rgba(255,255,255,0.8)"}}>✓ Reset-Email gesendet – bitte Postfach prüfen.</div>
            :<button onClick={async()=>{if(!email){setError("Bitte zuerst Email eingeben.");return;}setError("");const{error:rErr}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+"/"});if(rErr){setError(rErr.status===0?NO_NET:"Reset-Email konnte nicht gesendet werden. Bitte später erneut versuchen.");return;}setResetSent(true);}} style={{background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"rgba(255,255,255,0.65)",textDecoration:"underline",padding:0}}>Passwort vergessen?</button>
          }
        </div>
        <div style={{textAlign:"center",marginTop:8,fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"rgba(255,255,255,0.45)"}}>Kein Konto? Bitte wende dich an deine Therapeutin.</div>
        {(practice.privacy_url||practice.imprint_url)&&<div style={{textAlign:"center",marginTop:16,display:"flex",justifyContent:"center",gap:20}}>
          {practice.privacy_url&&<a href={practice.privacy_url} target="_blank" style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:"rgba(255,255,255,0.45)",textDecoration:"none"}}>Datenschutz</a>}
          {practice.imprint_url&&<a href={practice.imprint_url} target="_blank" style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:"rgba(255,255,255,0.45)",textDecoration:"none"}}>Impressum</a>}
        </div>}
        <div style={{textAlign:"center",marginTop:12,fontFamily:"'DM Sans',sans-serif",fontSize:11,color:"rgba(255,255,255,0.45)",letterSpacing:".3px"}}>v{APP_VERSION}</div>
      </div>
    </div>
  );
};

// forced (seit 086): Pflicht-Wechsel des Startpassworts direkt nach dem ersten Login – ohne Abmelden, App erst danach nutzbar
const PW_T = {
  de:{min:"Passwort muss mindestens 6 Zeichen haben.",mismatch:"Passwörter stimmen nicht überein.",notEmail:"Bitte wähle ein Passwort, das nicht deiner Email-Adresse entspricht.",same:"Das neue Passwort muss sich vom bisherigen unterscheiden.",err:"Fehler: ",doneTitle:"Passwort gesetzt!",doneText:"Du wirst zum Login weitergeleitet...",title:"Neues Passwort",introForced:"Zu deiner Sicherheit: Bitte wähle jetzt ein eigenes Passwort. Danach geht es direkt weiter.",intro:"Bitte wähle ein neues Passwort für deinen Account.",label1:"Neues Passwort",ph1:"Mindestens 6 Zeichen",label2:"Passwort wiederholen",saving:"Wird gespeichert...",save:"Passwort speichern",logout:"Abmelden",logoutErr:"Abmelden hat nicht geklappt: keine Verbindung zum Server. Bitte prüfe dein Internet und versuche es erneut."},
  en:{min:"Password must have at least 6 characters.",mismatch:"Passwords do not match.",notEmail:"Please choose a password that is not your email address.",same:"The new password must be different from the current one.",err:"Error: ",doneTitle:"Password set!",doneText:"You will be redirected to the login...",title:"New password",introForced:"For your security: please choose your own password now. After that you can continue right away.",intro:"Please choose a new password for your account.",label1:"New password",ph1:"At least 6 characters",label2:"Repeat password",saving:"Saving...",save:"Save password",logout:"Log out",logoutErr:"Could not log out: no connection to the server. Please check your internet and try again."},
  es:{min:"La contraseña debe tener al menos 6 caracteres.",mismatch:"Las contraseñas no coinciden.",notEmail:"Elige una contraseña que no sea tu dirección de email.",same:"La nueva contraseña debe ser distinta de la actual.",err:"Error: ",doneTitle:"¡Contraseña guardada!",doneText:"Te redirigimos al inicio de sesión...",title:"Nueva contraseña",introForced:"Por tu seguridad: elige ahora tu propia contraseña. Después podrás continuar enseguida.",intro:"Elige una nueva contraseña para tu cuenta.",label1:"Nueva contraseña",ph1:"Al menos 6 caracteres",label2:"Repetir contraseña",saving:"Guardando...",save:"Guardar contraseña",logout:"Cerrar sesión",logoutErr:"No se pudo cerrar la sesión: no hay conexión con el servidor. Comprueba tu internet e inténtalo de nuevo."}
};
const PasswordResetScreen = ({ practice, onDone, forced, email, onLogout, lang }) => {
  const pt = PW_T[lang] || PW_T.de;
  const [password, setPassword] = useState("");
  const [password2, setPassword2] = useState("");
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState(false);
  const [showPw1,setShowPw1]=useState(false);
  const [showPw2,setShowPw2]=useState(false);
  const inp = { width:"100%", padding:"13px 14px", borderRadius:10, border:`1.5px solid ${BORDER}`, fontSize:16, fontFamily:"'DM Sans',sans-serif", outline:"none", color:"#102828", background:"white", WebkitTextFillColor:"#102828", boxSizing:"border-box" };

  const handleReset = async () => {
    if (!password || password.length < 6) { setError(pt.min); return; }
    if (password !== password2) { setError(pt.mismatch); return; }
    if (forced && email && password.trim().toLowerCase() === email.trim().toLowerCase()) { setError(pt.notEmail); return; }
    setLoading(true); setError("");
    const { error: err } = await supabase.auth.updateUser({ password, data: { must_change_password: false } });
    if (err) { setError(/different from the old/i.test(err.message) ? pt.same : pt.err + err.message); setLoading(false); return; }
    if (forced) { setLoading(false); onDone(); return; }
    setSuccess(true);
    setLoading(false);
    setTimeout(async () => { await supabase.auth.signOut(); onDone(); }, 2000); // Das Abmelden schließt diese Seite, deshalb erst nach der Bestätigung (seit 112)
  };

  return (
    <div style={{ minHeight:"100vh", background:`linear-gradient(160deg,${DARK} 0%,#2A7A7B 60%,${BRAND} 100%)`, display:"flex", alignItems:"center", justifyContent:"center", padding:24 }}>
      <div style={{ width:"100%", maxWidth:360 }}>
        <div style={{ textAlign:"center", marginBottom:32 }}>
          <img src={practice.logo_url||"/favicon.png"} alt={practice.practice_name} style={{ height:65, objectFit:"contain", marginBottom:10 }}/>
          <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, color:ACCENT, letterSpacing:"1.5px", textTransform:"uppercase" }}></div>
        </div>
        <div style={{ background:"white", borderRadius:22, padding:"28px 24px", boxShadow:"0 20px 60px rgba(0,0,0,0.2)" }}>
          {success ? (
            <div style={{ textAlign:"center", padding:"12px 0" }}>
              <div style={{ width:56, height:56, borderRadius:"50%", background:BRAND+"20", display:"flex", alignItems:"center", justifyContent:"center", margin:"0 auto 16px" }}>
                <Icon name="check" size={28} color={BRAND}/>
              </div>
              <div style={{ fontFamily:"'Playfair Display',serif", fontSize:20, fontWeight:700, color:DARK, marginBottom:8 }}>{pt.doneTitle}</div>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:13, color:MUTED }}>{pt.doneText}</div>
            </div>
          ) : (
            <>
              <div style={{ fontFamily:"'Playfair Display',serif", fontSize:22, fontWeight:700, color:DARK, marginBottom:4 }}>{pt.title}</div>
              <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:13, color:MUTED, marginBottom:22 }}>{forced?pt.introForced:pt.intro}</div>
              <div style={{ marginBottom:14 }}>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, fontWeight:700, color:MUTED, letterSpacing:".7px", textTransform:"uppercase", marginBottom:7 }}>{pt.label1}</div>
                <div style={{position:"relative"}}><input type={showPw1?"text":"password"} name="new-password" autoComplete="new-password" value={password} onChange={e=>setPassword(e.target.value)} placeholder={pt.ph1} style={{...inp,paddingRight:42}}/><button onClick={()=>setShowPw1(p=>!p)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",padding:4,color:MUTED}}>{showPw1?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>:<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}</button></div>
              </div>
              <div style={{ marginBottom:20 }}>
                <div style={{ fontFamily:"'DM Sans',sans-serif", fontSize:11, fontWeight:700, color:MUTED, letterSpacing:".7px", textTransform:"uppercase", marginBottom:7 }}>{pt.label2}</div>
                <div style={{position:"relative"}}><input type={showPw2?"text":"password"} name="new-password-repeat" autoComplete="new-password" value={password2} onChange={e=>setPassword2(e.target.value)} onKeyDown={e=>e.key==="Enter"&&handleReset()} placeholder="••••••••" style={{...inp,paddingRight:42}}/><button onClick={()=>setShowPw2(p=>!p)} style={{position:"absolute",right:10,top:"50%",transform:"translateY(-50%)",background:"none",border:"none",cursor:"pointer",padding:4,color:MUTED}}>{showPw2?<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19m-6.72-1.07a3 3 0 1 1-4.24-4.24"/><line x1="1" y1="1" x2="23" y2="23"/></svg>:<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z"/><circle cx="12" cy="12" r="3"/></svg>}</button></div>
              </div>
              {error && <div style={{ background:"#FFE8E8", borderRadius:10, padding:"10px 14px", marginBottom:16, fontFamily:"'DM Sans',sans-serif", fontSize:13, color:"#C0392B" }}>{error}</div>}
              <button onClick={handleReset} disabled={loading} style={{ width:"100%", padding:"14px", borderRadius:12, background:loading?BORDER:BRAND, color:"#102828", fontFamily:"'DM Sans',sans-serif", fontWeight:700, fontSize:15, border:"none", cursor:"pointer" }}>
                {loading ? pt.saving : pt.save}
              </button>
              {forced && onLogout && <button onClick={async()=>{setError("");if(!(await onLogout()))setError(pt.logoutErr);}} style={{ display:"block", margin:"14px auto 0", background:"none", border:"none", cursor:"pointer", fontFamily:"'DM Sans',sans-serif", fontSize:12, color:MUTED, textDecoration:"underline", padding:0 }}>{pt.logout}</button>}
            </>
          )}
        </div>
      </div>
    </div>
  );
};

export default function App() {
  // Sprache (seit 087): gemerkte Wahl, sonst Gerätesprache (en/es), sonst Deutsch
  const [lang,setLangState]=useState(()=>{
    try{const saved=localStorage.getItem("app_lang");if(saved&&T[saved])return saved;}catch{/* Speicher gesperrt */}
    const nav=(navigator.language||"de").slice(0,2).toLowerCase();
    return nav==="en"||nav==="es"?nav:"de";
  });
  const setLang=(l)=>{setLangState(l);try{localStorage.setItem("app_lang",l);}catch{/* Speicher gesperrt */}};
  useEffect(()=>{document.documentElement.lang=lang;},[lang]);
  const locale=lang==="es"?"es-ES":lang==="en"?"en-GB":"de-DE";
  const [confirmLogout,setConfirmLogout]=useState(false);
  const t=T[lang];
  const [session,setSession]=useState(null);
  const [authLoading,setAuthLoading]=useState(true);
  const [loadError,setLoadError]=useState(false); // Server nicht erreichbar beim Start (seit 081)
  const [isRecoveryMode,setIsRecoveryMode]=useState(()=>{
    if(sessionStorage.getItem("_recovery")==="1")return true;
    return window.location.hash.includes("type=recovery");
  });

  // Praxis-Einstellungen – dynamisch aus practice_settings
  const [practice,setPractice]=useState(PRACTICE_SLUG==="fitfundog"?{
    practice_name:"FitFunDog",
    practice_subtitle:"Tierphysiotherapie",
    logo_url:"https://tkgwdmntglzfeulpgfpw.supabase.co/storage/v1/object/public/exercise-images/Logo%20Fit%20Fun%20Dog-Vektor%20ws.png",
    logo_dark_url:"",
    color_brand:"#5fb8b9",
    color_dark:"#1E4A4B",
    color_mid:"#3D8E8F",
    website_url:"https://www.fit-fun-dog.de",
    contact_email:"",
    contact_phone:"",
    booking_url:"",
    privacy_url:"https://www.fit-fun-dog.de/datenschutz",
    imprint_url:"https://www.fit-fun-dog.de/impressum/",
    feedback_email_dev:"",
    app_url:"",
    therapist_email:"fitfundog@freenet.de",
    icon_folder:"fitfundog",
    icon_default:"icon-1",
    admin_user_id:null,
  }:{
    practice_name:"",
    practice_subtitle:"",
    logo_url:"",
    logo_dark_url:"",
    color_brand:"#5fb8b9",
    color_dark:"#1E4A4B",
    color_mid:"#3D8E8F",
    website_url:"",
    contact_email:"",
    contact_phone:"",
    booking_url:"",
    privacy_url:"",
    imprint_url:"",
    feedback_email_dev:"",
    app_url:"",
    therapist_email:"",
    icon_folder:"",
    icon_default:"icon-1",
    admin_user_id:null,
  });
  const [practiceIcons,setPracticeIcons]=useState([]);
  const [practiceSaving,setPracticeSaving]=useState(false);
  const [adminSection,setAdminSection]=useState(null);

  const [isAdmin,setIsAdmin]=useState(false);
  const initialLoadDone=useRef(false);
  // Laden (seit 110)
  const loadedFor=useRef(null); // Konto, dessen Daten geladen sind oder gerade geladen werden
  const lastLoad=useRef(0);
  const loadedKeys=useRef(new Set()); // Nebenabfragen, die schon einmal geklappt haben
  const [loadIssue,setLoadIssue]=useState({missing:[],stale:false}); // missing = noch nie geladen, stale = nur der letzte Stand
  const lacks=(key)=>loadIssue.missing.includes(key);
  const [newsFailed,setNewsFailed]=useState(false);
  const [retrying,setRetrying]=useState(false);
  // Zuletzt geladener Stand der Admin-Formulare: Weicht die Eingabe davon ab, ist sie ungespeichert und bleibt beim Aktualisieren stehen
  const snap=useRef({practice:"",mail:{}});
  const practiceRef=useRef(null);
  const mailRef=useRef(null);
  const [previewAsk,setPreviewAsk]=useState(null); // Rückfrage, bevor die Admin-Vorschau etwas für den Patienten speichert (seit 110)

  const [view,setView]=useState("owner");
  const [practiceTab,setPracticeTab]=useState("patients");
  const [befundPatient,setBefundPatient]=useState(null); // Befundung (seit 101), nur Admin
  const [infoTab,setInfoTab]=useState("tips");
  const [verlaufSelectedWeek,setVerlaufSelectedWeek]=useState(null);
  const [patients,setPatients]=useState([]);
  const [ownerPatient,setOwnerPatient]=useState(null);
  const [exercises,setExercises]=useState([]);
  const [templates,setTemplates]=useState([]);
  const [planTemplates,setPlanTemplates]=useState([]);
  const [planTemplateExercises,setPlanTemplateExercises]=useState([]);
  const [doneLogs,setDoneLogs]=useState([]);
  const [historyLogs,setHistoryLogs]=useState([]);
  const [feedbacks,setFeedbacks]=useState([]);
  const [feedbackSheet,setFeedbackSheet]=useState(null);
  const [feedbackPain,setFeedbackPain]=useState(0);
  const [feedbackComment,setFeedbackComment]=useState("");
  const [viewFeedbackEx,setViewFeedbackEx]=useState(null);
  const [pushEnabled,setPushEnabled]=useState(false);
  const [pushTime,setPushTime]=useState("09:00");
  const savedPushTime=useRef("09:00"); // zuletzt gespeicherte Erinnerungszeit (seit 112)
  const [pushLoading,setPushLoading]=useState(false);
  // Neuigkeiten der Praxis (seit 096)
  const [newsPushEnabled,setNewsPushEnabled]=useState(false);
  const [newsPushLoading,setNewsPushLoading]=useState(false);
  const [news,setNews]=useState([]);
  const [newsSeenAt,setNewsSeenAt]=useState(null);
  const [newsLoaded,setNewsLoaded]=useState(false);
  const [newsOpen,setNewsOpen]=useState(false);
  const [newsDraft,setNewsDraft]=useState({title:"",body:"",push:true});
  const [newsPosting,setNewsPosting]=useState(false);
  const [newsEdit,setNewsEdit]=useState(null); // Admin korrigiert Beitrag in der Glocke (seit 097)
  // Hinweis "Neuigkeiten-Push aktivieren?" fuer Besitzer ohne Push (seit 099); "Spaeter" pausiert 14 Tage
  const [pushChecked,setPushChecked]=useState(false);
  const [newsPromptSnoozed,setNewsPromptSnoozed]=useState(()=>{try{return Date.now()<Number(localStorage.getItem("news_prompt_until")||0);}catch{return false;}});
  const snoozeNewsPrompt=()=>{setNewsPromptSnoozed(true);try{localStorage.setItem("news_prompt_until",String(Date.now()+14*24*3600*1000));}catch{/* Speicher gesperrt */}};
  const [calendarOpen,setCalendarOpen]=useState(false);

  // Week boundaries (Monday–Sunday), lokale Zeit (seit 083)
  const getWeekStart=()=>mondayStrOf(new Date());
  const weekStart=getWeekStart();
  const [userEmails,setUserEmails]=useState([]);
  const [loading,setLoading]=useState(true);
  const [selectedExercise,setSelectedExercise]=useState(null);
  const [selectedPatient,setSelectedPatient]=useState(null);
  const [saving,setSaving]=useState(false);
  // ── Toast-System (seit 058): Erfolg verschwindet nach 3s, Fehler bleibt bis X ──
  const [toasts,setToasts]=useState([]);
  const toastIdRef=useRef(0);
  const showToast=(type,message)=>{
    const id=++toastIdRef.current;
    setToasts(prev=>type==="error"&&prev.some(t2=>t2.type===type&&t2.message===message)?prev:[...prev,{id,type,message}]); // gleiche Fehlermeldung nur einmal
    if(type==="success")setTimeout(()=>setToasts(prev=>prev.filter(t2=>t2.id!==id)),3000);
  };
  const dismissToast=(id)=>setToasts(prev=>prev.filter(t2=>t2.id!==id));
  const [deleting,setDeleting]=useState(null);
  const [sheet,setSheet]=useState(null);
  const [sheetData,setSheetData]=useState(null);
  const [selectedTemplate,setSelectedTemplate]=useState(null);
  const [duration,setDuration]=useState("");
  const [repeatCount,setRepeatCount]=useState(1);
  const [assignFrom,setAssignFrom]=useState("");   // optionales Aktiv-Fenster (seit 064)
  const [assignUntil,setAssignUntil]=useState("");
  const [newPatient,setNewPatient]=useState(EMPTY_PATIENT);
  const [editPatientData,setEditPatientData]=useState(null);
  const [newTemplate,setNewTemplate]=useState(EMPTY_TEMPLATE);
  const [editTemplateData,setEditTemplateData]=useState(null);
  const [viewTemplateData,setViewTemplateData]=useState(null);
  const [propagateTemplateUpdate,setPropagateTemplateUpdate]=useState(true);
  const [propagateStarterUpdate,setPropagateStarterUpdate]=useState(false);
  const EMPTY_PLAN={title:"",note:""};
  const [newPlan,setNewPlan]=useState(EMPTY_PLAN);
  const [editPlanData,setEditPlanData]=useState(null);
  const [planExerciseDraft,setPlanExerciseDraft]=useState([]);
  const [selectedPlanTemplate,setSelectedPlanTemplate]=useState(null);
  const [planAssignState,setPlanAssignState]=useState(null);
  const [planAssignPatient,setPlanAssignPatient]=useState(null);
  const [planAssignStartDate,setPlanAssignStartDate]=useState(todayLocalStr()); // Startdatum für Phasen (seit 064)
  const [planAssignSearch,setPlanAssignSearch]=useState("");
  const [planAssignDone,setPlanAssignDone]=useState(null); // {patient, plan} nach erfolgreicher Zuweisung
  const [mailTemplates,setMailTemplates]=useState(EMPTY_MAIL_TEMPLATES); // je Sprache (seit 090)
  const [mailTplLang,setMailTplLang]=useState("de");
  useEffect(()=>{practiceRef.current=practice;mailRef.current=mailTemplates;},[practice,mailTemplates]);

  const [mailTemplateSaving,setMailTemplateSaving]=useState(false);
  const [mailTemplateLoaded,setMailTemplateLoaded]=useState(false);
  const [assignSubTab,setAssignSubTab]=useState("exercises");
  const [langOpen,setLangOpen]=useState(false);
  const [filterCats,setFilterCats]=useState([]);
  const [filterRegions,setFilterRegions]=useState([]);
  const [assignFilterCats,setAssignFilterCats]=useState([]);
  const [assignFilterRegions,setAssignFilterRegions]=useState([]);
  const [newAccountMode,setNewAccountMode]=useState("new");
  const [editAccountMode,setEditAccountMode]=useState("existing");
  const [showAppFeedback,setShowAppFeedback]=useState(false);
  const [appFeedbackText,setAppFeedbackText]=useState("");
  const [showDeleteAccount,setShowDeleteAccount]=useState(false);
  const [historyPatient,setHistoryPatient]=useState(null); // Verlaufs-Sheet (seit 062)
  const [surveys,setSurveys]=useState([]);                 // Mobilitäts-Check (seit 066)
  const [eduSheets,setEduSheets]=useState([]);             // Edukations-Merkblätter (seit 069)
  const [patientEdu,setPatientEdu]=useState([]);           // Zuweisungen Merkblatt->Patient
  const [eduTab,setEduTab]=useState("assign");             // Admin-Untertab: library | assign
  const [eduAssignPatient,setEduAssignPatient]=useState(null);
  const [eduAssignSearch,setEduAssignSearch]=useState("");
  const [eduOnlyWithSheets,setEduOnlyWithSheets]=useState(false);
  const [newSheet,setNewSheet]=useState(EMPTY_SHEET);
  const [editSheetData,setEditSheetData]=useState(null);
  const [sheetReviewPrompt,setSheetReviewPrompt]=useState(false); // Pruefung nach Inhaltsaenderung zuruecksetzen? (seit 094)
  const [selectedSheet,setSelectedSheet]=useState(null);   // Besitzer-Detailansicht
  const [surveySheet,setSurveySheet]=useState(false);
  const [surveyAnswers,setSurveyAnswers]=useState({});
  const [historyData,setHistoryData]=useState(null);
  const [historyLoading,setHistoryLoading]=useState(false);
  const historyReq=useRef(0); // zählt die Aufrufe, damit eine verspätete Antwort nicht beim falschen Tier landet (seit 112)
  const [deleteConfirmText,setDeleteConfirmText]=useState("");
  const [selectedExistingUserId,setSelectedExistingUserId]=useState("");
  const [resetEmailSent,setResetEmailSent]=useState(false);
  const [patientSearch,setPatientSearch]=useState("");
  const [filterHasExercises,setFilterHasExercises]=useState(false);
  const [filterHasBefund,setFilterHasBefund]=useState(false); // seit 107
  const [befundPatientIds,setBefundPatientIds]=useState(()=>new Set()); // Tiere mit mind. einer Befundung (seit 107)
  const [nextStepsPid,setNextStepsPid]=useState(null); // Gefuehrter Ablauf nach Neuanlage: Befund + Merkblatt (seit 108)
  // Hinweise "Kein Befund"/"Kein Merkblatt" auf der Patientenkarte nur fuer Tiere der letzten 60 Tage (seit 109)
  const RECENT_PATIENT_DAYS=60;
  const isRecentPatient=(p)=>!!p?.created_at&&(Date.now()-new Date(p.created_at).getTime())<RECENT_PATIENT_DAYS*24*3600*1000;
  const [templateSearch,setTemplateSearch]=useState("");
  const templateListScrollRef=useRef(0);
  const [ownerSearch,setOwnerSearch]=useState("");
  const [assignPatientSearch,setAssignPatientSearch]=useState("");
  const [userSearch,setUserSearch]=useState("");
  const [mustChangePassword,setMustChangePassword]=useState(false);
  const [showNewPw,setShowNewPw]=useState(false);
  const [showPasswordChange,setShowPasswordChange]=useState(false);
  const [newPassword,setNewPassword]=useState("");

  // ── Scroll-Lock bei offenem Sheet (seit 061) ──
  // Behebt iOS-WebKit-Bug: Caret wird in position:fixed-Sheets versetzt
  // (unterhalb des Eingabefelds) gerendert, wenn die Seite dahinter
  // gescrollt ist bzw. die Tastatur den Viewport verschiebt.
  const anySheetOpen=!!(sheet||selectedExercise||viewTemplateData||planAssignDone||viewFeedbackEx||feedbackSheet||showAppFeedback||showDeleteAccount||historyPatient||surveySheet||selectedSheet||editSheetData||confirmLogout||newsOpen||previewAsk);
  useEffect(()=>{
    if(!anySheetOpen)return;
    const y=window.scrollY;
    const b=document.body.style;
    b.position="fixed";b.top=`-${y}px`;b.left="0";b.right="0";b.width="100%";
    return()=>{
      b.position="";b.top="";b.left="";b.right="";b.width="";
      window.scrollTo(0,y);
    };
  },[anySheetOpen]);

  // ── Zurück-Taste schließt das oberste Fenster statt der App (seit 110 für alle Fenster, siehe backButton.js) ──
  // Neue Fenster hier eintragen. Pfeilfunktionen, weil closeSheet erst weiter unten steht.
  useBackLayer(selectedExercise,()=>setSelectedExercise(null));
  useBackLayer(sheet||editSheetData,()=>{if(sheet==="nextSteps")setNextStepsPid(null);closeSheet();});
  useBackLayer(viewTemplateData,()=>closeTemplateView());
  useBackLayer(newsOpen,()=>closeNews());
  useBackLayer(selectedSheet,()=>setSelectedSheet(null));
  useBackLayer(surveySheet,()=>setSurveySheet(false));
  useBackLayer(planAssignDone,()=>{setPlanAssignDone(null);closeSheet();});
  useBackLayer(viewFeedbackEx,()=>setViewFeedbackEx(null));
  useBackLayer(feedbackSheet,()=>closeFeedback());
  useBackLayer(historyPatient,()=>closeHistory());
  useBackLayer(showAppFeedback,()=>setShowAppFeedback(false));
  useBackLayer(confirmLogout,()=>setConfirmLogout(false));
  useBackLayer(showDeleteAccount,()=>setShowDeleteAccount(false));
  useBackLayer(previewAsk,()=>setPreviewAsk(null));

  // Bereich für das Fehlerprotokoll (seit 110): nur wo etwas passiert ist, keine Daten.
  // Bewusst beim Rendern statt im Effekt, sonst stünde bei einem Anzeigefehler noch der vorige Bereich drin.
  setErrorContext({role:!session?"gast":isAdmin?"admin":"besitzer",area:[
    isRecoveryMode?"Passwort":!session?"Login":view==="therapist"?(befundPatient?"Befundung":"Praxis/"+practiceTab):view==="admin"?"Admin/"+(adminSection||"-"):view==="info"?"Info/"+infoTab:view==="profile"?"Profil":isAdmin?"Vorschau":"Home",
    sheet||(editSheetData&&"editSheet"),selectedExercise&&"Übung",viewTemplateData&&"Vorlage",selectedSheet&&"Merkblatt",surveySheet&&"Check-up",feedbackSheet&&"Rückmeldung",viewFeedbackEx&&"Feedback",historyPatient&&"Verlauf",newsOpen&&"Neuigkeiten",previewAsk&&"Rückfrage"
  ].filter(Boolean).join(" > ").slice(0,60)});

  const applyPractice=(ps)=>{
    setPractice(ps);
    practiceRef.current=ps;snap.current.practice=JSON.stringify(ps);
    applyColors(ps.color_brand||BRAND); // Farben global setzen (für Komponenten außerhalb von App)
    difficultyColor=getDifficultyColor();
  };

  // Abmelden oder anderes Konto auf demselben Gerät: nichts vom vorigen Konto darf stehen bleiben, auch kein offenes Fenster (seit 110)
  const clearUserData=()=>{
    loadedFor.current=null;lastLoad.current=0;loadedKeys.current=new Set();initialLoadDone.current=false;
    if(snap.current.practice)applyPractice(JSON.parse(snap.current.practice)); // ungespeicherte Einstellungen verwerfen
    snap.current.mail={};
    closePrintView();closeSheet();closeNews();closeFeedback();closeHistory();
    setSelectedExercise(null);setViewTemplateData(null);setSelectedSheet(null);setSurveySheet(false);setSurveyAnswers({});setViewFeedbackEx(null);
    setShowAppFeedback(false);setShowDeleteAccount(false);setConfirmLogout(false);setPreviewAsk(null);
    setPlanAssignDone(null);setPlanAssignPatient(null);setPlanAssignState(null);setEduAssignPatient(null);setBefundPatient(null);setNextStepsPid(null);
    setPatients([]);setExercises([]);setDoneLogs([]);setHistoryLogs([]);setFeedbacks([]);setSurveys([]);setUserEmails([]);setBefundPatientIds(new Set());
    setTemplates([]);setPlanTemplates([]);setPlanTemplateExercises([]);setEduSheets([]);setPatientEdu([]);setMailTemplates(EMPTY_MAIL_TEMPLATES);
    setOwnerPatient(null);setSelectedPatient(null);setToasts([]);setLoadIssue({missing:[],stale:false});
    setNewPatient(EMPTY_PATIENT);
    sessionStorage.removeItem("_adminLanded");
    setIsAdmin(false);
    setMustChangePassword(false); // sonst erbt der nächste Login auf diesem Gerät die Pflicht (seit 086)
    setView("owner"); // View zurücksetzen — sonst erbt der nächste (Besitzer-)Login einen Admin-View und sieht eine leere Seite (Fix 065)
    setLoading(true);
  };

  // ── Practice-Settings + Auth gemeinsam laden ──
  useEffect(()=>{
    const init=async()=>{
      try{
        const[{data:ps,error:psErr},{data:{session:s}}]=await withTimeout(Promise.all([
          supabase.from("practice_settings").select("*").eq("slug",PRACTICE_SLUG).maybeSingle(),
          supabase.auth.getSession()
        ]));
        if(psErr)throw psErr;
        if(ps)applyPractice(ps);
        setSession(s);
        if(s&&loadedFor.current!==s.user.id)await loadAll(s.user.id);
      }catch(e){console.error("init error",e);reportLoadError(e,"Start");setLoadError(true);}
      setAuthLoading(false);
    };
    init();
    const{data:{subscription}}=supabase.auth.onAuthStateChange((event,s)=>{
      if(event==="PASSWORD_RECOVERY"){
        sessionStorage.setItem("_recovery","1");
        setIsRecoveryMode(true);
        setAuthLoading(false);
        return;
      }
      if(event==="SIGNED_OUT"){
        sessionStorage.removeItem("_recovery");setIsRecoveryMode(false);
        setSession(null);
        clearUserData();
        return;
      }
      if(!s)return;
      if(event==="INITIAL_SESSION"){checkPushStatus();return;} // App-Start mit bestehender Anmeldung, geladen wird in init
      if(event!=="SIGNED_IN")return;
      setSession(s);
      // supabase-js meldet SIGNED_IN bei jeder Rückkehr in die App, nicht nur beim Anmelden. Dasselbe Konto wird deshalb nur
      // im Hintergrund aktualisiert: Auswahl, ungespeicherte Eingaben und ein offener Passwort-Reset bleiben stehen (seit 110).
      if(loadedFor.current===s.user.id){
        if(initialLoadDone.current&&Date.now()-lastLoad.current>=REFRESH_MS){loadAll(s.user.id,{background:true});loadNews(s.user.id,practiceRef.current?.id,{background:true});checkPushStatus();}
        return;
      }
      if(loadedFor.current||sessionStorage.getItem("_recovery")!=="1"){sessionStorage.removeItem("_recovery");setIsRecoveryMode(false);}
      if(loadedFor.current)clearUserData();
      loadAll(s.user.id);
      checkPushStatus();
    });
    return()=>subscription.unsubscribe();
  },[]);// eslint-disable-line react-hooks/exhaustive-deps

  // ── Neuigkeiten laden (seit 096) ──
  useEffect(()=>{if(session?.user?.id&&practice?.id)loadNews(session.user.id,practice.id);else{setNews([]);setNewsSeenAt(null);setNewsLoaded(false);setNewsFailed(false);}},[session?.user?.id,practice?.id]);
  useEffect(()=>{
    if(!newsLoaded||isAdmin)return;
    try{
      const params=new URLSearchParams(window.location.search);
      if(params.get("news")==="1"){
        params.delete("news");
        const q=params.toString();
        window.history.replaceState(window.history.state,"",window.location.pathname+(q?"?"+q:"")+window.location.hash);
        openNews();
      }
    }catch{/* ignorieren */}
  },[newsLoaded,isAdmin]);// eslint-disable-line react-hooks/exhaustive-deps

  // ── Automatischer Reload beim Wochenwechsel wenn App in Vordergrund kommt ──
  useEffect(()=>{
    let lastWeekStart=getWeekStart();
    const handleVisibility=()=>{
      if(document.visibilityState==="visible"&&session){
        const currentWeekStart=getWeekStart();
        if(currentWeekStart!==lastWeekStart){
          lastWeekStart=currentWeekStart;
          loadAll(session.user.id,{background:true});loadNews(session.user.id,practiceRef.current?.id,{background:true});
        }
      }
    };
    document.addEventListener("visibilitychange",handleVisibility);
    return()=>document.removeEventListener("visibilitychange",handleVisibility);
  },[session]);// eslint-disable-line react-hooks/exhaustive-deps

  // Lädt alle Daten. Patienten, Übungen und Praxis sind Pflicht. Fällt eine der übrigen Abfragen aus, bleibt ihr letzter Stand stehen
  // und oben erscheint ein Hinweis, statt dass leere Listen wie "nichts vorhanden" aussehen (seit 110).
  // background = Aktualisierung ohne Zutun. Rückgabe: true, wenn neue Daten übernommen wurden.
  async function loadAll(userId,{background=false}={}) {
    if(!initialLoadDone.current)setLoading(true); // Vollbild-Loader nur beim ersten Laden (seit 058)
    const uid=userId;
    loadedFor.current=uid;lastLoad.current=Date.now();
    const before=writeState();
    const today=todayLocalStr(),weekStart=mondayStrOf(new Date()); // frisch je Aufruf – loadAll wird auch aus alten Closures gerufen (seit 083)
    const failed=new Set();
    const core=async(q)=>{const{data,error}=await withTimeout(q);if(error)throw error;return data;};
    const part=async(key,q)=>{
      try{return (await core(q))||[];}
      catch(e){failed.add(key);reportLoadError(e,"Laden "+key);return undefined;}
    };
    try{
      const [patData,exData,ps,logRows,emailRows,histRows,fbRows,svRows,sheetRows,eduRows]=await Promise.all([
        core(supabase.from("patients").select("*").order("name")),
        core(supabase.from("exercises").select("*").order("created_at")),
        core(supabase.from("practice_settings").select("*").eq("slug",PRACTICE_SLUG).maybeSingle()),
        part("logs",supabase.from("exercise_logs").select("*").gte("done_date",weekStart).lte("done_date",today)),
        part("emails",supabase.rpc("get_user_emails")),
        part("history",supabase.from("exercise_logs").select("exercise_id,done_date").eq("done",true).gte("done_date",addDaysStr(weekStart,-105)).order("done_date",{ascending:false})),
        part("feedback",supabase.from("exercise_feedback").select("*").order("created_at",{ascending:false})),
        part("surveys",supabase.from("outcome_surveys").select("*").order("created_at",{ascending:false})),
        part("sheets",supabase.from("education_sheets").select("*").order("is_global",{ascending:false}).order("title")),
        part("sheets",supabase.from("patient_education").select("*")),
      ]);
      // Diese Abfragen brauchen die Praxis-ID bzw. den Admin aus practice_settings
      const practiceId=ps?.id;
      const adminNow=!!(ps?.admin_user_id&&uid===ps.admin_user_id);
      const [planRows,planExRows,tmplRows,iconRows,mailRows,befundRows,authUser]=await Promise.all([
        part("plans",supabase.from("plan_templates").select("*").eq("practice_id",practiceId).order("created_at")),
        part("plans",supabase.from("plan_template_exercises").select("*").eq("practice_id",practiceId).order("sort_order")),
        part("templates",supabase.from("exercise_templates").select("*").eq("practice_id",practiceId).order("title")),
        part("icons",supabase.from("practice_icons").select("*").eq("admin_user_id",ps?.admin_user_id||uid).order("icon_key")),
        part("mail",supabase.from("settings").select("key,value").in("key",MAIL_LANGS.map(([l])=>mailKey(l))).eq("practice_id",practiceId)),
        adminNow?part("befund",supabase.from("assessments").select("patient_id").eq("practice_id",practiceId)):undefined,
        adminNow?null:withTimeout(supabase.auth.getUser()).then(r=>r.data?.user||null,()=>null),
      ]);

      // Ab hier keine Wartezeit mehr: entweder wird der ganze neue Stand übernommen oder nichts davon
      if(loadedFor.current!==uid)return false; // inzwischen abgemeldet oder anderes Konto
      const after=writeState();
      if(background&&(before.running||after.running||after.writes!==before.writes)){lastLoad.current=0;return false;} // währenddessen gespeichert: das Geladene kann schon überholt sein
      const put=(key,rows,apply)=>{if(rows.every(r=>r!==undefined)){apply(...rows);loadedKeys.current.add(key);}};

      // Praxis-Einstellungen anwenden, ungespeicherte Eingaben im Admin-Bereich bleiben stehen
      if(ps){
        if(!snap.current.practice||JSON.stringify(practiceRef.current)===snap.current.practice)applyPractice(ps);
        setIsAdmin(adminNow);
        if(!adminNow)setView(v=>(v==="therapist"||v==="admin")?"owner":v); // Besitzer landen immer auf Home (Fix 065)
        if(adminNow&&!initialLoadDone.current&&!sessionStorage.getItem("_adminLanded")){setView("therapist");setPracticeTab("assign");sessionStorage.setItem("_adminLanded","1");}
        // Browser-Tab-Titel + Favicon
        document.title=ps.practice_name||"FitFunDog";
        if(iconRows||!initialLoadDone.current){
          setPracticeIcons(iconRows||[]);
          document.querySelectorAll("link[rel*='icon']").forEach(el=>el.remove());
          const fav=document.createElement("link");
          fav.rel="icon";fav.type="image/png";
          // Icon: persönliche Wahl des Users wenn gesetzt, sonst Praxis-Default
          const userIconKey=localGet(`preferred_icon_${uid}`)||ps.icon_default||"icon-1";
          const userIcon=(iconRows||[]).find(i=>i.icon_key===userIconKey);
          fav.href=userIcon?`${ICON_BASE}${ps.icon_folder}/${userIcon.filename}`:(ps.logo_url||"/favicon.png");
          document.head.appendChild(fav);
        }
        initialLoadDone.current=true;
      }
      const pl=patData||[];
      setPatients(pl);
      setExercises(exData||[]);
      put("logs",[logRows],setDoneLogs);
      put("history",[histRows],setHistoryLogs);
      put("feedback",[fbRows],setFeedbacks);
      put("surveys",[svRows],setSurveys);
      put("emails",[emailRows],setUserEmails);
      put("templates",[tmplRows],setTemplates);
      put("sheets",[sheetRows,eduRows],(a,b)=>{setEduSheets(a);setPatientEdu(b);});
      put("plans",[planRows,planExRows],(a,b)=>{setPlanTemplates(a);setPlanTemplateExercises(b);});
      if(adminNow)put("befund",[befundRows],rows=>setBefundPatientIds(new Set(rows.map(r=>r.patient_id))));
      put("mail",[mailRows],rows=>{
        const next={};
        for(const[l]of MAIL_LANGS){
          let tpl={subject:"",body:""};
          try{const v=JSON.parse(rows.find(r=>r.key===mailKey(l))?.value||"{}");tpl={subject:v?.subject||"",body:v?.body||""};}catch{/* defekter Eintrag – leer lassen */}
          const old=snap.current.mail[l],cur=mailRef.current?.[l];
          if(old&&cur&&JSON.stringify(cur)!==old)next[l]=cur; // ungespeicherte Eingabe
          else{next[l]=tpl;snap.current.mail[l]=JSON.stringify(tpl);}
        }
        mailRef.current=next;
        setMailTemplates(next);
        setMailTemplateLoaded(true);
      });

      // Gewähltes Tier bleibt gewählt (seit 110), sonst das eigene bzw. das erste
      const ownerPat=(!adminNow&&pl.find(p=>p.user_id===uid))||pl[0]||null;
      setOwnerPatient(prev=>(prev&&pl.find(p=>p.id===prev.id))||ownerPat);
      setSelectedPatient(prev=>prev?pl.find(p=>p.id===prev.id)||null:null);
      if(authUser)setMustChangePassword(!!authUser.user_metadata?.must_change_password);

      const shown=[...failed].filter(k=>adminNow?k!=="icons":OWNER_PARTS.includes(k));
      setLoadIssue({missing:shown.filter(k=>!loadedKeys.current.has(k)),stale:shown.length>0});
      if(shown.length)lastLoad.current=0; // bei der nächsten Rückkehr gleich noch einmal versuchen
    }catch(e){
      if(loadedFor.current!==uid)return false;
      console.error("loadAll error",e);
      reportLoadError(e,"Laden");
      lastLoad.current=0;
      // Erstes Laden gescheitert → Fehlerseite mit "Erneut versuchen" (seit 081); später bleiben die vorhandenen Daten stehen, oben erscheint ein Hinweis
      if(!initialLoadDone.current)setLoadError(true);
      else setLoadIssue(v=>({...v,stale:true}));
      setLoading(false);
      return false;
    }
    setLoading(false);
    return true;
  }
  // "Erneut versuchen" im Hinweis oben
  const retryLoad=async()=>{
    setRetrying(true);
    await Promise.all([loadAll(session.user.id,{background:true}),newsFailed?loadNews(session.user.id,practice.id):null]);
    setRetrying(false);
  };

  const APP_QR = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAGMAAABjCAIAAAAAWSnCAAACl0lEQVR4nO2cSVIsMQwFgeAeHAiOCwfiJM3OG3UoUkMxReayvmvgxdO3LNn9eLvdHgTw9NMf8GdQKYpKUVSKolKU53jp5fVt8sTPj3c+mLzrPDAOTt61/lfoKYpKUe5E32EYR+fKVviQwXHM1v8GeoqiUpQs+g6JJ0veTp4cIzS5ktxO3hUht+spikpRUPRtkUyCERKGJEK30FMUlaJcGH0k1krxeBiu6XroKYpKUVD0DSeUJGMkd23Na8Pb9RRFpShZ9A2nmN6abispjYOH6CmKSlEer+u29xLOXv3kuuXeQU9RVIqS9ft6tfrSXWSqIqFaqmf2ip96iqJSlFrmmZhzGAi9Pl0vle2VevQURaUotZoncfKwWkIGb0Vx6cP0FEWlKNm6r1TKGG766rUn1pPSBD1FUSnKnegbVhSH9cz4nITeIpE80H2efVSKcifzTJK3UoK3FYaR3u3DroSeoqgUJZv7Dltlw61zB2RFWQp593luolIUdMbht1UmSx9WerKZ5wIqRUFzX2R43CC5qxdrpX/qLQn1FEWlKKjqUuK60sqwNd8bc9BTFJWioG57b/Yp7diMbO3YjN/TK7/oKYpKUaZz3zDhPFw3Z22hpygqRalF33p3b72pRzDzvBaVovzMGYeEXj2nNCZ5V4KeoqgUJTvj0CP52YdkcFyUJfTOAPbGHPQURaUoqN9H2Pr5iN6W7N5xjAMJQz1FUSkKOuMwrHIMN4Yl70ra5eTJcZpO0FMUlaLUThgN6e1YKyWlybviS0szpp6iqBTlW6OvtDEsWT+SK1s/53LQUxSVoqDoGzbReg0Ckh/2Ts72NrPpKYpKUdBelx4kr1sPn2HX3sxzAZWiXNjv+2foKYpKUVSKolIUlaJ8AU+BJ8XSknpWAAAAAElFTkSuQmCC";
  const BOOKING_QR = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAG8AAABvCAIAAABtpwk3AAADOUlEQVR4nO2cQbLUMAxE+RT34EBwXDgQJxl23mi+St16Saqg33LsxE6XFNuSMh+v1+tLgPj69AT+KaImSdQkiZokUZPkW/3p+4+fmzv++f3rs6Z659P5NNXLpfnUGzYTw580tkkSNUneePqh8dlK4zWSQ3lvg4bJ5dSTxjZJoiZJ5+mHxraXK7i38lafpd4P3pMeYpskUZNk5OkUEz/yVt5Jk7clkIhtkkRNkls9vXG6yS8HqekGBz/ENkmiJsnI0ykfmazXk726t8OfsHzS2CZJ1CTpPH0Zmj5IXvzIVdSTxjZJoibJx3WVM1K0TWpqhqjcsGk/xDZJoiZJl09v1seGZo/dMBli4vvSmu49V0NskyRqkmjndCl43vSRmry9uheRmzxFc8PYJknUJHnj6V6Z2aRzvarB8zWpz2GSAqidK7FNkqhJ8uac7oWnpOW1NtXRpUXZe894obl4+k1ETRK+GnbiPo0XTwpm8Jr25ankENskiZokWuVM42JSlMwrkq9jLYvuvMU95/SbiJoko3x642LL+Jt0ubQ3WEbaJ4NWYpskUZOki8g1SA61LGCTfJZy8EqybHcTNUm6iJwULjtQoTCvlqZBChV604htkkRNEq0a1guw1z7NEJNpeNv4yVSb40nW9LuJmiSjLNvy8LtMrE9uiEfjk09/nqhJouXTr0t/1yFuOF8vfT+792uJmiTbathl9HuyW/aO51TULvn0x4iaJFpErvY5SIG463xtWY9Xm5o7Z02/lqhJMlrTqciV9zGadOdlwa10VSW2SRI1SbQauUmp6uE6p/OgwvINsU2SqEliVsNKkW2v86TeZlnO2jRlTX+eqEnyzH/O4DUwFaq2R3q9xDZJoibJmzV9md5qvnlZ1sA0Yy3j815RbiW2SRI1Sbrd+zKr5X38UvtMPrSZDCpNw3vdxTZJoiaJGXs/UOGyBq8irjL5/k4aPbv3a4maJFpEzkNKnHln8Ovq8KXXQmyTJGqS3OHpHstv4pb1P8myPU/UJNGqYSUm4Wsv5+6t15M+y2hkbJMkapJoX61KUKf7SYCdStl7ybVDbJMkapJcmE//D4ltkkRNkqhJEjVJoibJXzC48S/M7p3rAAAAAElFTkSuQmCC";
  const LOGO_BLACK = "data:image/svg+xml;base64,PD94bWwgdmVyc2lvbj0iMS4wIiBlbmNvZGluZz0iVVRGLTgiIHN0YW5kYWxvbmU9Im5vIj8+CjwhLS0gQ3JlYXRlZCB3aXRoIElua3NjYXBlIChodHRwOi8vd3d3Lmlua3NjYXBlLm9yZy8pIC0tPgoKPHN2ZwogICB3aWR0aD0iMjk3bW0iCiAgIGhlaWdodD0iMjEwbW0iCiAgIHZpZXdCb3g9IjAgMCAyOTcgMjEwIgogICB2ZXJzaW9uPSIxLjEiCiAgIGlkPSJzdmc1IgogICB4bWw6c3BhY2U9InByZXNlcnZlIgogICBpbmtzY2FwZTp2ZXJzaW9uPSIxLjIgKGRjMmFlZGEsIDIwMjItMDUtMTUpIgogICBzb2RpcG9kaTpkb2NuYW1lPSJMb2dvIEZpdCBGdW4gRG9nLVZla3RvciBzY2h3YXJ6Mi5zdmciCiAgIGlua3NjYXBlOmV4cG9ydC1maWxlbmFtZT0iTG9nbyBGaXQgRnVuIERvZy1WZWt0b3Igc2Nod2FyejMucG5nIgogICBpbmtzY2FwZTpleHBvcnQteGRwaT0iOTYiCiAgIGlua3NjYXBlOmV4cG9ydC15ZHBpPSI5NiIKICAgeG1sbnM6aW5rc2NhcGU9Imh0dHA6Ly93d3cuaW5rc2NhcGUub3JnL25hbWVzcGFjZXMvaW5rc2NhcGUiCiAgIHhtbG5zOnNvZGlwb2RpPSJodHRwOi8vc29kaXBvZGkuc291cmNlZm9yZ2UubmV0L0RURC9zb2RpcG9kaS0wLmR0ZCIKICAgeG1sbnM9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIgogICB4bWxuczpzdmc9Imh0dHA6Ly93d3cudzMub3JnLzIwMDAvc3ZnIj48c29kaXBvZGk6bmFtZWR2aWV3CiAgICAgaWQ9Im5hbWVkdmlldzciCiAgICAgcGFnZWNvbG9yPSIjN2U3ZTdlIgogICAgIGJvcmRlcmNvbG9yPSIjOWQ5ZDlkIgogICAgIGJvcmRlcm9wYWNpdHk9IjEiCiAgICAgaW5rc2NhcGU6c2hvd3BhZ2VzaGFkb3c9IjAiCiAgICAgaW5rc2NhcGU6cGFnZW9wYWNpdHk9IjAiCiAgICAgaW5rc2NhcGU6cGFnZWNoZWNrZXJib2FyZD0iZmFsc2UiCiAgICAgaW5rc2NhcGU6ZGVza2NvbG9yPSIjNzE3MTcxIgogICAgIGlua3NjYXBlOmRvY3VtZW50LXVuaXRzPSJtbSIKICAgICBzaG93Z3JpZD0iZmFsc2UiCiAgICAgaW5rc2NhcGU6em9vbT0iMC40MDg0NzA3NyIKICAgICBpbmtzY2FwZTpjeD0iNjE5LjM4MzM2IgogICAgIGlua3NjYXBlOmN5PSI1MjguODAxNjEiCiAgICAgaW5rc2NhcGU6d2luZG93LXdpZHRoPSIxMzQ0IgogICAgIGlua3NjYXBlOndpbmRvdy1oZWlnaHQ9Ijc4NCIKICAgICBpbmtzY2FwZTp3aW5kb3cteD0iMCIKICAgICBpbmtzY2FwZTp3aW5kb3cteT0iMjUiCiAgICAgaW5rc2NhcGU6d2luZG93LW1heGltaXplZD0iMCIKICAgICBpbmtzY2FwZTpjdXJyZW50LWxheWVyPSJsYXllcjEiIC8+PGRlZnMKICAgICBpZD0iZGVmczIiIC8+PGcKICAgICBpbmtzY2FwZTpsYWJlbD0iRWJlbmUgMSIKICAgICBpbmtzY2FwZTpncm91cG1vZGU9ImxheWVyIgogICAgIGlkPSJsYXllcjEiCiAgICAgc3R5bGU9ImRpc3BsYXk6aW5saW5lIj48ZwogICAgICAgaWQ9ImcyOTEiCiAgICAgICBzdHlsZT0iZGlzcGxheTppbmxpbmU7ZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxIgogICAgICAgdHJhbnNmb3JtPSJtYXRyaXgoMC4zMzA3OTg4MiwwLDAsMC4zMzA3OTg4MiwxNDIuODI2MDEsMjQxLjgzOTkpIgogICAgICAgaW5rc2NhcGU6ZXhwb3J0LWZpbGVuYW1lPSJnMjkxLnBuZyIKICAgICAgIGlua3NjYXBlOmV4cG9ydC14ZHBpPSI5NiIKICAgICAgIGlua3NjYXBlOmV4cG9ydC15ZHBpPSI5NiI+PGcKICAgICAgICAgaWQ9Imc3NDczIgogICAgICAgICB0cmFuc2Zvcm09Im1hdHJpeCgwLjk5MzIwMDU5LDAsMCwwLjk5MzIwMDU5LDEzNjEuNTA1NiwyNzguMDQwNikiCiAgICAgICAgIHN0eWxlPSJkaXNwbGF5OmlubGluZTtmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjEiPjxnCiAgICAgICAgICAgaWQ9Imc3NTUzIgogICAgICAgICAgIHN0eWxlPSJkaXNwbGF5OmlubGluZTtmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjEiPjxwYXRoCiAgICAgICAgICAgICBzdHlsZT0iZGlzcGxheTppbmxpbmU7ZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZS13aWR0aDowLjI2NDU4MyIKICAgICAgICAgICAgIGQ9Im0gLTE0NTEuNjUxMSwtNTEzLjI3NDQ0IGMgMC4xODE5LC0wLjA3MzQgMC40Nzk1LC0wLjA3MzQgMC42NjE0LDAgMC4xODE5LDAuMDczNCAwLjAzMywwLjEzMzQ2IC0wLjMzMDcsMC4xMzM0NiAtMC4zNjM4LDAgLTAuNTEyNiwtMC4wNjAxIC0wLjMzMDcsLTAuMTMzNDYgeiBtIC01OS4yNjY3LC0yMS43MTcwNSBjIDEuMDU1LC0wLjA1MDIgMi43ODE0LC0wLjA1MDIgMy44MzY1LDAgMS4wNTUsMC4wNTAyIDAuMTkxOCwwLjA5MTMgLTEuOTE4MywwLjA5MTMgLTIuMTEsMCAtMi45NzMyLC0wLjA0MTEgLTEuOTE4MiwtMC4wOTEzIHogbSAxMTAuNjYyLC0xLjc4NzkzIGMgMC40OTM2LC0wLjUwOTMyIDAuOTU3MSwtMC45MjYwNCAxLjAyOTgsLTAuOTI2MDQgMC4wNzMsMCAtMC4yNzE2LDAuNDE2NzIgLTAuNzY1MiwwLjkyNjA0IC0wLjQ5MzcsMC41MDkzMyAtMC45NTcxLDAuOTI2MDUgLTEuMDI5OSwwLjkyNjA1IC0wLjA3MywwIDAuMjcxNiwtMC40MTY3MiAwLjc2NTMsLTAuOTI2MDUgeiBtIC0xMzAuOTAyNiwtMC4zMTQ2NiBjIDAuMjU0NiwtMC4wNjY2IDAuNjcxNCwtMC4wNjY2IDAuOTI2LDAgMC4yNTQ3LDAuMDY2NSAwLjA0NiwwLjEyMDk5IC0wLjQ2MywwLjEyMDk5IC0wLjUwOTMsMCAtMC43MTc3LC0wLjA1NDUgLTAuNDYzLC0wLjEyMDk5IHogbSA4OC4wMjU5LC02MC4zNDEwNyAtMC45MTE5LC0wLjk5MjE4IDAuOTkyMiwwLjkxMTggYyAwLjkyMzUsMC44NDg2OCAxLjExMzksMS4wNzI1NyAwLjkxMTgsMS4wNzI1NyAtMC4wNDQsMCAtMC40OTA3LC0wLjQ0NjQ4IC0wLjk5MjEsLTAuOTkyMTkgeiBtIDcuNTM4MiwtMy44MzY0NSAtMC43NzcxLC0wLjg1OTkgMC44NTk5LDAuNzc3MTEgYyAwLjgwMTUsMC43MjQzNyAwLjk4MTUsMC45NDI2OCAwLjc3NzEsMC45NDI2OCAtMC4wNDYsMCAtMC40MzI1LC0wLjM4Njk1IC0wLjg1OTksLTAuODU5ODkgeiBtIC0xMi4xNzk0LC0xLjA1ODM0IC0wLjUwNCwtMC41OTUzMSAwLjU5NTMsMC41MDQwMyBjIDAuNTU5NSwwLjQ3MzY2IDAuNzE1OCwwLjY4NjYgMC41MDQxLDAuNjg2NiAtMC4wNSwwIC0wLjMxODIsLTAuMjY3ODkgLTAuNTk1NCwtMC41OTUzMiB6IG0gNi44NzkyLC00LjQ5NzkxIC0wLjUwNCwtMC41OTUzMiAwLjU5NTMsMC41MDQwMyBjIDAuNTU5NCwwLjQ3MzY2IDAuNzE1NywwLjY4NjYgMC41MDQsMC42ODY2IC0wLjA1LDAgLTAuMzE4MSwtMC4yNjc4OSAtMC41OTUzLC0wLjU5NTMxIHogbSAtMjMwLjgyMzgsLTk3LjE2ODIzIGMgMC45Mzc1LC0wLjk0NTg5IDEuNzY0LC0xLjcxOTggMS44MzY4LC0xLjcxOTggMC4wNzMsMCAtMC42MzQ4LDAuNzczOTEgLTEuNTcyMiwxLjcxOTggLTAuOTM3NSwwLjk0NTg4IC0xLjc2NDEsMS43MTk3OSAtMS44MzY4LDEuNzE5NzkgLTAuMDczLDAgMC42MzQ3LC0wLjc3MzkxIDEuNTcyMiwtMS43MTk3OSB6IG0gMTcwLjkwMDgsLTIyLjAyNjU3IC0wLjY0MTQsLTAuNzI3NiAwLjcyNzYsMC42NDE0MyBjIDAuNDAwMSwwLjM1Mjc5IDAuNzI3NiwwLjY4MDIxIDAuNzI3NiwwLjcyNzYxIDAsMC4yMDc1IC0wLjIxNDMsMC4wMzg2IC0wLjgxMzgsLTAuNjQxNDQgeiBtIC0xMjYuNDUwOCwtMjIuMTA5MzUgYyAwLC0wLjA0NTUgMC4zODY5LC0wLjQzMjQ5IDAuODU5OSwtMC44NTk5IGwgMC44NTk5LC0wLjc3NzEgLTAuNzc3MSwwLjg1OTkgYyAtMC43MjQ0LDAuODAxNTQgLTAuOTQyNywwLjk4MTUxIC0wLjk0MjcsMC43NzcxIHogbSAyNi40NTgzLC0xMTUuMzU4MzMgYyAwLC0wLjA0NTUgMC4zODcsLTAuNDMyNDkgMC44NTk5LC0wLjg1OTkgbCAwLjg1OTksLTAuNzc3MSAtMC43NzcxLDAuODU5ODkgYyAtMC43MjQ0LDAuODAxNTQgLTAuOTQyNywwLjk4MTUxIC0wLjk0MjcsMC43NzcxMSB6IgogICAgICAgICAgICAgaWQ9InBhdGg3NDg3IiAvPjxwYXRoCiAgICAgICAgICAgICBzdHlsZT0iZGlzcGxheTppbmxpbmU7ZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZS13aWR0aDowLjI2NDU4MyIKICAgICAgICAgICAgIGQ9Im0gLTE3MzYuMjEwNSwtNDg2LjU3NDczIGMgMzAuOTU5NiwtMC4wMzcgODEuNjIwNiwtMC4wMzcgMTEyLjU4MDIsMCAzMC45NTk2LDAuMDM3MSA1LjYyOSwwLjA2NzQgLTU2LjI5MDEsMC4wNjc0IC02MS45MTkxLDAgLTg3LjI0OTcsLTAuMDMwMyAtNTYuMjkwMSwtMC4wNjc0IHogbSAyMjIuMjUsLTQ4LjQwMjY5IGMgMC4yNTQ3LC0wLjA2NjYgMC42NzE0LC0wLjA2NjYgMC45MjYsMCAwLjI1NDcsMC4wNjY1IDAuMDQ2LDAuMTIxIC0wLjQ2MywwLjEyMSAtMC41MDkzLDAgLTAuNzE3NywtMC4wNTQ1IC0wLjQ2MywtMC4xMjEgeiBtIC0xOC4zODg1LC0yLjEwOTUyIGMgMC4xODE5LC0wLjA3MzQgMC40Nzk1LC0wLjA3MzQgMC42NjE0LDAgMC4xODE5LDAuMDczNCAwLjAzMywwLjEzMzQ2IC0wLjMzMDcsMC4xMzM0NiAtMC4zNjM4LDAgLTAuNTEyNiwtMC4wNjAxIC0wLjMzMDcsLTAuMTMzNDYgeiBtIDEyNi40MDQ2LC01LjM4MTAyIGMgMC4yNjM0LC0wLjI5MTA0IDAuNTM4NSwtMC41MjkxNiAwLjYxMTIsLTAuNTI5MTYgMC4wNzMsMCAtMC4wODMsMC4yMzgxMiAtMC4zNDY2LDAuNTI5MTYgLTAuMjYzNCwwLjI5MTA0IC0wLjUzODQsMC41MjkxNyAtMC42MTEyLDAuNTI5MTcgLTAuMDczLDAgMC4wODMsLTAuMjM4MTMgMC4zNDY2LC0wLjUyOTE3IHogbSAtMzUuNzQzOCwtNTMuNTExOTggLTAuNTA0MSwtMC41OTUzMSAwLjU5NTMsMC41MDQwMyBjIDAuNTU5NSwwLjQ3MzY2IDAuNzE1OCwwLjY4NjYgMC41MDQxLDAuNjg2NiAtMC4wNSwwIC0wLjMxODEsLTAuMjY3ODkgLTAuNTk1MywtMC41OTUzMiB6IG0gNC42MzUzLC02Ljc0Njg3IC0wLjY0MTUsLTAuNzI3NjEgMC43Mjc2LDAuNjQxNDMgYyAwLjY4MDEsMC41OTk1MiAwLjg0OSwwLjgxMzc4IDAuNjQxNSwwLjgxMzc4IC0wLjA0NywwIC0wLjM3NDgsLTAuMzI3NDIgLTAuNzI3NiwtMC43Mjc2IHogbSAtMjI5LjEwOTIsLTk1LjQ0ODQ0IGMgMC40OTM3LC0wLjUwOTMyIDAuOTU3MSwtMC45MjYwNCAxLjAyOTksLTAuOTI2MDQgMC4wNzMsMCAtMC4yNzE2LDAuNDE2NzIgLTAuNzY1MywwLjkyNjA0IC0wLjQ5MzYsMC41MDkzMiAtMC45NTcxLDAuOTI2MDQgLTEuMDI5OCwwLjkyNjA0IC0wLjA3MywwIDAuMjcxNiwtMC40MTY3MiAwLjc2NTIsLTAuOTI2MDQgeiBtIDEwNi44NzE3LC01Mi45ODI4MSAtMC42NDE1LC0wLjcyNzYxIDAuNzI3NiwwLjY0MTQzIGMgMC42ODAxLDAuNTk5NTIgMC44NDksMC44MTM3OCAwLjY0MTUsMC44MTM3OCAtMC4wNDcsMCAtMC4zNzQ4LC0wLjMyNzQyIC0wLjcyNzYsLTAuNzI3NiB6IG0gLTczLjEzNzMsLTMuMjQxMTUgYyAwLjU2ODQsLTAuNTgyMDggMS4wOTMsLTEuMDU4MzMgMS4xNjU3LC0xLjA1ODMzIDAuMDczLDAgLTAuMzMyNywwLjQ3NjI1IC0wLjkwMTEsMS4wNTgzMyAtMC41Njg0LDAuNTgyMDggLTEuMDkzLDEuMDU4MzMgLTEuMTY1NywxLjA1ODMzIC0wLjA3MywwIDAuMzMyNywtMC40NzYyNSAwLjkwMTEsLTEuMDU4MzMgeiBtIDI3LjE3MTQsLTc1LjAwOTM3IGMgMC4wMSwtMC40MzY1NyAwLjA2NSwtMC41ODMxMyAwLjEzMTgsLTAuMzI1NyAwLjA2NywwLjI1NzQzIDAuMDYzLDAuNjE0NjIgLTAuMDEsMC43OTM3NSAtMC4wNzIsMC4xNzkxMyAtMC4xMjczLC0wLjAzMTUgLTAuMTIxOSwtMC40NjgwNSB6IG0gMTAuNjY0LC0yOC45NzE4OCBjIDAuMjYzNCwtMC4yOTEwNCAwLjUzODQsLTAuNTI5MTcgMC42MTEyLC0wLjUyOTE3IDAuMDczLDAgLTAuMDgzLDAuMjM4MTMgLTAuMzQ2NiwwLjUyOTE3IC0wLjI2MzQsMC4yOTEwNCAtMC41Mzg0LDAuNTI5MTcgLTAuNjExMiwwLjUyOTE3IC0wLjA3MywwIDAuMDgzLC0wLjIzODEzIDAuMzQ2NiwtMC41MjkxNyB6IgogICAgICAgICAgICAgaWQ9InBhdGg3NDg1IiAvPjxwYXRoCiAgICAgICAgICAgICBzdHlsZT0iZGlzcGxheTppbmxpbmU7ZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZS13aWR0aDowLjI2NDU4MyIKICAgICAgICAgICAgIGQ9Im0gLTE0NDAuNjI5OSwtNTk0LjkyMTYgLTAuNTA0LC0wLjU5NTMyIDAuNTk1MywwLjUwNDA0IGMgMC41NTk0LDAuNDczNjUgMC43MTU3LDAuNjg2NTkgMC41MDQsMC42ODY1OSAtMC4wNSwwIC0wLjMxODEsLTAuMjY3ODkgLTAuNTk1MywtMC41OTUzMSB6IG0gLTY1Ljk4ODQsLTEyNS40Nzg2NSBjIC0wLjY0MjcsLTAuNjU0ODQgLTEuMTA5LC0xLjE5MDYzIC0xLjAzNjIsLTEuMTkwNjMgMC4wNzMsMCAwLjY1ODEsMC41MzU3OSAxLjMwMDgsMS4xOTA2MyAwLjY0MjYsMC42NTQ4NCAxLjEwODksMS4xOTA2MiAxLjAzNjIsMS4xOTA2MiAtMC4wNzMsMCAtMC42NTgxLC0wLjUzNTc4IC0xLjMwMDgsLTEuMTkwNjIgeiIKICAgICAgICAgICAgIGlkPSJwYXRoNzQ4MyIgLz48cGF0aAogICAgICAgICAgICAgc3R5bGU9ImRpc3BsYXk6aW5saW5lO2ZpbGw6IzAwMDAwMDtmaWxsLW9wYWNpdHk6MTtzdHJva2Utd2lkdGg6MC4yNjQ1ODMiCiAgICAgICAgICAgICBkPSJtIC0xNTE0Ljg4NjUsLTUyNy4wMzI3NyBjIDAuMTgxOSwtMC4wNzM0IDAuNDc5NSwtMC4wNzM0IDAuNjYxNCwwIDAuMTgxOSwwLjA3MzQgLTAuMDgsMC4wNTkzIC0wLjQ0MzMsMC4wMzI1IC0wLjM2NzYsLTAuMDI3MiAtMC40LDAuMDQwOCAtMC4yMTgxLC0wLjAzMjUgeiBtIC0xMjguNzg2LC0xODguMzQwNCBjIDAuMzQxOCwtMC4zNjM4IDAuNjgxLC0wLjY2MTQ2IDAuNzUzNywtMC42NjE0NiAwLjA3MywwIC0wLjE0NzMsMC4yOTc2NiAtMC40ODkxLDAuNjYxNDYgLTAuMzQxOCwwLjM2MzgxIC0wLjY4MDksMC42NjE0NiAtMC43NTM3LDAuNjYxNDYgLTAuMDczLDAgMC4xNDczLC0wLjI5NzY1IDAuNDg5MSwtMC42NjE0NiB6IG0gNTEuMjYzLC0xNTIuNDQyOTQgYyAwLjE4MTksLTAuMDczNCAwLjQ3OTYsLTAuMDczNCAwLjY2MTUsMCAwLjE4MTksMC4wNzM0IDAuMDMzLDAuMTMzNDYgLTAuMzMwNywwLjEzMzQ2IC0wLjM2MzgsMCAtMC41MTI3LC0wLjA2MDEgLTAuMzMwOCwtMC4xMzM0NiB6IgogICAgICAgICAgICAgaWQ9InBhdGg3NDgxIgogICAgICAgICAgICAgc29kaXBvZGk6bm9kZXR5cGVzPSJzc3Nzc3Nzc3Nzc3NzIiAvPjxwYXRoCiAgICAgICAgICAgICBzdHlsZT0iZGlzcGxheTppbmxpbmU7ZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZS13aWR0aDowLjI2NDU4MyIKICAgICAgICAgICAgIGQ9Im0gLTE3MjguMjczLC00OTQuNTEyMjMgYyAyNy45MDM2LC0wLjAzNzEgNzMuNTY0MSwtMC4wMzcxIDEwMS40Njc3LDAgMjcuOTAzNiwwLjAzNzEgNS4wNzM0LDAuMDY3NSAtNTAuNzMzOCwwLjA2NzUgLTU1LjgwNzMsMCAtNzguNjM3NSwtMC4wMzA0IC01MC43MzM5LC0wLjA2NzUgeiBtIDIxNC43MTI1LC0zMi41MzI0NSBjIDAuMzI5MSwtMC4wNjMzIDAuODA1MywtMC4wNjA5IDEuMDU4MywwLjAwNSAwLjI1MjksMC4wNjYyIC0wLjAxNiwwLjExODAxIC0wLjU5ODQsMC4xMTUwNyAtMC41ODIxLC0wLjAwMyAtMC43ODkxLC0wLjA1NzEgLTAuNDU5OSwtMC4xMjA0MSB6IG0gNC4yMjQzLC0wLjAwNCBjIDAuNDY5NywtMC4wNTg0IDEuMzAzMSwtMC4wNTk0IDEuODUyMSwtMC4wMDMgMC41NDg5LDAuMDU3MyAwLjE2NDYsMC4xMDUwOSAtMC44NTQsMC4xMDYyOCAtMS4wMTg3LDAgLTEuNDY3OCwtMC4wNDU3IC0wLjk5ODEsLTAuMTA0MTQgeiBtIC0yMi43NDgzLC0yLjEwMDk1IGMgMC4xODE5LC0wLjA3MzQgMC40Nzk2LC0wLjA3MzQgMC42NjE1LDAgMC4xODE5LDAuMDczNCAwLjAzMywwLjEzMzQ1IC0wLjMzMDcsMC4xMzM0NSAtMC4zNjM4LDAgLTAuNTEyNywtMC4wNjAxIC0wLjMzMDgsLTAuMTMzNDUgeiBtIC0zNC4wNjUxLC03LjM2NTUgYyAwLjM0MTgsLTAuMzYzOCAwLjY4MSwtMC42NjE0NiAwLjc1MzcsLTAuNjYxNDYgMC4wNzMsMCAtMC4xNDczLDAuMjk3NjYgLTAuNDg5MSwwLjY2MTQ2IC0wLjM0MTgsMC4zNjM4IC0wLjY4MDksMC42NjE0NiAtMC43NTM3LDAuNjYxNDYgLTAuMDczLDAgMC4xNDc0LC0wLjI5NzY2IDAuNDg5MSwtMC42NjE0NiB6IG0gNC41NjkxLC0xMC44OTg5OCBjIDAuMjU3NSwtMC4wNjcxIDAuNjE0NywtMC4wNjI3IDAuNzkzOCwwLjAxIDAuMTc5MSwwLjA3MjUgLTAuMDMxLDAuMTI3MzQgLTAuNDY4MSwwLjEyMTk3IC0wLjQzNjUsLTAuMDA1IC0wLjU4MzEsLTAuMDY0NyAtMC4zMjU3LC0wLjEzMTc5IHogbSAxNTguNDY1OCwtMC40NzgxMSBjIDAuMDEsLTAuNDM2NTYgMC4wNjUsLTAuNTgzMTEgMC4xMzE4LC0wLjMyNTcgMC4wNjcsMC4yNTc0NCAwLjA2MywwLjYxNDYzIC0wLjAxLDAuNzkzNzUgLTAuMDcyLDAuMTc5MTUgLTAuMTI3MywtMC4wMzE1IC0wLjEyMTksLTAuNDY4MDUgeiBtIC00MS43NDg1LC01MS41Mjc2IC0wLjUwNDEsLTAuNTk1MzEgMC41OTUzLDAuNTA0MDMgYyAwLjU1OTUsMC40NzM2NiAwLjcxNTgsMC42ODY1OSAwLjUwNDEsMC42ODY1OSAtMC4wNSwwIC0wLjMxODEsLTAuMjY3ODkgLTAuNTk1MywtMC41OTUzMSB6IG0gMTAuODQ3OSwwIC0wLjUwNDEsLTAuNTk1MzEgMC41OTU0LDAuNTA0MDMgYyAwLjU1OTQsMC40NzM2NiAwLjcxNTcsMC42ODY1OSAwLjUwNCwwLjY4NjU5IC0wLjA1LDAgLTAuMzE4MSwtMC4yNjc4OSAtMC41OTUzLC0wLjU5NTMxIHogbSAtNS44MjA5LC02LjA4NTQyIC0wLjUwNCwtMC41OTUzMSAwLjU5NTMsMC41MDQwMyBjIDAuNTU5NSwwLjQ3MzY2IDAuNzE1OCwwLjY4NjYgMC41MDQxLDAuNjg2NiAtMC4wNSwwIC0wLjMxODIsLTAuMjY3ODkgLTAuNTk1NCwtMC41OTUzMiB6IE0gLTE2MTMuMTkzOCwtODI5LjE0NCBjIDAuMDEsLTAuNDM2NTYgMC4wNjUsLTAuNTgzMTMgMC4xMzE4LC0wLjMyNTcgMC4wNjcsMC4yNTc0NCAwLjA2MywwLjYxNDYyIC0wLjAxLDAuNzkzNzUgLTAuMDcyLDAuMTc5MTQgLTAuMTI3MywtMC4wMzE1IC0wLjEyMTksLTAuNDY4MDUgeiIKICAgICAgICAgICAgIGlkPSJwYXRoNzQ3OSIgLz48cGF0aAogICAgICAgICAgICAgc3R5bGU9ImRpc3BsYXk6aW5saW5lO2ZpbGw6IzAwMDAwMDtmaWxsLW9wYWNpdHk6MTtzdHJva2Utd2lkdGg6MC4yNjQ1ODMiCiAgICAgICAgICAgICBkPSJtIC0xNDUxLjc3ODQsLTUyMS4yMjAwNiBjIDAuMjU3NCwtMC4wNjcxIDAuNjE0NiwtMC4wNjI3IDAuNzkzOCwwLjAxIDAuMTc5MSwwLjA3MjUgLTAuMDMyLDAuMTI3MzQgLTAuNDY4MSwwLjEyMTk3IC0wLjQzNjYsLTAuMDA1IC0wLjU4MzEsLTAuMDY0NyAtMC4zMjU3LC0wLjEzMTc5IHogbSAtNTkuOTMzMSwtNS44MjQyIGMgMC4zMjc0LC0wLjA2MzEgMC44NjMyLC0wLjA2MzEgMS4xOTA2LDAgMC4zMjc0LDAuMDYzIDAuMDYsMC4xMTQ2NSAtMC41OTUzLDAuMTE0NjUgLTAuNjU0OSwwIC0wLjkyMjgsLTAuMDUxNiAtMC41OTUzLC0wLjExNDY1IHogbSA1LjQyMzksMC4wMDQgYyAwLjI1NDcsLTAuMDY2NiAwLjY3MTQsLTAuMDY2NiAwLjkyNjEsMCAwLjI1NDYsMC4wNjY1IDAuMDQ2LDAuMTIwOTkgLTAuNDYzMSwwLjEyMDk5IC0wLjUwOTMsMCAtMC43MTc2LC0wLjA1NDQgLTAuNDYzLC0wLjEyMDk5IHogbSAtMjQuNjAxMiwtMi4xMTc2NSBjIDAuMjU3NCwtMC4wNjcxIDAuNjE0NiwtMC4wNjI3IDAuNzkzNywwLjAxIDAuMTc5MiwwLjA3MjUgLTAuMDMxLDAuMTI3MzQgLTAuNDY4LDAuMTIxOTcgLTAuNDM2NiwtMC4wMDUgLTAuNTgzMSwtMC4wNjQ3IC0wLjMyNTcsLTAuMTMxNzkgeiBtIDEzMC41MDA3LC03Ljc1NDA0IGMgMC41Njg0LC0wLjU4MjA4IDEuMDkzLC0xLjA1ODMzIDEuMTY1NywtMS4wNTgzMyAwLjA3MywwIC0wLjMzMjcsMC40NzYyNSAtMC45MDExLDEuMDU4MzMgLTAuNTY4NCwwLjU4MjA5IC0xLjA5MywxLjA1ODM0IC0xLjE2NTcsMS4wNTgzNCAtMC4wNzMsMCAwLjMzMjcsLTAuNDc2MjUgMC45MDExLC0xLjA1ODM0IHogbSAtMzcuODYwNiwtNTUuNjI4NjQgLTAuNTA0LC0wLjU5NTMyIDAuNTk1MywwLjUwNDA0IGMgMC41NTk1LDAuNDczNjUgMC43MTU4LDAuNjg2NTkgMC41MDQxLDAuNjg2NTkgLTAuMDUsMCAtMC4zMTgyLC0wLjI2Nzg5IC0wLjU5NTQsLTAuNTk1MzEgeiBtIC01LjE0ODQsLTUuNDIzOTYgLTAuOTExOCwtMC45OTIxOSAwLjk5MjEsMC45MTE4MSBjIDAuOTIzNiwwLjg0ODY4IDEuMTEzOSwxLjA3MjU3IDAuOTExOSwxLjA3MjU3IC0wLjA0NCwwIC0wLjQ5MDcsLTAuNDQ2NDkgLTAuOTkyMiwtMC45OTIxOSB6IG0gOC4wNjc0LC0yLjc3ODEzIC0wLjc3NzIsLTAuODU5ODkgMC44NTk5LDAuNzc3MTEgYyAwLjgwMTYsMC43MjQzNyAwLjk4MTYsMC45NDI2OCAwLjc3NzEsMC45NDI2OCAtMC4wNDUsMCAtMC40MzI0LC0wLjM4Njk1IC0wLjg1OTgsLTAuODU5OSB6IG0gLTUuNTY0OCwtNS44MjA4MyAtMC41MDQsLTAuNTk1MzEgMC41OTUzLDAuNTA0MDMgYyAwLjU1OTQsMC40NzM2NiAwLjcxNTcsMC42ODY1OSAwLjUwNCwwLjY4NjU5IC0wLjA1LDAgLTAuMzE4MSwtMC4yNjc4OSAtMC41OTUzLC0wLjU5NTMxIHogbSAtMjMyLjY3NTksLTk1LjI1NjYyIGMgMCwtMC4wNCAwLjkyMjcsLTAuOTYyNzYgMi4wNTA1LC0yLjA1MDUyIGwgMi4wNTA1LC0xLjk3Nzc2IC0xLjk3NzcsMi4wNTA1MiBjIC0xLjgzNjksMS45MDQ0OCAtMi4xMjMzLDIuMTcxMjUgLTIuMTIzMywxLjk3Nzc2IHogbSAyMy40MTU2LC0xOC4xODM0OSBjIDAuMjYzNCwtMC4yOTEwNCAwLjUzODQsLTAuNTI5MTYgMC42MTEyLC0wLjUyOTE2IDAuMDczLDAgLTAuMDgzLDAuMjM4MTIgLTAuMzQ2NiwwLjUyOTE2IC0wLjI2MzQsMC4yOTEwNSAtMC41Mzg0LDAuNTI5MTcgLTAuNjExMiwwLjUyOTE3IC0wLjA3MywwIDAuMDgzLC0wLjIzODEyIDAuMzQ2NiwtMC41MjkxNyB6IG0gMS44NTIxLC0xLjg1MjA4IGMgMC4yNjM0LC0wLjI5MTA0IDAuNTM4NCwtMC41MjkxNyAwLjYxMTIsLTAuNTI5MTcgLTAuMTc1NCwwLjQ0NjU3IC0wLjU0MzEsMC43NTk3NiAtMC45NTc4LDEuMDU4MzQgLTAuMDczLDAgMC4wODMsLTAuMjM4MTMgMC4zNDY2LC0wLjUyOTE3IHogbSAxNDcuMjQwNiwtNC4xMDEwNCBjIC0wLjY0MjYsLTAuNjU0ODQgLTEuMTA4OSwtMS4xOTA2MyAtMS4wMzYyLC0xLjE5MDYzIDAuMDczLDAgMC42NTgxLDAuNTM1NzkgMS4zMDA4LDEuMTkwNjMgMC42NDI3LDAuNjU0ODQgMS4xMDksMS4xOTA2MiAxLjAzNjIsMS4xOTA2MiAtMC4wNzMsMCAtMC42NTgxLC0wLjUzNTc4IC0xLjMwMDgsLTEuMTkwNjIgeiBtIC0xMjIuODk4OSwtMjUuNTMyMjkgYyAwLjI2MzQsLTAuMjkxMDQgMC41Mzg0LC0wLjUyOTE3IDAuNjExMiwtMC41MjkxNyAwLjA3MywwIC0wLjA4MywwLjIzODEzIC0wLjM0NjYsMC41MjkxNyAtMC4yNjM0LDAuMjkxMDQgLTAuNTM4NSwwLjUyOTE2IC0wLjYxMTIsMC41MjkxNiAtMC4wNzMsMCAwLjA4MywtMC4yMzgxMiAwLjM0NjYsLTAuNTI5MTYgeiBtIC0xMC4wNTQyLC0xLjA1ODM0IGMgMC4yNjM0LC0wLjI5MTA0IDAuNTM4NCwtMC41MjkxNiAwLjYxMTIsLTAuNTI5MTYgMC4wNzMsMCAtMC4wODMsMC4yMzgxMiAtMC4zNDY2LDAuNTI5MTYgLTAuMjYzNCwwLjI5MTA1IC0wLjUzODQsMC41MjkxNyAtMC42MTEyLDAuNTI5MTcgLTAuMDczLDAgMC4wODMsLTAuMjM4MTIgMC4zNDY2LC0wLjUyOTE3IHogbSA0OS4xODc0LC0xMTEuNzIwMzEgLTAuNTA0MSwtMC41OTUzMSAwLjQ0MDEsMC40NDY5OCBjIDAuMzI3NCwwLjI3NzIxIDAuNzUwNiwwLjYwMjE1IDAuNzUwNiwwLjY1MjM2IDAsMC4yMTE3MyAtMC4yMTMsMC4wNTU0IC0wLjY4NjYsLTAuNTA0MDMgeiIKICAgICAgICAgICAgIGlkPSJwYXRoNzQ3NyIKICAgICAgICAgICAgIHNvZGlwb2RpOm5vZGV0eXBlcz0iY2NjY2NjY3Njc2Nzc2NjY2Njc3Nzc3NzY2Nzc3NjY3NzY2Njc2NzY3Nzc3NzY3NzY3Njc2NjY2NjY3Nzc2Njc2NzY2NzY3NjY2Njc2MiIC8+PHBhdGgKICAgICAgICAgICAgIGlkPSJwYXRoNzQ3NSIKICAgICAgICAgICAgIHN0eWxlPSJkaXNwbGF5OmlubGluZTtmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjE7c3Ryb2tlLXdpZHRoOjAuMjY0NTgzIgogICAgICAgICAgICAgZD0ibSAtMTU5Mi45OTgsLTg2OC4wOTk2MSBjIC0zLjcyNDgsMC4yNzc1NSAtNi44MDI1LDIuODI2OTEgLTkuMDAwNyw1LjY3NDI5IC0zLjcxNjgsNC44Njk3NCAtNS45Nzc0LDEwLjY1Mzk2IC03LjkzNzYsMTYuNDA1OTEgLTEuNzU4NCw1LjI3NjM5IC0zLjI3MDUsMTAuNjkxODQgLTMuNjAyNiwxNi4yNjkzNSAtMC41NDQ2LDUuOTgxNCAtMi4wNTM0LDExLjc4MDk3IC0zLjY5MDgsMTcuNTYwNTkgLTEuODg1Myw2LjU5NzEzIC00LjIxNzUsMTMuMDUzNTcgLTYuNTY3MiwxOS40OTUxNiAtMy44ODM3LDExLjEzMjkxIC00Ljk1NzcsMjIuOTY0NDggLTUuODYwMywzNC42NDUxMiAwLjA5NiwwLjgxODI0IC0wLjgxNjIsMS4xNzQ4NCAtMS4yNDA1LDEuNzU0ODMgLTIuNTAyOCwyLjU4NTU1IC01LjI4NTIsNS4wNjQyNiAtNi44ODkyLDguMzQ0NjUgLTEuMzMyNCwzLjA4NDEgLTEuNTcyLDYuNDg4NDkgLTIuMzQxNCw5LjczMDI1IC0xLjU5NzMsNy4yNzkyMyAtNS41OTI4LDEzLjgxNDU1IC0xMS4yNTAyLDE4LjY2ODkgLTMuODI1OSwzLjM3MTUyIC04LjQyOTEsNS42NjEzIC0xMi41MjUxLDguNjY0ODQgLTQuOTUxNSwzLjQ1MzE3IC05LjEyMyw3Ljg3NTE5IC0xMy4xMjk5LDEyLjM1NTA1IC04LjY1ODksOS45NDc0NiAtMTUuOTE4MywyMS4wMjM5MSAtMjIuNjA0MywzMi4zNjYwNyAtNC44MTg4LDguMTg4OTkgLTkuMTU4OCwxNi42NTE0OSAtMTQuMDUyNSwyNC43ODc2OSAtMy41NTUzLDUuOTg2ODQgLTcuMjY0NCwxMS45MDY0NyAtMTEuNTQxLDE3LjQwNDU4IC0zLjgwODYsNS4xMDU3MyAtNy4zMDE1LDEwLjQ0MzIgLTEwLjQzNzYsMTUuOTg4MTcgLTcuMDU1OSwxMi4zODk2IC0xMy4yNTMyLDI1LjI2NjQ5IC0xOC42MTI4LDM4LjQ3NjU2IC0zLjA3MDcsNy40OTExMSAtNS40MDk1LDE1LjIwNDIyIC04LjUxMjUsMjIuNjY0MzMgLTQuODAyNiwxMS41MzAzNiAtMTAuNTM1NiwyMi42NjI5NyAtMTYuMTEzOSwzMy44NDk4IC0zLjY0NDUsNy4xNTc4NyAtNy4yMDcxLDE0LjM2MjQ5IC0xMS4wOTUxLDIxLjM5MjgzIC0wLjk5ODIsMS43OTUzMyAtMi4wMzQ4LDMuNTY4ODQgLTIuOTcxNCw1LjM5NzUyIDI0Ljk1NDIsMC4wOTg3IDQ5LjkwODksMC4wNTgyIDc0Ljg2MzMsMC4wNzk1IDQxLjkzMDMsMC4wMDggODMuODYwNywwLjAzMzkgMTI1Ljc5MSwtMC4wMzE4IDcuNzQ0OSwtMC4wNDI3IDE1LjQ5MjYsMC4wMTY2IDIzLjIzNTIsLTAuMTk3MDEgMC42ODA3LC0wLjA5OTkgMS41OTc4LDAuMTEzNjggMi4wNjM2LC0wLjQ3NTc0IDAuMTcxNywtMC43NjkyNCAtMC4xMTgsLTEuNjE5NTUgLTAuMTQ3MSwtMi40MTkyNSAtMS4wMzYsLTkuNDM1MzQgLTIuOTA0NCwtMTguNzczMDUgLTUuNDI1NywtMjcuOTE4OTkgLTAuNTIyNSwtMS44NTYxMSAtMS4xMTY2LC0zLjY4OTUxIC0xLjY5NDgsLTUuNTI4OTUgMi42MDU5LC00Ljk5Mjg0IDUuMTY1NiwtMTAuMTk2NTcgOS4zMDc2LC0xNC4xMjI2NSAxLjE1MzUsLTAuOTQ5NTUgMi4zOTQ3LC0yLjEyMjYzIDMuOTY4MiwtMi4xODMzOCAxLjc3OTgsMC4yMTIwNiAzLjIzNjIsMS4zNTk0MiA0LjcwMjMsMi4yNDk0OCA0LjAzOTEsMi43NDM4MyA4LjI1NjMsNS40MzI2MiAxMy4wNSw2LjYyMjYyIDYuMTE3NywxLjYwMzAzIDEyLjYwNTEsMS43NjE5IDE4LjgzMjcsMi40NDMyOCA0LjI3NzMsMC4yNDU2OSA5LjU5NjEsMC43MzYxNSAxMy4yMzkxLDAuOTQ2MzYgNC40MDMsMC4xNTkzNCA3Ljk4MDksMC4yOTgzMyAxMi4zNDUxLDAuODM2IDkuNDE3NiwxLjM1OCAxOC4xMzg5LDUuMjc0NSAyNi45MDYyLDguNzk0NDcgNi45NTE4LDIuNzIwMzkgMTQuNDA1Miw0LjMwNjUzIDIxLjg5MjUsNC4wNjQ1MiA0Ljc0NjcsLTAuMDU4IDkuNDc4NCwtMS4xMzYxNiAxMy43MzM5LC0zLjI1NDQ0IDUuMjkwMiwtMi40Njg5NSA5Ljg2OSwtNi4xNjg3OSAxNS4wMzY5LC04Ljg1OTgyIDMuNDg4OSwtMS45MDgxNSA3LjExMjgsLTMuNDY1MjIgMTAuODc4OSwtNC43NTQ5MiA0LjA5NTIsLTEuMzk4NjQgNy43MjY2LC0zLjk1MDYgMTAuNzQxLC03LjAyMjgyIDIuODYzNywtMi45NDkyIDQuOTg0MywtNi44Nzg0IDQuODkyLC0xMS4wNzc0MyAtMC4wNjgsLTQuOTE2MDIgLTIuNjA2NCwtOS4zODIyNSAtNS41MDE4LC0xMy4xOTkyIC02LjgwMzksLTguODI0NyAtMTQuMTUxMywtMTcuMjE5NzUgLTIxLjU0NDQsLTI1LjU0Njk0IC02LjQyMjUsLTcuMjM1OTEgLTEzLjA0ODksLTE0LjI5MTU0IC0xOS42NzI1LC0yMS4zNDQ1MiAtNi45MjkzLC03LjUzNDcyIC0xMy44NDMxLC0xNS4zMjgwNyAtMTkuMDg4OSwtMjQuMTM5NDQgLTMuMzI0MywtNS40MDM3NiAtNS4yMDA4LC0xMS41MTUxMiAtNi44NzI5LC0xNy41ODk2MSAtMy42ODc5LC0xMy40MjgwNyAtNi40ODE2LC0yNy4xMzA0NSAtMTEuMjYsLTQwLjIzNTk5IC0yLjgwNTcsLTcuNDY2MjIgLTYuMjA0NSwtMTQuNzMzNSAtMTAuNDEzMiwtMjEuNTE1NDggLTUuMDk4MywtOC4yMDczMSAtMTEuNTA2NywtMTUuNjYzNTEgLTE5LjI0OTMsLTIxLjQ4NTUxIC04LjYxNjEsLTYuNjM1MDEgLTE3Ljg4NCwtMTIuNDUwNTggLTI3LjcwNTMsLTE3LjEyOTQgLTQuNTE2MiwtMi4xMzcwOSAtOS4xOTg1LC0zLjk3MjQ1IC0xNC4wNzU5LC01LjA5NzM2IC0yLjAzMDUsLTAuNDE0OTIgLTMuNDk0MiwtMi4wNTg4MSAtNC42MTgyLC0zLjY5MDYzIC0yLjA0MDUsLTMuMjY4NTkgLTIuNzk4MiwtNy4xMjQyNiAtMy41NDk0LC0xMC44NDk5NyAtMi4xNDQ3LC0xMS42NjE4NSAtMi45NjgxLC0yMy41MDgzOCAtNC42Mjk1LC0zNS4yNTE2MyAtMS43NzksLTEzLjEwNjkyIC00LjE2ODQsLTI2LjI4OTI1IC05LjM5MjYsLTM4LjUxNjE3IC0yLjM3NiwtNS41MjE1OSAtNS4wMzA1LC0xMC45NDY0NiAtOC4yMjQsLTE2LjA0NjE1IC0yLjAyNjUsLTMuMDc5MTcgLTQuMzgzOSwtNi4yNzQxIC03Ljg5MzYsLTcuNzQwNTUgLTEuNDMxMywtMC41ODU4NSAtMy4wMDMxLC0wLjgxMjYyIC00LjU0MzgsLTAuNzA3MDIgeiBtIDAuOTkwMiw4LjcwNzAzIGMgMS4xODcyLDAuNTE1OSAyLjA1MjUsMS42ODYzOSAyLjgxMTYsMi42MzM5NSAyLjYyNTMsMy42MjUgNC41NzU5LDcuNjA1MDggNi41MzIsMTEuNTg3MjYgMy4zODI4LDYuOTYyIDUuOTM0MSwxNC4yNzU4OCA3LjY0ODIsMjEuODA5ODcgMy4xNzg4LDEzLjk0MjggNC40Mjc3LDI4LjI4NjE0IDYuMTU1Myw0Mi40OTA3OCAwLjgzMTksNi43ODA3NCAxLjc3MzcsMTMuNjAwNDggMy44NDQsMjAuMTMwNzMgMS40MTc0LDQuMzkxMDkgMy42MzI1LDguODA4OSA3LjUzMDQsMTEuNDkzOSAxLjkyNTMsMS40NDkyNCA0LjIwNzksMi4zMTE4NyA2LjU1MTcsMi44MDE0MiA1Ljg3NDksMS40NzUxMyAxMS4zMTE0LDQuMDY5NTUgMTYuNjM1Myw2LjkyMjI4IDYuNzgzNSwzLjcwMjAxIDEzLjI1ODIsNy44OTk5NSAxOS40NDU4LDEyLjUwNDgxIDcuNTM5Myw1Ljc0MDk0IDE0LjEyNjcsMTIuODExNTQgMTguOTA3OCwyMS4wMTgzOSA0LjQ1OCw3LjYxMDc2IDguMTQwOSwxNS43MTI0NCAxMC43ODg1LDI0LjEwMDAyIDQuMjMzOSwxMy4xODA2NSA2LjkwMDUsMjYuODExNjYgMTAuOTIyOCw0MC4wNjUxOSAxLjMyMTEsNC4zNSAyLjk4MzQsOC42MTEzNCA1LjI4LDEyLjU0NTk4IDUuMzAxOCw5LjQyMDI2IDEyLjQxOSwxNy42NDUyOSAxOS42NTA1LDI1LjYxOTEyIDUuNjg1NCw2LjE5MjMxIDExLjU1MzUsMTIuMjIxNTMgMTcuMTYyNywxOC40ODY2MyA3LjgyMTUsOC42OTE4NCAxNS41MDYyLDE3LjU1MTYxIDIyLjg4MSwyNi42Mzg3IDIuMTUzOSwyLjczMDkzIDQuMzk3Nyw1LjUzMjcgNS41MjE2LDguODY5MzcgMC40MzM3LDIuMDE0NjkgMC4wMjIsNC4yNTM3OCAtMS4zOTIzLDUuODA2OTkgLTIuMjgxNSwyLjcwMDI1IC01LjI5NjcsNC42MDMwNyAtOC42MTcxLDUuODMzOTkgLTcuMTAyMiwyLjQ2Njk5IC0xMy43OTE0LDYuMDI2NjIgLTIwLjAxNzcsMTAuMjIxMjYgLTQuMzM3MywyLjkwOTc2IC05LjE2ODEsNS40MjQ3MSAtMTQuNDU0OSw1Ljg3MzQzIC01LjUxMjcsMC41MDA0NCAtMTEuMTgzMSwtMC4yODU5MiAtMTYuNDc4MSwtMS45ODQ0OCAtNi4yMiwtMS45Mzc4OCAtMTIuMDkxNSwtNC44MTQxMyAtMTguMjU1NiwtNi45MDczIC01Ljk4MzUsLTIuMTAzNDIgLTEyLjE3OTYsLTMuNzY3MTggLTE4LjUzODEsLTQuMTIzNTIgLTExLjU0NzIsLTAuOTA2NzkgLTIyLjgzOTMsLTEuNjEyOTUgLTMzLjk2NiwtMi43NzI2OCAtMy43MTYzLC0wLjMzMzAxIC03LjQ5MzUsLTEuMDQyOTIgLTEwLjc0NCwtMi45Njg5IC0zLjcyNjYsLTIuMTM1ODMgLTcuMTEyLC00LjkwNDkxIC0xMS4xNTA0LC02LjQ3MDI5IC0yLjEyNzIsLTAuODAzNjMgLTQuNTAwOSwtMC42NzA2NCAtNi42OTczLC0wLjI0NzQzIC0zLjI4MTcsMC45NTkwMyAtNS45Nzk3LDMuMjQ4NyAtOC4zMzQ5LDUuNjQ0NzkgLTIuOTAxLDIuOTU1MzUgLTUuMDQ2LDYuNTI0NDcgLTcuMDM4MywxMC4xMjY3NSAtMS40MzEzLDIuNjM0ODkgLTIuOTgwMyw1LjIyNDU2IC00LjE0OSw3Ljk4OTIzIC0wLjA2NSwwLjg2OTYxIDAuNDAwMywxLjcxMTYzIDAuNTkwMywyLjU1ODUxIDEuNzI1Miw1LjQ2NTU0IDMuMzEyNiwxMC45NjEwNiA0LjQ0NzgsMTYuNTU1ODkgMC42NDg3LDMuMTY4NTYgMS4zODY2LDYuNDAzMzcgMS44MDE4LDkuNTU5NDIgLTAuMjk0NCwwLjMxNzI0IC0xLjE4MDIsMC4wNDMgLTEuNywwLjEzNDc3IC02MS4yNTgzLC0wLjAxNjcgLTEyMi41MTY4LDAuMDQ4IC0xODMuNzc1LC0wLjA3NzQgLTUuMjc5OCwtMC4wMTM0IC0xMC41NTk4LC0wLjAxNzQgLTE1LjgzOTUsLTAuMDYxMiA3LjE5OTksLTE0LjcxNjkzIDE0LjgzNjEsLTI5LjIyOTE2IDIxLjUwNzYsLTQ0LjE5NzA3IDIuNTk5MiwtNS44MDk0MyA0LjgyMzksLTExLjc3MzY5IDYuODc5MywtMTcuNzk0NCA0Ljg1NDUsLTEzLjc4OTI4IDExLjExOTgsLTI3LjA3ODkgMTcuOTMwNiwtNDAuMDE4NDUgNC4yNzI1LC04LjA5NTIgOC45OTg4LC0xNS45ODkwNSAxNC42MjY1LC0yMy4yMTcxMiA3LjU4NjgsLTEwLjIwODg5IDEzLjczNzgsLTIxLjM3NDk4IDE5Ljg5NzgsLTMyLjQ3NTM0IDYuNzQ3MiwtMTIuMjYyMjkgMTQuMDg2NSwtMjQuMzMxNjEgMjIuNzg3MywtMzUuMzA3MTcgNC4yNzYsLTUuMzEwNjkgOC44NTk3LC0xMC40MzgyOSAxNC4xODcsLTE0LjcyMDYgNC44NTk3LC0zLjg2NjMxIDEwLjY3NDksLTYuNDEzOCAxNS4xODAyLC0xMC43NDU3NyAzLjYyNzcsLTMuMzQxOTYgNi45NDI1LC03LjExMTIxIDkuMTg1NCwtMTEuNTM1ODYgMi4yNzUsLTQuMTIyODMgMy44MzgyLC04LjYxNTA0IDQuNzAwMywtMTMuMjQwOTkgMC40NzY0LC0yLjE2ODkyIDAuNjIxOSwtNC40NTc4MSAxLjU2MTQsLTYuNDk1MjggMi4yMjU2LC0yLjk3NjA1IDUuMjUyNCwtNS4yNTYyMSA3LjQ3MDQsLTguMjM3OTEgMS4wNjk4LC0yLjAwNDM5IDEuMDk5MywtNC4zNTc1MiAxLjM3NzYsLTYuNTY0MTkgMC42NzA3LC04LjAzMiAxLjM2NywtMTYuMDQwNzEgMy4zNjY4LC0yMy44NzM2OCAxLjMzMTEsLTUuNDY2MzggMy40NDY4LC0xMC42ODc5MyA1LjMyMjMsLTE1Ljk3ODUyIDIuOTgzMSwtOC42Nzk0NyA1LjU5NDUsLTE3LjUzOCA2LjkyNDQsLTI2LjYzNjM0IDAuMzg1NiwtMy4wNjE4OCAwLjUzMiwtNi4xNTk5OSAxLjI1MDcsLTkuMTcyODYgMS4zOTYyLC02LjMxNjg5IDMuNTQ3OSwtMTIuNTMzNzQgNi41ODI3LC0xOC4yODI1OSAxLjEzNzksLTEuOTY2MzIgMi4zMTE5LC00LjE0ODQgNC4yMzYzLC01LjUyMzQ0IDAuMzMwMiwtMC4xNzQwNiAwLjY3OTUsLTAuNDAwNDQgMS4wNjQ1LC0wLjM5MjU4IHoiCiAgICAgICAgICAgICBzb2RpcG9kaTpub2RldHlwZXM9InNjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2Njc3NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjY2NjYyIgLz48L2c+PC9nPjxnCiAgICAgICAgIGlkPSJnNzcyNiIKICAgICAgICAgaW5rc2NhcGU6bGFiZWw9Imc3NzI2IgogICAgICAgICB0cmFuc2Zvcm09InRyYW5zbGF0ZSgtNzcuOTI5MDI4LC00NjAuMDI4OTkpIgogICAgICAgICBzdHlsZT0iZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZTojZjNmM2YzO3N0cm9rZS1vcGFjaXR5OjEiPjxnCiAgICAgICAgICAgaWQ9Imc3NzUyIgogICAgICAgICAgIHN0eWxlPSJmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjE7c3Ryb2tlOiNmM2YzZjM7c3Ryb2tlLW9wYWNpdHk6MSI+PHBhdGgKICAgICAgICAgICAgIHN0eWxlPSJmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjE7c3Ryb2tlOiNmM2YzZjM7c3Ryb2tlLXdpZHRoOjAuMjY0NTgzO3N0cm9rZS1vcGFjaXR5OjEiCiAgICAgICAgICAgICBkPSJtIDIzOC4wMjUzMSwxMjYuMTUzMzMgYyAzZS01LC0xOS4yMDg3NSAwLjAzMTUsLTI3LjAyNzg0NyAwLjA3LC0xNy4zNzU3NCAwLjAzODUsOS42NTIwOCAwLjAzODUsMjUuMzY4MzMgLTNlLTUsMzQuOTI1IC0wLjAzODUsOS41NTY2NCAtMC4wNywxLjY1OTQ5IC0wLjA3LC0xNy41NDkyNiB6IG0gOTIuNDc1NzQsMzEuMjUzMjIgYyAwLC0wLjA1NDkgMC4yMDgzNiwtMC4yNjMyOSAwLjQ2MzAyLC0wLjQ2MzAyIDAuNDE5NjUsLTAuMzI5MDkgMC40Mjg5OSwtMC4zMTk3NSAwLjA5OTksMC4wOTk5IC0wLjM0NTY1LDAuNDQwNzIgLTAuNTYyOTIsMC41ODA5IC0wLjU2MjkyLDAuMzYzMTIgeiBtIDI4LjAxMjA3LC0xLjE1Njg3IGMgLTAuMzI5MDksLTAuNDE5NjUgLTAuMzE5NzUsLTAuNDI4OTkgMC4wOTk5LC0wLjA5OTkgMC4yNTQ2NiwwLjE5OTczIDAuNDYzMDIsMC40MDgwOSAwLjQ2MzAyLDAuNDYzMDIgMCwwLjIxNzc4IC0wLjIxNzI4LDAuMDc3NiAtMC41NjI5MywtMC4zNjMxMiB6IG0gMjcuMTQwMzgsLTEzLjk1Njc3IGMgN2UtNSwtNS4wOTMyMiAwLjAzNTYsLTcuMTM5MzggMC4wNzksLTQuNTQ2OTkgMC4wNDM0LDIuNTkyMzggMC4wNDMzLDYuNzU5NTcgLTEuNmUtNCw5LjI2MDQxIC0wLjA0MzQsMi41MDA4NSAtMC4wNzg5LDAuMzc5ODEgLTAuMDc4OCwtNC43MTM0MiB6IG0gLTExOC42NTI0NSw2LjM4MjM5IGMgMCwtMC4wNTQ5IDAuMjA4MzYsLTAuMjYzMjkgMC40NjMwMiwtMC40NjMwMiAwLjQxOTY1LC0wLjMyOTA5IDAuNDI4OTksLTAuMzE5NzUgMC4wOTk5LDAuMDk5OSAtMC4zNDU2NSwwLjQ0MDcyIC0wLjU2MjkyLDAuNTgwOSAtMC41NjI5MiwwLjM2MzEyIHogbSA3Mi41NjI1NiwtMTguODE3OCBjIDAuMDAzLC0wLjU4MjA5IDAuMDU3MSwtMC43ODkwNyAwLjEyMDQxLC0wLjQ1OTkzIDAuMDYzMywwLjMyOTEyIDAuMDYwOSwwLjgwNTM3IC0wLjAwNSwxLjA1ODM0IC0wLjA2NjIsMC4yNTI5NCAtMC4xMTgwMSwtMC4wMTY0IC0wLjExNTA3LC0wLjU5ODQxIHogbSAtMzYuNTE3ODUsLTAuMTMyMjkgYyAwLC0wLjUwOTMzIDAuMDU0NSwtMC43MTc2OSAwLjEyMSwtMC40NjMwMiAwLjA2NjYsMC4yNTQ2NiAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQgLTAuMDY2NiwwLjI1NDY2IC0wLjEyMSwwLjA0NjMgLTAuMTIxLC0wLjQ2MzAyIHogbSA0NC45NzkxNywtMS41ODc1IGMgMCwtMC41MDkzMyAwLjA1NDUsLTAuNzE3NjkgMC4xMjA5OSwtMC40NjMwMiAwLjA2NjYsMC4yNTQ2NiAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQgLTAuMDY2NSwwLjI1NDY2IC0wLjEyMDk5LDAuMDQ2MyAtMC4xMjA5OSwtMC40NjMwMiB6IG0gLTE4LjU2MTM0LC0xLjQ3NzI1IGMgMC4wMTI3LC0wLjMwODI0IDAuMDc1NCwtMC4zNzA5MiAwLjE1OTg2LC0wLjE1OTg2IDAuMDc2NCwwLjE5MSAwLjA2NywwLjQxOTIgLTAuMDIwOSwwLjUwNzEyIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ3LC0wLjA2ODQgLTAuMTM4OTksLTAuMzQ3MjYgeiBtIDE4LjU2MTM0LC0yLjIyNjkyIGMgMCwtMC41MDkzMiAwLjA1NDUsLTAuNzE3NjggMC4xMjA5OSwtMC40NjMwMiAwLjA2NjYsMC4yNTQ2NiAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQgLTAuMDY2NSwwLjI1NDY2IC0wLjEyMDk5LDAuMDQ2MyAtMC4xMjA5OSwtMC40NjMwMiB6IG0gMzIuNDE2MjIsMC41OTU2OCBjIDIuNjU1NzYsLTAuMDQzMSA3LjAwMTU0LC0wLjA0MzEgOS42NTcyOSwwIDIuNjU1NzYsMC4wNDMyIDAuNDgyODcsMC4wNzg1IC00LjgyODY0LDAuMDc4NSAtNS4zMTE1MSwwIC03LjQ4NDQsLTAuMDM1MyAtNC44Mjg2NSwtMC4wNzg1IHogbSAtNzcuMzk1MzksLTIuNDQ3NzYgYyAwLC0wLjUwOTMzIDAuMDU0NSwtMC43MTc2OSAwLjEyMSwtMC40NjMwMiAwLjA2NjYsMC4yNTQ2NiAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQgLTAuMDY2NiwwLjI1NDY2IC0wLjEyMSwwLjA0NjMgLTAuMTIxLC0wLjQ2MzAyIHogbSAzNi41MTc4NSwtMC4xMzIzIGMgMC4wMDMsLTAuNTgyMDggMC4wNTcxLC0wLjc4OTA2IDAuMTIwNDEsLTAuNDU5OTIgMC4wNjMzLDAuMzI5MTEgMC4wNjA5LDAuODA1MzYgLTAuMDA1LDEuMDU4MzMgLTAuMDY2MiwwLjI1Mjk0IC0wLjExODAxLC0wLjAxNjQgLTAuMTE1MDcsLTAuNTk4NDEgeiBtIC00Ni42MTI1MiwtMS42MDk1NCBjIDAuMDEyNywtMC4zMDgyMyAwLjA3NTQsLTAuMzcwOTEgMC4xNTk4NiwtMC4xNTk4NiAwLjA3NjQsMC4xOTEwMSAwLjA2NywwLjQxOTIxIC0wLjAyMDksMC41MDcxMyAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NywtMC4wNjg0IC0wLjEzODk5LC0wLjM0NzI3IHogbSA0Ni4zMDIwOCwtMi45MTA0MSBjIDAuMDEyNywtMC4zMDgyNCAwLjA3NTQsLTAuMzcwOTIgMC4xNTk4NiwtMC4xNTk4NiAwLjA3NjQsMC4xOTEgMC4wNjcsMC40MTkyIC0wLjAyMDksMC41MDcxMiAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NywtMC4wNjg0IC0wLjEzODk4LC0wLjM0NzI2IHogbSAtNzEuNzQyOTksLTEzLjgwMjQ0IC0wLjY0MTQzLC0wLjcyNzYgMC43Mjc2MSwwLjY0MTQyIGMgMC42ODAwNiwwLjU5OTUyIDAuODQ4OTQsMC44MTM3OCAwLjY0MTQzLDAuODEzNzggLTAuMDQ3NCwwIC0wLjM3NDgxLC0wLjMyNzQyIC0wLjcyNzYxLC0wLjcyNzYgeiBtIDU2LjM1NjI1LC0zLjE3NSAtMC42NDE0MywtMC43Mjc2IDAuNzI3NjEsMC42NDE0MiBjIDAuNjgwMDYsMC41OTk1MiAwLjg0ODk0LDAuODEzNzggMC42NDE0MywwLjgxMzc4IC0wLjA0NzQsMCAtMC4zNzQ4MSwtMC4zMjc0MiAtMC43Mjc2MSwtMC43Mjc2IHogbSAzNC42ODA0NSwtNC42NjM5NyBjIDAsLTAuMDU0OTMgMC4yMDgzNiwtMC4yNjMyODcgMC40NjMwMiwtMC40NjMwMiAwLjQxOTY2LC0wLjMyOTA4OSAwLjQyOSwtMC4zMTk3NDkgMC4wOTk5LDAuMDk5OTEgLTAuMzQ1NjUsMC40NDA3MTcgLTAuNTYyOTMsMC41ODA4OTMgLTAuNTYyOTMsMC4zNjMxMTQgeiBtIC01Ny4xNSwtMC43OTM3NSBjIDAsLTAuMDU0OTMgMC4yMDgzNiwtMC4yNjMyODYgMC40NjMwMiwtMC40NjMwMiAwLjQxOTY2LC0wLjMyOTA4OSAwLjQyOSwtMC4zMTk3NDkgMC4wOTk5LDAuMDk5OTEgLTAuMzQ1NjUsMC40NDA3MTcgLTAuNTYyOTMsMC41ODA4OTMgLTAuNTYyOTMsMC4zNjMxMTQgeiBtIC0xLjg2NjMyLC0yNy44Nzk3OCAtMC45MTE4MSwtMC45OTIxODcgMC45OTIxOSwwLjkxMTc5OSBjIDAuNTQ1NzEsMC41MDE0ODggMC45OTIxOSwwLjk0Nzk3MyAwLjk5MjE5LDAuOTkyMTg3IDAsMC4yMDIwNDEgLTAuMjIzODksMC4wMTE2OSAtMS4wNzI1NywtMC45MTE3OTkgeiBtIDQuNTMzMDMsLTEyLjkyMDQ4NSBjIDAuMDEyNywtMC4zMDgyMjYgMC4wNzU0LC0wLjM3MDkxOSAwLjE1OTg2LC0wLjE1OTg1MyAwLjA3NjQsMC4xOTA5OTUgMC4wNjcsMC40MTkyIC0wLjAyMDksMC41MDcxMTkgLTAuMDg3OSwwLjA4NzkyIC0wLjE1MDQ3LC0wLjA2ODM1IC0wLjEzODk5LC0wLjM0NzI2NiB6IG0gMjQuNDAyNzgsLTIuODg4MzY5IGMgMC4wMDMsLTAuODczMTI1IDAuMDUwOSwtMS4xOTg0MTQgMC4xMDk3NSwtMC43MjI4NjUgMC4wNTg5LDAuNDc1NTQ5IDAuMDU3NywxLjE4OTkyNCAtMC4wMDMsMS41ODc1IC0wLjA2MDQsMC4zOTc1NzYgLTAuMTA4NTMsMC4wMDg1IC0wLjEwNzA1LC0wLjg2NDYzNSB6IG0gLTM0LjE1MTg2LC0xLjcxOTc5MSBjIDAsLTAuNTA5MzIzIDAuMDU0NSwtMC43MTc2ODMgMC4xMjEsLTAuNDYzMDIxIDAuMDY2NiwwLjI1NDY2MSAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQyIC0wLjA2NjYsMC4yNTQ2NjEgLTAuMTIxLDAuMDQ2MyAtMC4xMjEsLTAuNDYzMDIxIHogbSAxOS42NDcyMiwtOTEuNDEzNTQgYyAwLC0yNi4xOTM3NDkgMC4wMzEsLTM2Ljk0ODU3NyAwLjA2OSwtMjMuODk5NjE5IDAuMDM3OSwxMy4wNDg5NTYgMC4wMzc5LDM0LjQ4MDIwNiAwLDQ3LjYyNDk5OSAtMC4wMzc5LDEzLjE0NDc5MSAtMC4wNjksMi40NjgzNyAtMC4wNjksLTIzLjcyNTM4IHogbSAzMy41NTQxOSw0NC4xMTk4OTQ0IGMgMS44NjM4NiwtMC4wNDU1NDUgNC44NDA0MiwtMC4wNDU0MTMgNi42MTQ1OSwyLjY0NmUtNCAxLjc3NDE2LDAuMDQ1NzA3IDAuMjQ5MTgsMC4wODI5NzEgLTMuMzg4ODQsMC4wODI4MDkgLTMuNjM4MDIsLTEuNjE0ZS00IC01LjA4OTYsLTAuMDM3NTU4IC0zLjIyNTc1LC0wLjA4MzEwMyB6IG0gMzkuNDIxMjUsNS4yOTJlLTQgYyAxLjQyNjQsLTAuMDQ3NjY1IDMuNjg4NTksLTAuMDQ3NDU2IDUuMDI3MDksNS4yOTJlLTQgMS4zMzg1MiwwLjA0NzkxOSAwLjE3MTQ3LDAuMDg2OTE4IC0yLjU5MzQyLDAuMDg2NjY0IC0yLjc2NDksLTIuNTRlLTQgLTMuODYwMDMsLTAuMDM5NDYzIC0yLjQzMzY3LC0wLjA4NzEyNyB6IgogICAgICAgICAgICAgaWQ9InBhdGg3NzQwIiAvPjxwYXRoCiAgICAgICAgICAgICBzdHlsZT0iZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZTojZjNmM2YzO3N0cm9rZS13aWR0aDowLjI2NDU4MztzdHJva2Utb3BhY2l0eToxIgogICAgICAgICAgICAgZD0ibSAzOTQuOTE4NTcsMTQwLjE3NjI1IGMgNWUtNSwtOC4yOTQ2OSAwLjAzMzYsLTExLjY0OTc0IDAuMDc0NSwtNy40NTU2NCAwLjA0MSw0LjE5NDA5IDAuMDQwOSwxMC45ODA2NSAtOGUtNSwxNS4wODEyNSAtMC4wNDEsNC4xMDA1OSAtMC4wNzQ1LDAuNjY5MDcgLTAuMDc0NSwtNy42MjU2MSB6IG0gLTMwLjMyMDAzLDkuOTg4MDIgYyAtMC4zMjkwOSwtMC40MTk2NiAtMC4zMTk3NSwtMC40MjkgMC4wOTk5LC0wLjA5OTkgMC4yNTQ2NiwwLjE5OTc0IDAuNDYzMDIsMC40MDgwOSAwLjQ2MzAyLDAuNDYzMDIgMCwwLjIxNzc4IC0wLjIxNzI3LDAuMDc3NiAtMC41NjI5MiwtMC4zNjMxMSB6IG0gMTAuOTg3NDgsLTIxLjEwMDUyIGMgMCwtMi4xODI4MSAwLjA0MTMsLTMuMDQwNTcgMC4wOTExLC0xLjkwNjE0IDAuMDQ5NywxLjEzNDQzIDAuMDQ5NCwyLjkyMDM3IDAsMy45Njg3NSAtMC4wNTAxLDEuMDQ4MzkgLTAuMDkwOCwwLjEyMDIgLTAuMDkwNCwtMi4wNjI2MSB6IG0gLTcyLjU4MDc2LDEuODMwMDQgYyAwLjAxMjcsLTAuMzA4MjQgMC4wNzU0LC0wLjM3MDkyIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ2LC0wLjA2ODQgLTAuMTM4OTgsLTAuMzQ3MjcgeiBtIC0xOS44MjI4NSwtMC45MDQgYyAwLC0wLjM2MzggMC4wNjAxLC0wLjUxMjYzIDAuMTMzNDUsLTAuMzMwNzMgMC4wNzM0LDAuMTgxOSAwLjA3MzQsMC40Nzk1NiAwLDAuNjYxNDYgLTAuMDczNCwwLjE4MTkgLTAuMTMzNDUsMC4wMzMxIC0wLjEzMzQ1LC0wLjMzMDczIHogTSAzMjkuNTE4MzgsMTI4LjI3IGMgMC4wMDMsLTAuNzI3NjEgMC4wNTM0LC0wLjk5Mzg2IDAuMTE0MiwtMC41OTE2OSAwLjA2MDgsMC40MDIxOSAwLjA1OTIsMC45OTc1MSAtMC4wMDQsMS4zMjI5MiAtMC4wNjI4LDAuMzI1NDMgLTAuMTEyNTUsLTAuMDA0IC0wLjExMDU3LC0wLjczMTIzIHogbSAxMC4wMzk4OCwtMC4xMzIyOSBjIDAsLTAuNTA5MzMgMC4wNTQ0LC0wLjcxNzY5IDAuMTIxLC0wLjQ2MzAyIDAuMDY2NiwwLjI1NDY2IDAuMDY2NiwwLjY3MTM4IDAsMC45MjYwNCAtMC4wNjY2LDAuMjU0NjYgLTAuMTIxLDAuMDQ2MyAtMC4xMjEsLTAuNDYzMDIgeiBtIDguNDc3MzYsLTEuODUyMDkgYyAwLC0wLjY1NDg0IDAuMDUxNiwtMC45MjI3MyAwLjExNDY0LC0wLjU5NTMxIDAuMDYzMSwwLjMyNzQyIDAuMDYzMSwwLjg2MzIgMCwxLjE5MDYzIC0wLjA2MywwLjMyNzQyIC0wLjExNDY0LDAuMDU5NSAtMC4xMTQ2NCwtMC41OTUzMiB6IG0gMTAuMDQzNDgsMCBjIDAsLTAuNTA5MzIgMC4wNTQ1LC0wLjcxNzY4IDAuMTIwOTksLTAuNDYzMDIgMC4wNjY2LDAuMjU0NjYgMC4wNjY2LDAuNjcxMzggMCwwLjkyNjA0IC0wLjA2NjUsMC4yNTQ2NyAtMC4xMjA5OSwwLjA0NjMgLTAuMTIwOTksLTAuNDYzMDIgeiBtIC04NC45NDEwNywtMC4xMzIyOSBjIDAuMDA1LC0wLjQzNjU2IDAuMDY0NywtMC41ODMxMSAwLjEzMTc5LC0wLjMyNTcgMC4wNjcxLDAuMjU3NDQgMC4wNjI3LDAuNjE0NjMgLTAuMDEsMC43OTM3NSAtMC4wNzI1LDAuMTc5MTUgLTAuMTI3MzQsLTAuMDMxNSAtMC4xMjE5NywtMC40NjgwNSB6IG0gNTYuMzgzOTgsLTEuOTg0MzcgYyAwLC0wLjgwMDM3IDAuMDQ5NiwtMS4xMjc3OSAwLjExMDIyLC0wLjcyNzYxIDAuMDYwNiwwLjQwMDE4IDAuMDYwNiwxLjA1NTAzIDAsMS40NTUyMSAtMC4wNjA2LDAuNDAwMTggLTAuMTEwMjIsMC4wNzI4IC0wLjExMDIyLC0wLjcyNzYgeiBtIDEwLjAzNjI1LDAgYyAwLC0wLjUwOTMzIDAuMDU0NCwtMC43MTc2OSAwLjEyMSwtMC40NjMwMiAwLjA2NjYsMC4yNTQ2NiAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQgLTAuMDY2NiwwLjI1NDY2IC0wLjEyMSwwLjA0NjMgLTAuMTIxLC0wLjQ2MzAyIHogbSAtNTYuMzc1ODUsLTEuODUyMDkgYyAwLC0wLjM2MzggMC4wNjAxLC0wLjUxMjYzIDAuMTMzNDUsLTAuMzMwNzMgMC4wNzM0LDAuMTgxOSAwLjA3MzQsMC40Nzk1NiAwLDAuNjYxNDYgLTAuMDczNCwwLjE4MTkgLTAuMTMzNDUsMC4wMzMxIC0wLjEzMzQ1LC0wLjMzMDczIHogbSAxOS44MjI4NSwtMC45NDgwOCBjIDAuMDEyNywtMC4zMDgyNCAwLjA3NTQsLTAuMzcwOTIgMC4xNTk4NiwtMC4xNTk4NiAwLjA3NjQsMC4xOTEgMC4wNjcsMC40MTkyMSAtMC4wMjA5LDAuNTA3MTMgLTAuMDg3OSwwLjA4NzkgLTAuMTUwNDYsLTAuMDY4NCAtMC4xMzg5OCwtMC4zNDcyNyB6IE0gMzEzLjUxODEsOTAuMTIxNTU0IGMgMC4xOTEwMSwtMC4wNzY0NCAwLjQxOTIxLC0wLjA2NzA1IDAuNTA3MTMsMC4wMjA5IDAuMDg3OSwwLjA4NzkyIC0wLjA2ODQsMC4xNTA0NjggLTAuMzQ3MjYsMC4xMzg5ODUgLTAuMzA4MjQsLTAuMDEyNyAtMC4zNzA5MiwtMC4wNzU0MSAtMC4xNTk4NywtMC4xNTk4NjEgeiBNIDI0Mi41MjMyMywzNy41MTc5MTcgYyAyZS01LC0xOS4yMDg3NSAwLjAzMTUsLTI3LjAyNzg0MSAwLjA3LC0xNy4zNzU3NTYgMC4wMzg1LDkuNjUyMDg0IDAuMDM4NSwyNS4zNjgzMzQgLTNlLTUsMzQuOTI0OTk5IC0wLjAzODUsOS41NTY2NjUgLTAuMDY5OSwxLjY1OTUwNiAtMC4wNjk5LC0xNy41NDkyNDMgeiBtIDg1LjkwMjkzLDE2LjI3MTg3NCBjIDAsLTAuMzYzODAyIDAuMDYwMSwtMC41MTI2MyAwLjEzMzQ1LC0wLjMzMDcyOSAwLjA3MzQsMC4xODE5MDEgMC4wNzM0LDAuNDc5NTU3IDAsMC42NjE0NTkgLTAuMDczNCwwLjE4MTkwMSAtMC4xMzM0NSwwLjAzMzA3IC0wLjEzMzQ1LC0wLjMzMDczIHogTSAyOTQuMzA0Nyw0OC42MzA0MTYgYyAwLjAwNSwtMC40MzY1NjIgMC4wNjQ3LC0wLjU4MzEyNSAwLjEzMTc5LC0wLjMyNTY5NCAwLjA2NzEsMC4yNTc0MzIgMC4wNjI3LDAuNjE0NjE5IC0wLjAxLDAuNzkzNzUgLTAuMDcyNSwwLjE3OTEzMSAtMC4xMjczNSwtMC4wMzE0OSAtMC4xMjE5OCwtMC40NjgwNTYgeiBtIC01MS43ODE0NywtOTkuNDgzMzMxIGMgMmUtNSwtMTkuMjA4NzQ5IDAuMDMxNSwtMjcuMDI3ODQgMC4wNywtMTcuMzc1NzU2IDAuMDM4NSw5LjY1MjA4NSAwLjAzODUsMjUuMzY4MzM1IC0zZS01LDM0LjkyNSAtMC4wMzg1LDkuNTU2NjY1IC0wLjA2OTksMS42NTk1MDYgLTAuMDY5OSwtMTcuNTQ5MjQ0IHoiCiAgICAgICAgICAgICBpZD0icGF0aDc3MzgiIC8+PHBhdGgKICAgICAgICAgICAgIHN0eWxlPSJmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjE7c3Ryb2tlOiNmM2YzZjM7c3Ryb2tlLXdpZHRoOjAuMjY0NTgzO3N0cm9rZS1vcGFjaXR5OjEiCiAgICAgICAgICAgICBkPSJtIDMwMS4wOTg1NCwxNTYuNTE0MjcgYyAtMC4zMjkwOSwtMC40MTk2NiAtMC4zMTk3NSwtMC40MjkgMC4wOTk5LC0wLjA5OTkgMC40NDA3MiwwLjM0NTY1IDAuNTgwOSwwLjU2MjkzIDAuMzYzMTIsMC41NjI5MyAtMC4wNTQ5LDAgLTAuMjYzMjksLTAuMjA4MzYgLTAuNDYzMDIsLTAuNDYzMDIgeiBtIDc0LjMzMjA2LC0yLjA5ODk3IGMgMC4xOTEwMSwtMC4wNzY0IDAuNDE5MjEsLTAuMDY3IDAuNTA3MTMsMC4wMjA5IDAuMDg3OSwwLjA4NzkgLTAuMDY4NCwwLjE1MDQ3IC0wLjM0NzI2LDAuMTM4OTkgLTAuMzA4MjQsLTAuMDEyNyAtMC4zNzA5MiwtMC4wNzU0IC0wLjE1OTg3LC0wLjE1OTg2IHogbSAtNjcuMTg4MzEsLTMuMTkyNyBjIC0wLjMyOTA5LC0wLjQxOTY1IC0wLjMxOTc1LC0wLjQyODk5IDAuMDk5OSwtMC4wOTk5IDAuNDQwNzIsMC4zNDU2NiAwLjU4MDksMC41NjI5MyAwLjM2MzEyLDAuNTYyOTMgLTAuMDU0OSwwIC0wLjI2MzI5LC0wLjIwODM2IC0wLjQ2MzAyLC0wLjQ2MzAyIHogbSAtNS4yMzcwMywtMTkuNTM1MDYgYyAwLjAxMjcsLTAuMzA4MjQgMC4wNzU0LC0wLjM3MDkyIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ2LC0wLjA2ODQgLTAuMTM4OTgsLTAuMzQ3MjcgeiBtIC0xMC4wMTM2NiwtMS42OTc3NSBjIDAsLTAuNTA5MzIgMC4wNTQ0LC0wLjcxNzY4IDAuMTIwOTksLTAuNDYzMDIgMC4wNjY2LDAuMjU0NjYgMC4wNjY2LDAuNjcxMzggMCwwLjkyNjA0IC0wLjA2NjUsMC4yNTQ2NiAtMC4xMjA5OSwwLjA0NjMgLTAuMTIwOTksLTAuNDYzMDIgeiBtIDM2LjQ5Mjg5LDAgYyAwLC0wLjM2MzggMC4wNjAxLC0wLjUxMjYzIDAuMTMzNDYsLTAuMzMwNzMgMC4wNzM0LDAuMTgxOSAwLjA3MzQsMC40Nzk1NiAwLDAuNjYxNDYgLTAuMDczNCwwLjE4MTkgLTAuMTMzNDYsMC4wMzMxIC0wLjEzMzQ2LC0wLjMzMDczIHogbSAtNDYuMzAyMDgsLTEuMDU4MzMgYyAwLC0wLjM2MzgxIDAuMDYwMSwtMC41MTI2MyAwLjEzMzQ1LC0wLjMzMDczIDAuMDczNCwwLjE4MTkgMC4wNzM0LDAuNDc5NTUgMCwwLjY2MTQ2IC0wLjA3MzQsMC4xODE5IC0wLjEzMzQ1LDAuMDMzMSAtMC4xMzM0NSwtMC4zMzA3MyB6IG0gNzQuODk2NjksLTEuMDU4MzQgYyAwLC0wLjUwOTMyIDAuMDU0NSwtMC43MTc2OCAwLjEyMDk5LC0wLjQ2MzAyIDAuMDY2NiwwLjI1NDY2IDAuMDY2NiwwLjY3MTM4IDAsMC45MjYwNCAtMC4wNjY1LDAuMjU0NjcgLTAuMTIwOTksMC4wNDYzIC0wLjEyMDk5LC0wLjQ2MzAyIHogbSAtODQuOTMxMjUsLTAuMjY0NTggYyAwLC0wLjUwOTMyIDAuMDU0NCwtMC43MTc2OCAwLjEyMDk5LC0wLjQ2MzAyIDAuMDY2NiwwLjI1NDY2IDAuMDY2NiwwLjY3MTM4IDAsMC45MjYwNCAtMC4wNjY1LDAuMjU0NjYgLTAuMTIwOTksMC4wNDYzIC0wLjEyMDk5LC0wLjQ2MzAyIHogbSA2Ni4zOTA4MSwtMC43OTM3NSBjIDAsLTAuMzYzOCAwLjA2MDEsLTAuNTEyNjMgMC4xMzM0NSwtMC4zMzA3MyAwLjA3MzQsMC4xODE5IDAuMDczNCwwLjQ3OTU2IDAsMC42NjE0NiAtMC4wNzM0LDAuMTgxOSAtMC4xMzM0NSwwLjAzMzEgLTAuMTMzNDUsLTAuMzMwNzMgeiBtIDAsLTEuMzIyOTIgYyAwLC0wLjM2MzggMC4wNjAxLC0wLjUxMjYzIDAuMTMzNDUsLTAuMzMwNzMgMC4wNzM0LDAuMTgxOSAwLjA3MzQsMC40Nzk1NiAwLDAuNjYxNDYgLTAuMDczNCwwLjE4MTkgLTAuMTMzNDUsMC4wMzMxIC0wLjEzMzQ1LC0wLjMzMDczIHogbSAtNjYuMzkwODEsLTAuNzkzNzUgYyAwLC0wLjUwOTMyIDAuMDU0NCwtMC43MTc2OCAwLjEyMDk5LC0wLjQ2MzAyIDAuMDY2NiwwLjI1NDY2IDAuMDY2NiwwLjY3MTM4IDAsMC45MjYwNCAtMC4wNjY1LDAuMjU0NjcgLTAuMTIwOTksMC4wNDYzIC0wLjEyMDk5LC0wLjQ2MzAyIHogbSA4NC45MzEyNSwwIGMgMCwtMC41MDkzMiAwLjA1NDUsLTAuNzE3NjggMC4xMjA5OSwtMC40NjMwMiAwLjA2NjYsMC4yNTQ2NiAwLjA2NjYsMC42NzEzOCAwLDAuOTI2MDQgLTAuMDY2NSwwLjI1NDY3IC0wLjEyMDk5LDAuMDQ2MyAtMC4xMjA5OSwtMC40NjMwMiB6IG0gLTc0Ljg4NjksLTEuMTkwNjIgYyAwLjAwNSwtMC40MzY1NiAwLjA2NDcsLTAuNTgzMTIgMC4xMzE3OSwtMC4zMjU3IDAuMDY3MSwwLjI1NzQ0IDAuMDYyNywwLjYxNDYyIC0wLjAxLDAuNzkzNzUgLTAuMDcyNSwwLjE3OTE1IC0wLjEyNzM1LC0wLjAzMTUgLTAuMTIxOTgsLTAuNDY4MDUgeiBtIDkuNzg5NTgsLTEuMDU4MzQgYyAwLjAwNSwtMC40MzY1NiAwLjA2NDcsLTAuNTgzMTEgMC4xMzE3OSwtMC4zMjU3IDAuMDY3MSwwLjI1NzQ0IDAuMDYyNywwLjYxNDYzIC0wLjAxLDAuNzkzNzUgLTAuMDcyNSwwLjE3OTE1IC0wLjEyNzM0LC0wLjAzMTUgLTAuMTIxOTcsLTAuNDY4MDUgeiBtIDM2LjQ4MTgxLC0wLjAyMiBjIDAuMDEyNywtMC4zMDgyNCAwLjA3NTQsLTAuMzcwOTIgMC4xNTk4NiwtMC4xNTk4NiAwLjA3NjQsMC4xOTEwMSAwLjA2NywwLjQxOTIxIC0wLjAyMDksMC41MDcxMyAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NywtMC4wNjg0IC0wLjEzODk5LC0wLjM0NzI3IHogbSA2My4wNTk3OSwtMjIuNTk5OTEgYyAwLC0yLjY5MjEzNSAwLjAzOTMsLTMuNzkzNDYzIDAuMDg3MywtMi40NDczOTYgMC4wNDgsMS4zNDYwNjggMC4wNDgsMy41NDg3MjYgMCw0Ljg5NDc5NiAtMC4wNDgsMS4zNDYwNiAtMC4wODczLDAuMjQ0NzQgLTAuMDg3MywtMi40NDc0IHogbSAtNzQuNTA3MzYsLTkuNzA1NzM2IGMgMC4xOTEsLTAuMDc2NDQgMC40MTkyMSwtMC4wNjcwNSAwLjUwNzEzLDAuMDIwOSAwLjA4NzksMC4wODc5MiAtMC4wNjg0LDAuMTUwNDY4IC0wLjM0NzI3LDAuMTM4OTg1IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NDEgLTAuMTU5ODYsLTAuMTU5ODYxIHogbSA1Ni4wOTE2NywwIGMgMC4xOTEsLTAuMDc2NDQgMC40MTkyLC0wLjA2NzA1IDAuNTA3MTIsMC4wMjA5IDAuMDg3OSwwLjA4NzkyIC0wLjA2ODQsMC4xNTA0NjggLTAuMzQ3MjYsMC4xMzg5ODUgLTAuMzA4MjQsLTAuMDEyNyAtMC4zNzA5MiwtMC4wNzU0MSAtMC4xNTk4NiwtMC4xNTk4NjEgeiBNIDM1NC40NDExMyw0NC4xMzI1IGMgMCwtMTUuNTcwNzI5IDAuMDMxOSwtMjEuOTAxNjg0IDAuMDcwOCwtMTQuMDY4NzkgMC4wMzg5LDcuODMyODk3IDAuMDM4OSwyMC41NzI1ODQgLTNlLTUsMjguMzEwNDE2IC0wLjAzODksNy43Mzc4MzUgLTAuMDcwOCwxLjMyOTEwMyAtMC4wNzA4LC0xNC4yNDE2MjYgeiBNIDMxNi42OTMxLDY1Ljc3OTg4NSBjIDAuMTkxMDEsLTAuMDc2NDMgMC40MTkyMSwtMC4wNjcwMyAwLjUwNzEzLDAuMDIwODggMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ1MiAtMC4zNDcyNiwwLjEzODk2NCAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTM5IC0wLjE1OTg3LC0wLjE1OTg1MSB6IG0gMjEuMjM3MTYsLTEzLjczMTkzMyBjIDAuMDEyNywtMC4zMDgyMjYgMC4wNzU0LC0wLjM3MDkxOSAwLjE1OTg2LC0wLjE1OTg1MyAwLjA3NjQsMC4xOTA5OTQgMC4wNjcsMC40MTkyIC0wLjAyMDksMC41MDcxMTkgLTAuMDg3OSwwLjA4NzkyIC0wLjE1MDQ2LC0wLjA2ODM1IC0wLjEzODk4LC0wLjM0NzI2NiB6IE0gMjk0LjM3OTYzLDI1LjM0NzA4NCBjIDAsLTEyLjUxNDc5MiAwLjAzMjQsLTE3LjU5NTc3NTggMC4wNzE5LC0xMS4yOTEwNzUgMC4wMzk1LDYuMzA0NyAwLjAzOTUsMTYuNTQ0MDc1IC0yZS01LDIyLjc1NDE2NiAtMC4wMzk2LDYuMjEwMDkxIC0wLjA3MTksMS4wNTE3IC0wLjA3MTksLTExLjQ2MzA5MSB6IE0gMjU5LjkyMzQ0LDEwLjcyOTAwOCBjIDQuMzI5MjUsLTAuMDQwOCAxMS40MTM0NywtMC4wNDA4IDE1Ljc0MjcxLDAgNC4zMjkyNSwwLjA0MDc5IDAuNzg3MTQsMC4wNzQxNyAtNy44NzEzNSwwLjA3NDE3IC04LjY1ODQ5LDAgLTEyLjIwMDYsLTAuMDMzMzggLTcuODcxMzYsLTAuMDc0MTcgeiBtIDAsLTg4LjM3MDgzMSBjIDQuMzI5MjUsLTAuMDQwOCAxMS40MTM0NywtMC4wNDA4IDE1Ljc0MjcxLDAgNC4zMjkyNSwwLjA0MDc5IDAuNzg3MTQsMC4wNzQxNyAtNy44NzEzNSwwLjA3NDE3IC04LjY1ODQ5LDAgLTEyLjIwMDYsLTAuMDMzMzggLTcuODcxMzYsLTAuMDc0MTcgeiBtIDkxLjAxNjY3LDEuNDhlLTQgYyAzLjAxOTU2LC0wLjA0MjQ1IDcuOTYwNjUsLTAuMDQyNDUgMTAuOTgwMjEsMCAzLjAxOTU1LDAuMDQyNDUgMC41NDkwMSwwLjA3NzE4IC01LjQ5MDExLDAuMDc3MTggLTYuMDM5MTEsMCAtOC41MDk2NiwtMC4wMzQ3MyAtNS40OTAxLC0wLjA3NzE4IHogbSAzMS41MDMxNCwtNS4zZS01IGMgMy4wMjkzLC0wLjA0MjQ4IDcuOTEwODYsLTAuMDQyNDMgMTAuODQ3OTIsMS4yNWUtNCAyLjkzNzAzLDAuMDQyNTUgMC40NTg1MiwwLjA3NzMxIC01LjUwNzgzLDAuMDc3MjQgLTUuOTY2MzYsLTYuOWUtNSAtOC4zNjk0MSwtMC4wMzQ4OCAtNS4zNDAwOSwtMC4wNzczNiB6IgogICAgICAgICAgICAgaWQ9InBhdGg3NzM2IiAvPjxwYXRoCiAgICAgICAgICAgICBzdHlsZT0iZmlsbDojMDAwMDAwO2ZpbGwtb3BhY2l0eToxO3N0cm9rZTojZjNmM2YzO3N0cm9rZS13aWR0aDowLjI2NDU4MztzdHJva2Utb3BhY2l0eToxIgogICAgICAgICAgICAgZD0ibSAyNTUuMjkzMjMsMTYwLjc3MDgxIGMgMC4xODE5MSwtMC4wNzM0IDAuNDc5NTYsLTAuMDczNCAwLjY2MTQ2LDAgMC4xODE5LDAuMDczNCAwLjAzMzEsMC4xMzM0NSAtMC4zMzA3MywwLjEzMzQ1IC0wLjM2MzgsMCAtMC41MTI2MywtMC4wNjAxIC0wLjMzMDczLC0wLjEzMzQ1IHogbSA1OS44MTIzNywtNi4zNTU1MSBjIDAuMTkxMDEsLTAuMDc2NCAwLjQxOTIxLC0wLjA2NyAwLjUwNzEzLDAuMDIwOSAwLjA4NzksMC4wODc5IC0wLjA2ODQsMC4xNTA0NyAtMC4zNDcyNiwwLjEzODk5IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NCAtMC4xNTk4NywtMC4xNTk4NiB6IG0gNTkuNTMxMjUsMCBjIDAuMTkxMDEsLTAuMDc2NCAwLjQxOTIxLC0wLjA2NyAwLjUwNzEzLDAuMDIwOSAwLjA4NzksMC4wODc5IC0wLjA2ODQsMC4xNTA0NyAtMC4zNDcyNiwwLjEzODk5IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NCAtMC4xNTk4NywtMC4xNTk4NiB6IG0gMy41NjkwNywtMjEuNDQ3OTIgYyAxLjQyNjQsLTAuMDQ3NyAzLjY4ODU5LC0wLjA0NzUgNS4wMjcwOSwwIDEuMzM4NTIsMC4wNDc5IDAuMTcxNDcsMC4wODY5IC0yLjU5MzQyLDAuMDg2NyAtMi43NjQ5LC0yLjZlLTQgLTMuODYwMDMsLTAuMDM5NSAtMi40MzM2NywtMC4wODcxIHogbSAtNzUuMjAwNjYsLTAuNDg2MDkgYyAwLjAxMjcsLTAuMzA4MjQgMC4wNzU0LC0wLjM3MDkyIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ2LC0wLjA2ODQgLTAuMTM4OTgsLTAuMzQ3MjcgeiBtIDI2LjQ1ODMzLC0xLjU4NzUgYyAwLjAxMjcsLTAuMzA4MjQgMC4wNzU0LC0wLjM3MDkyIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ3LC0wLjA2ODQgLTAuMTM4OTksLTAuMzQ3MjcgeiBtIC01Ni4zMTU3NCwtMS42OTc3NSBjIDAsLTAuNTA5MzIgMC4wNTQ0LC0wLjcxNzY4IDAuMTIwOTksLTAuNDYzMDIgMC4wNjY2LDAuMjU0NjYgMC4wNjY2LDAuNjcxMzggMCwwLjkyNjA0IC0wLjA2NjUsMC4yNTQ2NiAtMC4xMjA5OSwwLjA0NjMgLTAuMTIwOTksLTAuNDYzMDIgeiBtIDg0LjkyMTQzLDAuMTMyMjkgYyAwLjAwNSwtMC40MzY1NiAwLjA2NDcsLTAuNTgzMTEgMC4xMzE3OSwtMC4zMjU3IDAuMDY3MSwwLjI1NzQ0IDAuMDYyNywwLjYxNDYzIC0wLjAxLDAuNzkzNzUgLTAuMDcyNSwwLjE3OTE1IC0wLjEyNzM0LC0wLjAzMTUgLTAuMTIxOTcsLTAuNDY4MDUgeiBtIC02NS4wNzc2OCwtMC45MjYwNCBjIDAsLTAuNTA5MzIgMC4wNTQ0LC0wLjcxNzY4IDAuMTIwOTksLTAuNDYzMDIgMC4wNjY2LDAuMjU0NjYgMC4wNjY2LDAuNjcxMzggMCwwLjkyNjA0IC0wLjA2NjUsMC4yNTQ2NiAtMC4xMjA5OSwwLjA0NjMgLTAuMTIwOTksLTAuNDYzMDIgeiBtIC05Ljc5OTQsLTAuNjYxNDYgYyAwLjAwNSwtMC40MzY1NiAwLjA2NDcsLTAuNTgzMTEgMC4xMzE3OSwtMC4zMjU3IDAuMDY3MSwwLjI1NzQ0IDAuMDYyNywwLjYxNDYzIC0wLjAxLDAuNzkzNzUgLTAuMDcyNSwwLjE3OTE1IC0wLjEyNzM1LC0wLjAzMTUgLTAuMTIxOTgsLTAuNDY4MDUgeiBtIDAsLTIuOTEwNDIgYyAwLjAwNSwtMC40MzY1NiAwLjA2NDcsLTAuNTgzMTEgMC4xMzE3OSwtMC4zMjU3IDAuMDY3MSwwLjI1NzQ0IDAuMDYyNywwLjYxNDYzIC0wLjAxLDAuNzkzNzUgLTAuMDcyNSwwLjE3OTE1IC0wLjEyNzM1LC0wLjAzMTUgLTAuMTIxOTgsLTAuNDY4MDUgeiBtIDkuODA0NzQsLTAuNzkzNzUgYyAwLjAwMywtMC41ODIwOCAwLjA1NzEsLTAuNzg5MDYgMC4xMjA0MSwtMC40NTk5MiAwLjA2MzMsMC4zMjkxMSAwLjA2MDksMC44MDUzNiAtMC4wMDUsMS4wNTgzMyAtMC4wNjYyLDAuMjUyOTQgLTAuMTE4LC0wLjAxNjQgLTAuMTE1MDcsLTAuNTk4NDEgeiBtIC0xOS44NTg5MSwtMC43OTM3NSBjIDAuMDA1LC0wLjQzNjU2IDAuMDY0NywtMC41ODMxMSAwLjEzMTc5LC0wLjMyNTcgMC4wNjcxLDAuMjU3NDQgMC4wNjI3LDAuNjE0NjMgLTAuMDEsMC43OTM3NSAtMC4wNzI1LDAuMTc5MTUgLTAuMTI3MzQsLTAuMDMxNSAtMC4xMjE5NywtMC40NjgwNSB6IG0gODQuOTMxMjUsMCBjIDAuMDA1LC0wLjQzNjU2IDAuMDY0NywtMC41ODMxMSAwLjEzMTc5LC0wLjMyNTcgMC4wNjcxLDAuMjU3NDQgMC4wNjI3LDAuNjE0NjMgLTAuMDEsMC43OTM3NSAtMC4wNzI1LDAuMTc5MTUgLTAuMTI3MzQsLTAuMDMxNSAtMC4xMjE5NywtMC40NjgwNSB6IG0gLTI4LjYwNTY5LC0xLjYwOTU0IGMgMC4wMTI3LC0wLjMwODIzIDAuMDc1NCwtMC4zNzA5MSAwLjE1OTg2LC0wLjE1OTg2IDAuMDc2NCwwLjE5MTAxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ3LC0wLjA2ODQgLTAuMTM4OTksLTAuMzQ3MjcgeiBtIC0yNi40NTgzMywtMS41ODc0OSBjIDAuMDEyNywtMC4zMDgyNCAwLjA3NTQsLTAuMzcwOTIgMC4xNTk4NiwtMC4xNTk4NyAwLjA3NjQsMC4xOTEwMSAwLjA2NywwLjQxOTIxIC0wLjAyMDksMC41MDcxMyAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NiwtMC4wNjg0IC0wLjEzODk4LC0wLjM0NzI2IHogbSAyOC41MjAzNiwtMjMuODU2NjEgYyAtMC4zMjkwOSwtMC40MTk2NTYgLTAuMzE5NzUsLTAuNDI4OTk2IDAuMDk5OSwtMC4wOTk5MSAwLjQ0MDcxLDAuMzQ1NjUyIDAuNTgwODksMC41NjI5MjcgMC4zNjMxMSwwLjU2MjkyNyAtMC4wNTQ5LDAgLTAuMjYzMjksLTAuMjA4MzU5IC0wLjQ2MzAyLC0wLjQ2MzAyIHogbSAtNzUuOTY3OCwtNC43MzkyOTYgYyAwLjE4MTksLTAuMDczNCAwLjQ3OTU1LC0wLjA3MzQgMC42NjE0NiwwIDAuMTgxOSwwLjA3MzQgMC4wMzMxLDAuMTMzNDU1IC0wLjMzMDczLDAuMTMzNDU1IC0wLjM2MzgxLDAgLTAuNTEyNjMsLTAuMDYwMDYgLTAuMzMwNzMsLTAuMTMzNDU1IHogbSA1OS4yODMyLC0xLjMyODQyIGMgMC4xOTEsLTAuMDc2NDQgMC40MTkyMSwtMC4wNjcwNSAwLjUwNzEzLDAuMDIwOSAwLjA4NzksMC4wODc5MiAtMC4wNjg0LDAuMTUwNDY4IC0wLjM0NzI3LDAuMTM4OTg1IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NDEgLTAuMTU5ODYsLTAuMTU5ODYxIHogbSA2MC4wNjA0MiwwIGMgMC4xOTEsLTAuMDc2NDQgMC40MTkyLC0wLjA2NzA1IDAuNTA3MTIsMC4wMjA5IDAuMDg3OSwwLjA4NzkyIC0wLjA2ODQsMC4xNTA0NjggLTAuMzQ3MjYsMC4xMzg5ODUgLTAuMzA4MjQsLTAuMDEyNyAtMC4zNzA5MiwtMC4wNzU0MSAtMC4xNTk4NiwtMC4xNTk4NjEgeiBtIDIuOTEwNDEsMCBjIDAuMTkxMDEsLTAuMDc2NDQgMC40MTkyMSwtMC4wNjcwNSAwLjUwNzEzLDAuMDIwOSAwLjA4NzksMC4wODc5MiAtMC4wNjg0LDAuMTUwNDY4IC0wLjM0NzI2LDAuMTM4OTg1IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NDEgLTAuMTU5ODcsLTAuMTU5ODYxIHogbSAxNi41ODIyMSwtNTIuNDcxMzQ2IGMgMCwtMTkuMTM1OTg5IDAuMDMxNSwtMjYuOTY0MzQ4IDAuMDcsLTE3LjM5NjM1MyAwLjAzODUsOS41Njc5OTQgMC4wMzg1LDI1LjIyNDcxMyAwLDM0Ljc5MjcwNyAtMC4wMzg1LDkuNTY3OTk1IC0wLjA3LDEuNzM5NjM2IC0wLjA3LC0xNy4zOTYzNTQgeiBtIC02MS41MTE3NiwyOS43OTgwMiBjIDAsLTAuMDU0OTQgMC4yMDgzNiwtMC4yNjMzIDAuNDYzMDIsLTAuNDYzMDIxIDAuNDE5NjUsLTAuMzI5MTA3IDAuNDI4OTksLTAuMzE5NzQ4IDAuMDk5OSwwLjA5OTkgLTAuMzQ1NjUsMC40NDA3MjkgLTAuNTYyOTIsMC41ODA4ODcgLTAuNTYyOTIsMC4zNjMxMjQgeiBtIC0xOC4wNDEyOCwtMS42NjgzNDMgYyAwLjE5MSwtMC4wNzY0MyAwLjQxOTIxLC0wLjA2NzAzIDAuNTA3MTMsMC4wMjA4OCAwLjA4NzksMC4wODc5MiAtMC4wNjg0LDAuMTUwNDUyIC0wLjM0NzI3LDAuMTM4OTY0IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1MzkgLTAuMTU5ODYsLTAuMTU5ODUxIHogbSAyLjY0NTgzLDAgYyAwLjE5MTAxLC0wLjA3NjQzIDAuNDE5MjEsLTAuMDY3MDMgMC41MDcxMywwLjAyMDg4IDAuMDg3OSwwLjA4NzkyIC0wLjA2ODQsMC4xNTA0NTIgLTAuMzQ3MjYsMC4xMzg5NjQgLTAuMzA4MjQsLTAuMDEyNyAtMC4zNzA5MiwtMC4wNzUzOSAtMC4xNTk4NywtMC4xNTk4NTEgeiBtIDcuNzIyNTMsLTIuODI5NTczIGMgMCwtMC4wNTQ5NCAwLjIwODM2LC0wLjI2MzMgMC40NjMwMiwtMC40NjMwMjEgMC40MTk2NiwtMC4zMjkxMDcgMC40MjksLTAuMzE5NzQ5IDAuMDk5OSwwLjA5OTkgLTAuMzQ1NjUsMC40NDA3MyAtMC41NjI5MywwLjU4MDg4NyAtMC41NjI5MywwLjM2MzEyNSB6IG0gMy4xOTU4OCwtNy43MjczNiBjIDAuMDEyNywtMC4zMDgyMjYgMC4wNzU0LC0wLjM3MDkxOSAwLjE1OTg2LC0wLjE1OTg1MyAwLjA3NjQsMC4xOTA5OTQgMC4wNjcsMC40MTkyIC0wLjAyMDksMC41MDcxMTkgLTAuMDg3OSwwLjA4NzkyIC0wLjE1MDQ2LC0wLjA2ODM1IC0wLjEzODk4LC0wLjM0NzI2NiB6IG0gOS41MjUsLTMuOTY4NzUgYyAwLjAxMjcsLTAuMzA4MjI2IDAuMDc1NCwtMC4zNzA5MTkgMC4xNTk4NiwtMC4xNTk4NTMgMC4wNzY0LDAuMTkwOTk0IDAuMDY3LDAuNDE5MiAtMC4wMjA5LDAuNTA3MTE5IC0wLjA4NzksMC4wODc5MiAtMC4xNTA0NiwtMC4wNjgzNSAtMC4xMzg5OCwtMC4zNDcyNjYgeiBNIDI1OS4xMTEwMSwzNy4xODc0MSBjIDMuODgyNDIsLTAuMDQxMjIgMTAuMzExNzksLTAuMDQxMjUgMTQuMjg3NSwtNy43ZS01IDMuOTc1NzEsMC4wNDExOCAwLjc5OTIsMC4wNzQ5IC03LjA1ODkyLDAuMDc0OTQgLTcuODU4MTMsNC4yZS01IC0xMS4xMTA5OSwtMC4wMzM2NSAtNy4yMjg1OCwtMC4wNzQ4NiB6IG0gMTA4LjI5NTA3LC04My45MzkyODMgYyAwLC0xNi45NTMxNzcgMC4wMzE3LC0yMy44ODg1NjcgMC4wNzA0LC0xNS40MTE5NzkgMC4wMzg4LDguNDc2NTg5IDAuMDM4OCwyMi4zNDczNjkgMCwzMC44MjM5NTggLTAuMDM4Nyw4LjQ3NjU4OCAtMC4wNzA0LDEuNTQxMTk4IC0wLjA3MDQsLTE1LjQxMTk3OSB6IG0gLTEwOC4yOTUwNywtNC40MzE1NDggYyAzLjg4MjQyLC0wLjA0MTIyIDEwLjMxMTc5LC0wLjA0MTI1IDE0LjI4NzUsLTcuN2UtNSAzLjk3NTcxLDAuMDQxMTggMC43OTkyLDAuMDc0OSAtNy4wNTg5MiwwLjA3NDk0IC03Ljg1ODEzLDQuM2UtNSAtMTEuMTEwOTksLTAuMDMzNjUgLTcuMjI4NTgsLTAuMDc0ODYgeiIKICAgICAgICAgICAgIGlkPSJwYXRoNzczNCIgLz48cGF0aAogICAgICAgICAgICAgc3R5bGU9ImZpbGw6IzAwMDAwMDtmaWxsLW9wYWNpdHk6MTtzdHJva2U6I2YzZjNmMztzdHJva2Utd2lkdGg6MC4yNjQ1ODM7c3Ryb2tlLW9wYWNpdHk6MSIKICAgICAgICAgICAgIGQ9Im0gMzczLjU3ODUyLDE2Mi4wODgyMiBjIDAuMTkxLC0wLjA3NjQgMC40MTkyMSwtMC4wNjcgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OSAtMC4wNjg0LDAuMTUwNDcgLTAuMzQ3MjcsMC4xMzg5OSAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQgLTAuMTU5ODYsLTAuMTU5ODYgeiBtIC0xMTkuMDYyNSwtMS4zMjI5MiBjIDAuMTkxLC0wLjA3NjQgMC40MTkyMSwtMC4wNjcgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OSAtMC4wNjg0LDAuMTUwNDcgLTAuMzQ3MjcsMC4xMzg5OSAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQgLTAuMTU5ODYsLTAuMTU5ODYgeiBtIDE5LjA5OTYxLC02LjI1MjA1IGMgMCwtMC4wNDU1IDAuMzg2OTUsLTAuNDMyNDkgMC44NTk5LC0wLjg1OTg5IGwgMC44NTk4OSwtMC43NzcxMSAtMC43NzcxMSwwLjg1OTg5IGMgLTAuNzI0MzcsMC44MDE1NiAtMC45NDI2OCwwLjk4MTUzIC0wLjk0MjY4LDAuNzc3MTEgeiBtIDUwLjUzNTQyLC0zLjE5MjEyIGMgMCwtMC4wNTQ5IDAuMjA4MzYsLTAuMjYzMjggMC40NjMwMiwtMC40NjMwMiAwLjQxOTY1LC0wLjMyOTA5IDAuNDI4OTksLTAuMzE5NzUgMC4wOTk5LDAuMDk5OSAtMC4zNDU2NSwwLjQ0MDcxIC0wLjU2MjkyLDAuNTgwODkgLTAuNTYyOTIsMC4zNjMxMSB6IG0gNS4zMTI1NCwtMTkuNjMzNTkgYyAwLjAxMjcsLTAuMzA4MjQgMC4wNzU0LC0wLjM3MDkyIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ3LC0wLjA2ODQgLTAuMTM4OTksLTAuMzQ3MjcgeiBtIC0zNi40NTQwOCwtNS40MDE5MiBjIDAsLTAuODAwMzYgMC4wNDk2LC0xLjEyNzc4IDAuMTEwMjIsLTAuNzI3NiAwLjA2MDYsMC40MDAxOCAwLjA2MDYsMS4wNTUwMiAwLDEuNDU1MjEgLTAuMDYwNiwwLjQwMDE4IC0wLjExMDIyLDAuMDcyOCAtMC4xMTAyMiwtMC43Mjc2MSB6IG0gLTkuODA3NSwwIGMgMCwtMC41MDkzMiAwLjA1NDUsLTAuNzE3NjggMC4xMjEsLTAuNDYzMDIgMC4wNjY2LDAuMjU0NjYgMC4wNjY2LDAuNjcxMzggMCwwLjkyNjA0IC0wLjA2NjYsMC4yNTQ2NyAtMC4xMjEsMC4wNDYzIC0wLjEyMSwtMC40NjMwMiB6IG0gNDYuMjYxNTgsLTUuNDQ2IGMgMC4wMTI3LC0wLjMwODIzIDAuMDc1NCwtMC4zNzA5MSAwLjE1OTg2LC0wLjE1OTg2IDAuMDc2NCwwLjE5MTAxIDAuMDY3LDAuNDE5MjEgLTAuMDIwOSwwLjUwNzEzIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ3LC0wLjA2ODQgLTAuMTM4OTksLTAuMzQ3MjcgeiBtIC0yNi40NTgzMywtMS41ODc0OSBjIDAuMDEyNywtMC4zMDgyNCAwLjA3NTQsLTAuMzcwOTIgMC4xNTk4NiwtMC4xNTk4NyAwLjA3NjQsMC4xOTEwMSAwLjA2NywwLjQxOTIxIC0wLjAyMDksMC41MDcxMyAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NiwtMC4wNjg0IC0wLjEzODk4LC0wLjM0NzI2IHogbSA1LjQwMzA4LC0xOC4zNjY1MSBjIDAuMjYzMzksLTAuMjkxMDQgMC41Mzg0MywtMC41MjkxNiAwLjYxMTE5LC0wLjUyOTE2IDAuMDcyOCwwIC0wLjA4MzIsMC4yMzgxMiAtMC4zNDY2MSwwLjUyOTE2IC0wLjI2MzM5LDAuMjkxMDUgLTAuNTM4NDMsMC41MjkxNyAtMC42MTExOSwwLjUyOTE3IC0wLjA3MjgsMCAwLjA4MzIsLTAuMjM4MTIgMC4zNDY2MSwtMC41MjkxNyB6IG0gLTMzLjYxNDU1LC0xLjkxODIyNiAtMS4wNDU4NywtMS4xMjQ0NzkgMS4xMjQ0OCwxLjA0NTg3MiBjIDEuMDQ1NzcsMC45NzI2NjEgMS4yNDYwNiwxLjIwMzA4MyAxLjA0NTg3LDEuMjAzMDgzIC0wLjA0MzIsMCAtMC41NDkyMiwtMC41MDYwMTIgLTEuMTI0NDgsLTEuMTI0NDc2IHogbSAtMjUuODUwNTYsMC4xMzcwMDIgYyAwLjYxODQ3LC0wLjA1NTcgMS42MzA1LC0wLjA1NTcgMi4yNDg5NiwwIDAuNjE4NDcsMC4wNTU2OSAwLjExMjQ1LDAuMTAxMjgyIC0xLjEyNDQ4LDAuMTAxMjgyIC0xLjIzNjkyLDAgLTEuNzQyOTQsLTAuMDQ1NTkgLTEuMTI0NDgsLTAuMTAxMjgyIHogbSA2Ny4yMjA3MSwtMS4zMDk5MjYgYyAwLjE5MSwtMC4wNzY0NCAwLjQxOTIsLTAuMDY3MDUgMC41MDcxMiwwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OSAtMC4zNDcyNiwwLjEzODk4NiAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg2LC0wLjE1OTg2MSB6IG0gNTkuNzc5MjksMC4wMDU2IGMgMC4xODE5MSwtMC4wNzM0IDAuNDc5NTYsLTAuMDczNCAwLjY2MTQ2LDAgMC4xODE5LDAuMDczNCAwLjAzMzEsMC4xMzM0NTYgLTAuMzMwNzMsMC4xMzM0NTYgLTAuMzYzOCwwIC0wLjUxMjYzLC0wLjA2MDA2IC0wLjMzMDczLC0wLjEzMzQ1NiB6IG0gLTQ1LjIxMTM2LC0yLjQwNDQ1NCBjIC0wLjMyOTA5LC0wLjQxOTY1NSAtMC4zMTk3NSwtMC40Mjg5OTUgMC4wOTk5LC0wLjA5OTkxIDAuNDQwNzEsMC4zNDU2NTEgMC41ODA4OSwwLjU2MjkyNyAwLjM2MzExLDAuNTYyOTI3IC0wLjA1NDksMCAtMC4yNjMyOSwtMC4yMDgzNTkgLTAuNDYzMDIsLTAuNDYzMDIxIHogTSAyNTQuNzgwNiw5MS40NDQ1MjMgYyAwLjE5MTAxLC0wLjA3NjQ0IDAuNDE5MjEsLTAuMDY3MDUgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OSAtMC4zNDcyNiwwLjEzODk4NiAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg3LC0wLjE1OTg2MSB6IG0gNjEuOTEyNSwtMS4zMjI5MTYgYyAwLjE5MTAxLC0wLjA3NjQ0IDAuNDE5MjEsLTAuMDY3MDUgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OCAtMC4zNDcyNiwwLjEzODk4NSAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg3LC0wLjE1OTg2MSB6IG0gNjAuMzI1LDAgYyAwLjE5MTAxLC0wLjA3NjQ0IDAuNDE5MjEsLTAuMDY3MDUgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OCAtMC4zNDcyNiwwLjEzODk4NSAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg3LC0wLjE1OTg2MSB6IE0gMzMyLjA4ODU1LDY4LjI0MTk3OCBjIDAsLTAuMDU0OTQgMC4yMDgzNiwtMC4yNjMzIDAuNDYzMDIsLTAuNDYzMDIxIDAuNDE5NjUsLTAuMzI5MTA3IDAuNDI4OTksLTAuMzE5NzQ5IDAuMDk5OSwwLjA5OTkgLTAuMzQ1NjUsMC40NDA3MjkgLTAuNTYyOTIsMC41ODA4ODcgLTAuNTYyOTIsMC4zNjMxMjQgeiBtIDUuODQxNzEsLTE3Ljc4MTUyNiBjIDAuMDEyNywtMC4zMDgyMjYgMC4wNzU0LC0wLjM3MDkxOSAwLjE1OTg2LC0wLjE1OTg1MyAwLjA3NjQsMC4xOTA5OTQgMC4wNjcsMC40MTkyIC0wLjAyMDksMC41MDcxMTkgLTAuMDg3OSwwLjA4NzkyIC0wLjE1MDQ2LC0wLjA2ODM1IC0wLjEzODk4LC0wLjM0NzI2NiB6IE0gMjgwLjYwMDYsMzMuMjg0NTgzIGMgMCwtMi4xODI4MTIgMC4wNDE0LC0zLjA0MDU3MyAwLjA5MTEsLTEuOTA2MTM1IDAuMDQ5NywxLjEzNDQzNiAwLjA0OTQsMi45MjAzNzMgMCwzLjk2ODc1IC0wLjA1MDEsMS4wNDgzNzUgLTAuMDkwOCwwLjEyMDE5OCAtMC4wOTA0LC0yLjA2MjYxNSB6IG0gNDEuNDk5MTgsLTc0LjUzOTQ2IC0wLjA2NTQsLTQ3LjU1MTk2MyAtNC4wMzQ5LC0wLjA4MDQ2IC00LjAzNDg5LC0wLjA4MDQ2IDQuMDQzMiwtMC4wNTg3MiBjIDMuMDM1NDMsLTAuMDQ0MDkgNC4wNzQ1MywwLjAyMzcxIDQuMTY4OTQsMC4yNzIwMDggMC4wNjkyLDAuMTgxOTAxIDAuMDk0OCwyMS42NDI5MTYgMC4wNTcxLDQ3LjY5MTE0NSBsIC0wLjA2ODYsNDcuMzYwNDE1MSB6IG0gNTQuODMxMywtNS40OTY5OTYgYyAwLC0xNi45NTMxNzcgMC4wMzE3LC0yMy44ODg1NjcgMC4wNzA0LC0xNS40MTE5NzkgMC4wMzg4LDguNDc2NTg5IDAuMDM4OCwyMi4zNDczNjkgMCwzMC44MjM5NTggLTAuMDM4Nyw4LjQ3NjU4OCAtMC4wNzA0LDEuNTQxMTk4IC0wLjA3MDQsLTE1LjQxMTk3OSB6IG0gLTk2LjMzMDQ4LC04LjMzNDM3NSBjIDAsLTIuMTgyODEyIDAuMDQxNCwtMy4wNDA1NzMgMC4wOTExLC0xLjkwNjEzNSAwLjA0OTcsMS4xMzQ0MzYgMC4wNDk0LDIuOTIwMzczIDAsMy45Njg3NSAtMC4wNTAxLDEuMDQ4Mzc0IC0wLjA5MDgsMC4xMjAxOTggLTAuMDkwNCwtMi4wNjI2MTUgeiIKICAgICAgICAgICAgIGlkPSJwYXRoNzczMiIgLz48cGF0aAogICAgICAgICAgICAgc3R5bGU9ImZpbGw6IzAwMDAwMDtmaWxsLW9wYWNpdHk6MTtzdHJva2U6I2YzZjNmMztzdHJva2Utd2lkdGg6MC4yNjQ1ODM7c3Ryb2tlLW9wYWNpdHk6MSIKICAgICAgICAgICAgIGQ9Im0gMzE0LjU3NjQ0LDE2Mi4wODgyMiBjIDAuMTkxLC0wLjA3NjQgMC40MTkyLC0wLjA2NyAwLjUwNzEyLDAuMDIwOSAwLjA4NzksMC4wODc5IC0wLjA2ODQsMC4xNTA0NyAtMC4zNDcyNiwwLjEzODk5IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NCAtMC4xNTk4NiwtMC4xNTk4NiB6IG0gMi44OTM4OCwwLjAwNiBjIDAuMTgxOSwtMC4wNzM0IDAuNDc5NTUsLTAuMDczNCAwLjY2MTQ2LDAgMC4xODE5LDAuMDczNCAwLjAzMzEsMC4xMzM0NiAtMC4zMzA3MywwLjEzMzQ2IC0wLjM2MzgxLDAgLTAuNTEyNjMsLTAuMDYwMSAtMC4zMzA3MywtMC4xMzM0NiB6IG0gNTYuOTAxOTUsLTAuMDA2IGMgMC4xOTEsLTAuMDc2NCAwLjQxOTIxLC0wLjA2NyAwLjUwNzEzLDAuMDIwOSAwLjA4NzksMC4wODc5IC0wLjA2ODQsMC4xNTA0NyAtMC4zNDcyNywwLjEzODk5IC0wLjMwODI0LC0wLjAxMjcgLTAuMzcwOTIsLTAuMDc1NCAtMC4xNTk4NiwtMC4xNTk4NiB6IG0gMy4xNTg0NiwwLjAwNiBjIDAuMTgxOTEsLTAuMDczNCAwLjQ3OTU2LC0wLjA3MzQgMC42NjE0NiwwIDAuMTgxOSwwLjA3MzQgMC4wMzMxLDAuMTMzNDYgLTAuMzMwNzMsMC4xMzM0NiAtMC4zNjM4LDAgLTAuNTEyNjMsLTAuMDYwMSAtMC4zMzA3MywtMC4xMzM0NiB6IG0gLTEyNC4yMTY4NCwtMS4zMzEwMyBjIDAuMjU3NDQsLTAuMDY3MSAwLjYxNDYyLC0wLjA2MjcgMC43OTM3NSwwLjAxIDAuMTc5MTUsMC4wNzI1IC0wLjAzMTUsMC4xMjczNCAtMC40NjgwNSwwLjEyMTk3IC0wLjQzNjU2LC0wLjAwNSAtMC41ODMxMiwtMC4wNjQ3IC0wLjMyNTcsLTAuMTMxNzkgeiBtIDc3Ljk4MDkxLC00LjQ0NjkxIGMgMC4zNDE3NiwtMC4zNjM4IDAuNjgwOTMsLTAuNjYxNDYgMC43NTM2OSwtMC42NjE0NiAwLjA3MjgsMCAtMC4xNDczNSwwLjI5NzY2IC0wLjQ4OTExLDAuNjYxNDYgLTAuMzQxNzYsMC4zNjM4IC0wLjY4MDkzLDAuNjYxNDYgLTAuNzUzNjksMC42NjE0NiAtMC4wNzI4LDAgMC4xNDczNCwtMC4yOTc2NiAwLjQ4OTExLC0wLjY2MTQ2IHogbSAyNy43NDc0OSwwLjE5ODQ0IGMgLTAuMzI5MDksLTAuNDE5NjYgLTAuMzE5NzUsLTAuNDI5IDAuMDk5OSwtMC4wOTk5IDAuMjU0NjYsMC4xOTk3NCAwLjQ2MzAyLDAuNDA4MDkgMC40NjMwMiwwLjQ2MzAyIDAsMC4yMTc3OCAtMC4yMTcyNywwLjA3NzYgLTAuNTYyOTIsLTAuMzYzMTEgeiBtIC0xMTAuMDk5MDYsLTMuNDM2MiBjIDAuNzYzOTksLTAuMDUzNCAyLjAxNDE0LC0wLjA1MzQgMi43NzgxMywwIDAuNzYzOTgsMC4wNTM0IDAuMTM4OTEsMC4wOTcyIC0xLjM4OTA2LDAuMDk3MiAtMS41Mjc5NywwIC0yLjE1MzA1LC0wLjA0MzcgLTEuMzg5MDcsLTAuMDk3MiB6IG0gNDQuMjcyNDQsLTIwLjA2NzYxIGMgMC4wMTI3LC0wLjMwODI0IDAuMDc1NCwtMC4zNzA5MiAwLjE1OTg2LC0wLjE1OTg2IDAuMDc2NCwwLjE5MSAwLjA2NywwLjQxOTIgLTAuMDIwOSwwLjUwNzEyIC0wLjA4NzksMC4wODc5IC0wLjE1MDQ3LC0wLjA2ODQgLTAuMTM4OTgsLTAuMzQ3MjYgeiBtIDM2LjI0NzkyLC0wLjUyOTE3IGMgMC4wMTI3LC0wLjMwODI0IDAuMDc1NCwtMC4zNzA5MiAwLjE1OTg2LC0wLjE1OTg2IDAuMDc2NCwwLjE5MSAwLjA2NywwLjQxOTIxIC0wLjAyMDksMC41MDcxMyAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NywtMC4wNjg0IC0wLjEzODk5LC0wLjM0NzI3IHogbSAyOC41NzUsLTEuODUyMDggYyAwLjAxMjcsLTAuMzA4MjQgMC4wNzU0LC0wLjM3MDkyIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxIDAuMDY3LDAuNDE5MiAtMC4wMjA5LDAuNTA3MTIgLTAuMDg3OSwwLjA4NzkgLTAuMTUwNDcsLTAuMDY4NCAtMC4xMzg5OSwtMC4zNDcyNiB6IG0gMCwtOC43MzEyNSBjIDAuMDEyNywtMC4zMDgyNCAwLjA3NTQsLTAuMzcwOTIgMC4xNTk4NiwtMC4xNTk4NiAwLjA3NjQsMC4xOTEgMC4wNjcsMC40MTkyIC0wLjAyMDksMC41MDcxMiAtMC4wODc5LDAuMDg3OSAtMC4xNTA0NywtMC4wNjg0IC0wLjEzODk5LC0wLjM0NzI2IHogbSAtODQuOTMxMjUsLTAuMjY0NTkgYyAwLjAxMjcsLTAuMzA4MjMgMC4wNzU0LC0wLjM3MDkxIDAuMTU5ODYsLTAuMTU5ODYgMC4wNzY0LDAuMTkxMDEgMC4wNjcsMC40MTkyMSAtMC4wMjA5LDAuNTA3MTMgLTAuMDg3OSwwLjA4NzkgLTAuMTUwNDcsLTAuMDY4NCAtMC4xMzg5OSwtMC4zNDcyNyB6IG0gNTYuMzc3MTUsLTEuNjk3NzUgYyAwLC0wLjM2MzggMC4wNjAxLC0wLjUxMjYzIDAuMTMzNDYsLTAuMzMwNzMgMC4wNzM0LDAuMTgxOTEgMC4wNzM0LDAuNDc5NTYgMCwwLjY2MTQ2IC0wLjA3MzQsMC4xODE5IC0wLjEzMzQ2LDAuMDMzMSAtMC4xMzM0NiwtMC4zMzA3MyB6IE0gMzYzLjU3Mzk2LDEwMy40MzIgYyAwLC0wLjA1NDkgMC4yMDgzNiwtMC4yNjMyOSAwLjQ2MzAyLC0wLjQ2MzAyIDAuNDE5NjYsLTAuMzI5MDkgMC40MjksLTAuMzE5NzUgMC4wOTk5LDAuMDk5OSAtMC4zNDU2NSwwLjQ0MDcxIC0wLjU2MjkzLDAuNTgwODkgLTAuNTYyOTMsMC4zNjMxMSB6IG0gLTM5LjU4MDM0LC0yLjYxMjA3IC0wLjUwNDAzLC0wLjU5NTMxIDAuNTk1MzEsMC41MDQwMyBjIDAuNTU5NDQsMC40NzM2NSAwLjcxNTc1LDAuNjg2NTkgMC41MDQwMywwLjY4NjU5IC0wLjA1MDIsMCAtMC4zMTgxMSwtMC4yNjc4OSAtMC41OTUzMSwtMC41OTUzMSB6IG0gLTcxLjQ3MzQ4LC0xLjcwNDcxMyBjIDAuMjU3NDQsLTAuMDY3MDcgMC42MTQ2MiwtMC4wNjI2OCAwLjc5Mzc1LDAuMDA5OCAwLjE3OTE1LDAuMDcyNDcgLTAuMDMxNSwwLjEyNzM0NCAtMC40NjgwNSwwLjEyMTk3MyAtMC40MzY1NiwtMC4wMDUzIC0wLjU4MzEyLC0wLjA2NDY5IC0wLjMyNTcsLTAuMTMxNzg5IHogbSA2Mi44NTAwNSwtMS4zMjAyOTcgYyAwLjE5MSwtMC4wNzY0NCAwLjQxOTIsLTAuMDY3MDUgMC41MDcxMiwwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OSAtMC4zNDcyNiwwLjEzODk4NiAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg2LC0wLjE1OTg2MSB6IG0gNTkuNzk1ODMsMCBjIDAuMTkxLC0wLjA3NjQ0IDAuNDE5MjEsLTAuMDY3MDUgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OSAtMC4zNDcyNywwLjEzODk4NiAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg2LC0wLjE1OTg2MSB6IG0gMS44NTIwOCwwIGMgMC4xOTEwMSwtMC4wNzY0NCAwLjQxOTIxLC0wLjA2NzA1IDAuNTA3MTMsMC4wMjA5IDAuMDg3OSwwLjA4NzkyIC0wLjA2ODQsMC4xNTA0NjkgLTAuMzQ3MjYsMC4xMzg5ODYgLTAuMzA4MjQsLTAuMDEyNyAtMC4zNzA5MiwtMC4wNzU0MSAtMC4xNTk4NywtMC4xNTk4NjEgeiBtIC03Ni4xNTAzOSwtMS40ODk1NTEgYyAwLC0wLjA0NTU0IDAuMzg2OTYsLTAuNDMyNDg4IDAuODU5OSwtMC44NTk4OTYgbCAwLjg1OTg5LC0wLjc3NzEwOCAtMC43NzcxLDAuODU5ODk2IGMgLTAuNzI0MzgsMC44MDE1NTUgLTAuOTQyNjksMC45ODE1MjUgLTAuOTQyNjksMC43NzcxMDggeiBtIDU4LjIwODM0LC0wLjI4MTcwMiBjIDAsLTAuMDU0OTMgMC4yMDgzNiwtMC4yNjMyODcgMC40NjMwMiwtMC40NjMwMjEgMC40MTk2NSwtMC4zMjkwODkgMC40Mjg5OSwtMC4zMTk3NDkgMC4wOTk5LDAuMDk5OTEgLTAuMzQ1NjUsMC40NDA3MTYgLTAuNTYyOTIsMC41ODA4OTMgLTAuNTYyOTIsMC4zNjMxMTQgeiBNIDI1My43MDU3Myw5MS40NDk5NzQgYyAwLjE4MTkxLC0wLjA3MzQgMC40Nzk1NiwtMC4wNzM0IDAuNjYxNDYsMCAwLjE4MTksMC4wNzM0IDAuMDMzMSwwLjEzMzQ1NSAtMC4zMzA3MywwLjEzMzQ1NSAtMC4zNjM4LDAgLTAuNTEyNjMsLTAuMDYwMDYgLTAuMzMwNzMsLTAuMTMzNDU1IHogbSAxMjIuNTE4NjIsLTEuMzI4NDIgYyAwLjE5MTAxLC0wLjA3NjQ0IDAuNDE5MjEsLTAuMDY3MDUgMC41MDcxMywwLjAyMDkgMC4wODc5LDAuMDg3OTIgLTAuMDY4NCwwLjE1MDQ2OCAtMC4zNDcyNiwwLjEzODk4NSAtMC4zMDgyNCwtMC4wMTI3IC0wLjM3MDkyLC0wLjA3NTQxIC0wLjE1OTg3LC0wLjE1OTg2MSB6IE0gMzE0LjAzMDczLDczLjQ1ODMxMyBjIDAuMTgxOTEsLTAuMDczNCAwLjQ3OTU2LC0wLjA3MzQgMC42NjE0NiwwIDAuMTgxOSwwLjA3MzQgMC4wMzMxLDAuMTMzNDUzIC0wLjMzMDczLDAuMTMzNDUzIC0wLjM2MzgsMCAtMC41MTI2MywtMC4wNjAwNiAtMC4zMzA3MywtMC4xMzM0NTMgeiBtIDMuOTY4NzUsMCBjIDAuMTgxOTEsLTAuMDczNCAwLjQ3OTU2LC0wLjA3MzQgMC42NjE0NiwwIDAuMTgxOSwwLjA3MzQgMC4wMzMxLDAuMTMzNDUzIC0wLjMzMDczLDAuMTMzNDUzIC0wLjM2MzgsMCAtMC41MTI2MywtMC4wNjAwNiAtMC4zMzA3MywtMC4xMzM0NTMgeiBtIC0xOC44NzY2OSwtNi41MDU1MDEgLTAuNTA0MDQsLTAuNTk1MzEzIDAuNTk1MzIsMC41MDQwMjkgYyAwLjU1OTQzLDAuNDczNjYyIDAuNzE1NzUsMC42ODY1OTYgMC41MDQwMywwLjY4NjU5NiAtMC4wNTAyLDAgLTAuMzE4MTEsLTAuMjY3ODkgLTAuNTk1MzEsLTAuNTk1MzEyIHogbSA4NS4yMTYyOCwtMzUuNjUyNjAzIGMgMCwtMTUuNjQzNDkgMC4wMzE5LC0yMi4wNDMwOTg5IDAuMDcwOCwtMTQuMjIxMzU0IDAuMDM4OSw3LjgyMTc0NCAwLjAzODksMjAuNjIwOTYzIDAsMjguNDQyNzA3IC0wLjAzODksNy44MjE3NDUgLTAuMDcwOCwxLjQyMjEzNiAtMC4wNzA4LC0xNC4yMjEzNTMgeiBtIC04OS44MDA0OCwyMS4wMTIzMjYgYyAwLjAxMjcsLTAuMzA4MjI2IDAuMDc1NCwtMC4zNzA5MTkgMC4xNTk4NiwtMC4xNTk4NTMgMC4wNzY0LDAuMTkwOTk1IDAuMDY3LDAuNDE5MjAxIC0wLjAyMDksMC41MDcxMTkgLTAuMDg3OSwwLjA4NzkyIC0wLjE1MDQ3LC0wLjA2ODM1IC0wLjEzODk5LC0wLjM0NzI2NiB6IG0gOS4zNjY0OSwtMjQuODQ4Nzg1IGMgMmUtNSwtMTMuNjc4OTU4IDAuMDMyMiwtMTkuMjM2MTEyNSAwLjA3MTQsLTEyLjM0OTIzMSAwLjAzOTMsNi44ODY4ODIgMC4wMzkzLDE4LjA3ODc1NyAtMmUtNSwyNC44NzA4MzMgLTAuMDM5Myw2Ljc5MjA3NiAtMC4wNzE0LDEuMTU3MzU2IC0wLjA3MTQsLTEyLjUyMTYwMiB6IG0gMzQuMDY1NjgsMjEuODI4MTI1IGMgMCwtMC41MDkzMjMgMC4wNTQ1LC0wLjcxNzY4MiAwLjEyMSwtMC40NjMwMjEgMC4wNjY2LDAuMjU0NjYxIDAuMDY2NiwwLjY3MTM4IDAsMC45MjYwNDIgLTAuMDY2NiwwLjI1NDY2MSAtMC4xMjEsMC4wNDYzIC0wLjEyMSwtMC40NjMwMjEgeiBNIDI1OS4xMTEwMSwyOS4yNDk5MSBjIDMuODgyNDIsLTAuMDQxMjIgMTAuMzExNzksLTAuMDQxMjUgMTQuMjg3NSwtNy43ZS01IDMuOTc1NzEsMC4wNDExOCAwLjc5OTIsMC4wNzQ5IC03LjA1ODkyLDAuMDc0OTQgLTcuODU4MTMsNC4yZS01IC0xMS4xMTA5OSwtMC4wMzM2NSAtNy4yMjg1OCwtMC4wNzQ4NiB6IE0gMjgzLjUxMTAyLDYuODI2MjUwOCBjIDAsLTIuMTgyODEyNSAwLjA0MTQsLTMuMDQwNTczMSAwLjA5MTEsLTEuOTA2MTM1MSAwLjA0OTcsMS4xMzQ0MzU1IDAuMDQ5NCwyLjkyMDM3MjkgMCwzLjk2ODc1IC0wLjA1MDEsMS4wNDgzNzQzIC0wLjA5MDgsMC4xMjAxOTc1IC0wLjA5MDQsLTIuMDYyNjE0OSB6IG0gMzIuNTA0MDksLTAuNTkzNTQyNSBjIDEuMTI3NzksLTAuMDQ5NTk2IDIuOTczMjUsLTAuMDQ5NTk2IDQuMTAxMDQsMCAxLjEyNzc5LDAuMDQ5NTk2IDAuMjA1MDUsMC4wOTAxNzUgLTIuMDUwNTIsMC4wOTAxNzUgLTIuMjU1NTcsMCAtMy4xNzgzMSwtMC4wNDA1NzkgLTIuMDUwNTIsLTAuMDkwMTc1IHogbSAtNTYuOTA0MSwtNjUuMzUzNjI5MyBjIDMuODgyNDIsLTAuMDQxMjIgMTAuMzExNzksLTAuMDQxMjUgMTQuMjg3NSwtNy43ZS01IDMuOTc1NzEsMC4wNDExOCAwLjc5OTIsMC4wNzQ5IC03LjA1ODkyLDAuMDc0OTQgLTcuODU4MTMsNC4yZS01IC0xMS4xMTA5OSwtMC4wMzM2NSAtNy4yMjg1OCwtMC4wNzQ4NiB6IG0gMjQuNDAwMDEsLTIyLjQyMzY2IGMgMCwtMi4xODI4MTIgMC4wNDE0LC0zLjA0MDU3MyAwLjA5MTEsLTEuOTA2MTM1IDAuMDQ5NywxLjEzNDQzNiAwLjA0OTQsMi45MjAzNzMgMCwzLjk2ODc1IC0wLjA1MDEsMS4wNDgzNzUgLTAuMDkwOCwwLjEyMDE5OCAtMC4wOTA0LC0yLjA2MjYxNSB6IG0gMTE1LjA5Mzc1LDAgYyAwLC0yLjE4MjgxMiAwLjA0MTQsLTMuMDQwNTczIDAuMDkxMSwtMS45MDYxMzUgMC4wNDk3LDEuMTM0NDM2IDAuMDQ5NCwyLjkyMDM3MyAwLDMuOTY4NzUgLTAuMDUwMSwxLjA0ODM3NSAtMC4wOTA4LDAuMTIwMTk4IC0wLjA5MDQsLTIuMDYyNjE1IHoiCiAgICAgICAgICAgICBpZD0icGF0aDc3MzAiIC8+PHBhdGgKICAgICAgICAgICAgIGlkPSJwYXRoNzcyOCIKICAgICAgICAgICAgIHN0eWxlPSJkaXNwbGF5OmlubGluZTtmaWxsOiMwMDAwMDA7ZmlsbC1vcGFjaXR5OjE7c3Ryb2tlOiNmM2YzZjM7c3Ryb2tlLXdpZHRoOjAuMjY0NTgzO3N0cm9rZS1vcGFjaXR5OjEiCiAgICAgICAgICAgICBpbmtzY2FwZTpsYWJlbD0icGF0aDc3MjgiCiAgICAgICAgICAgICBkPSJtIC0zNDEuNTQxMDIsLTE3NS42MDM1MiBjIDAsMTQzLjc1NzE2NiAwLDI4Ny41MTQzMyAwLDQzMS4yNzE0OSAxNDEuOTkzNDksMCAyODMuOTg2OTg0LDAgNDI1Ljk4MDQ3MywwIDAsLTE0My45MzM2IDAsLTI4Ny44NjcxODkgMCwtNDMxLjgwMDc4IC0xNDEuOTkzNDg5LDAgLTI4My45ODY5ODMsMCAtNDI1Ljk4MDQ3MywwIDAsMC4xNzY0MyAwLDAuMzUyODYgMCwwLjUyOTI5IHogbSA0NDEuMzI2MTc2LDAgYyAwLDE0My43NTcxNjYgMCwyODcuNTE0MzMgMCw0MzEuMjcxNDkgMTQzLjkzMjk0NCwwIDI4Ny44NjU4ODQsMCA0MzEuNzk4ODI0LDAgMCwtMTQzLjkzMzYgMCwtMjg3Ljg2NzE4OSAwLC00MzEuODAwNzggLTE0My45MzI5NCwwIC0yODcuODY1ODgsMCAtNDMxLjc5ODgyNCwwIDAsMC4xNzY0MyAwLDAuMzUyODYgMCwwLjUyOTI5IHogbSAtMjI4LjMzNTkzNiw4LjQ2NjggYyA2Ny45OTgwNDYsMCAxMzUuOTk2MDkyNSwwIDIwMy45OTQxMzksMCAwLDEzNy45MzYxOTkgMCwyNzUuODcyNCAwLDQxMy44MDg2IC0xMzUuOTk2MDkzLC0xMGUtNiAtMjcxLjk5MjE4OSwwIC00MDcuOTg4Mjc5LDAgMCwtMTM3LjkzNjIgMCwtMjc1Ljg3MjQwMSAwLC00MTMuODA4NiA2Ny45OTgwNSwwIDEzNS45OTYwOSwwIDIwMy45OTQxNCwwIHogbSA0NDQuMjM0MzcsMCBjIDY4Ljk2ODEsMCAxMzcuOTM2MiwwIDIwNi45MDQzLDAgMCwxMzcuOTM2MTk5IDAsMjc1Ljg3MjQgMCw0MTMuODA4NiAtMTM3LjkzNTU1LDAgLTI3NS44NzEwOSwtMTBlLTYgLTQxMy44MDY2NCwwIDAsLTEzNy45MzYyIDAsLTI3NS44NzI0MDEgMCwtNDEzLjgwODYgNjguOTY3NDUsMCAxMzcuOTM0OSwwIDIwNi45MDIzNCwwIHogbSAtMi4xMTUyMyw3OC4zMTY0MDggYyAwLDMxLjgzNzg5IDAsNjMuNjc1NzgxIDAsOTUuNTEzNjcxNCAyLjk5ODcsMCA1Ljk5NzQsMCA4Ljk5NjA5LDAgMCwtMzIuMDE0MzIzNCAwLC02NC4wMjg2NDU0IDAsLTk2LjA0Mjk2ODQgLTIuOTk4NjksMCAtNS45OTczOSwwIC04Ljk5NjA5LDAgMCwwLjE3NjQzMiAwLDAuMzUyODY0IDAsMC41MjkyOTcgeiBtIC03MS40Mzc1LDMuMTczODI4IGMgMCwyMy4zNzgyNTUgMCw0Ni43NTY1MSAwLDcwLjEzNDc2NSAzLjQ4MzA5LC0wLjA1MjQ1IDYuOTY2MTQsLTAuMTA3Mjg4IDEwLjQ0OTIyLC0wLjE2MDE1NiAwLjA0NTcsLTExLjY4Mjk0IDAuMDkwOSwtMjMuMzY1ODgxIDAuMTM0NzYsLTM1LjA0ODgyOCA5LjQzNjIsMCAxOC44NzI0LDAgMjguMzA4NiwwIDAsLTIuOTEwMTU2IDAsLTUuODIwMzEzIDAsLTguNzMwNDY5IC05LjQzNjg1LDAgLTE4Ljg3MzcsMCAtMjguMzEwNTUsMCAwLC01LjkwOTUwNSAwLC0xMS44MTkwMSAwLC0xNy43Mjg1MTYgMTAuNDA2OSwxMGUtNyAyMC44MTM4LDAgMzEuMjIwNywwIDAsLTIuOTk4Njk3IDAsLTUuOTk3Mzk1IDAsLTguOTk2MDkzIC0xMy45MzQyNCwwIC0yNy44Njg0OSwwIC00MS44MDI3MywwIDAsMC4xNzY0MzIgMCwwLjM1Mjg2NCAwLDAuNTI5Mjk3IHogbSAxMDIuOTIxODcsMCBjIDAsMi44MjIyNjUgMCw1LjY0NDUzMSAwLDguNDY2Nzk2IDcuMzIwMzIsMCAxNC42NDA2MywxMGUtNyAyMS45NjA5NCwwIDAsMjAuNTQ5NDggMCw0MS4wOTg5NTkgMCw2MS42NDg0MzggMy40Mzk0NSwwIDYuODc4OTEsMCAxMC4zMTgzNiwwIDAsLTIwLjU0OTQ3OSAwLC00MS4wOTg5NTggMCwtNjEuNjQ4NDM4IDcuMjMxNzcsMCAxNC40NjM1NCwxMGUtNyAyMS42OTUzMSwwIDAsLTIuOTk4Njk3IDAsLTUuOTk3Mzk1IDAsLTguOTk2MDkzIC0xNy45OTE1MywwIC0zNS45ODMwNywwIC01My45NzQ2MSwwIDAsMC4xNzY0MzIgMCwwLjM1Mjg2NCAwLDAuNTI5Mjk3IHogTSAyNDIuMTMwODYsMi43MjQ2MDk0IGMgMCwyMy4zNzgyNTU2IDAsNDYuNzU2NTEwNiAwLDcwLjEzNDc2NTYgMy40ODMwOSwtMC4wNTI0NSA2Ljk2NjE0LC0wLjEwNzI4OCAxMC40NDkyMiwtMC4xNjAxNTYgMC4wNDU3LC0xMS42ODI5NCAwLjA5MDksLTIzLjM2NTg4MiAwLjEzNDc2LC0zNS4wNDg4MjggOS40MzYyLDAgMTguODcyNCwwIDI4LjMwODYsMCAwLC0yLjkxMDgwOCAwLC01LjgyMTYxNSAwLC04LjczMjQyMiAtOS40MzY4NSwwIC0xOC44NzM3LDAgLTI4LjMxMDU1LDAgMCwtNS45MDg4NTQgMCwtMTEuODE3NzA5IDAsLTE3LjcyNjU2MyAxMC40MDY5LDAgMjAuODEzOCwwIDMxLjIyMDcsMCAwLC0yLjk5ODY5NzcgMCwtNS45OTczOTU2IDAsLTguOTk2MDkzNSAtMTMuOTM0MjQsMCAtMjcuODY4NDksMCAtNDEuODAyNzMsMCAwLDAuMTc2NDMyMyAwLDAuMzUyODY0NiAwLDAuNTI5Mjk2OSB6IG0gNTEuODU3NDIsMCBjIDAuMDI4MiwxNC40MzkxODg2IC0wLjA2NTQsMjguODc5MTkyNiAwLjA5Miw0My4zMTc3Njg2IDAuMTE2MDgsNC40MDE3IDAuMDYyOSw4Ljg0NjI2MiAwLjg3MDg4LDEzLjE5MDA0NCAwLjk1MjQ4LDQuNDQ4MDQ3IDMuNTg1MTgsOC41Njg5NDUgNy40MjU1LDExLjA2MDU4NCA0LjU2MTMxLDMuMDM5MDc3IDEwLjIxNDE2LDQuMDM0MjE3IDE1LjYxNTkzLDMuNjY3NDk2IDQuMDY1MzEsLTAuMTEzNjY0IDguMTUwNTIsLTEuMTE5MDUxIDExLjYyMDU0LC0zLjI4NTcxMiAzLjc2MjA1LC0yLjI2NjYxNyA2LjY3NTg5LC01Ljk2OTg2OCA3LjcyNjIsLTEwLjI2MTUzNyAxLjAzMjU0LC00LjE1OTg1NCAxLjAyNTM2LC04LjQ4MjU5MyAxLjE5MTAyLC0xMi43NDA4ODkgMC4yNjM0MSwtMTIuOTgyNTE1IDAuMTM3NTgsLTI1Ljk2ODkyMiAwLjE3MjIzLC0zOC45NTMyMjMzIDEuN2UtNCwtMi4xNzQ2MDk0IDQuNWUtNCwtNC4zNDkyMTg4IDUuM2UtNCwtNi41MjM4MjgyIC0zLjUyNzk5LDAgLTcuMDU1OTgsMCAtMTAuNTgzOTgsMCAtMC4wMzA3LDE3LjExNDE5OTUgMC4wOCwzNC4yMjk0OTg1IC0wLjEzMzI3LDUxLjM0Mjc4MzUgLTAuMDY3NywyLjAyOTkzNSAwLjEyMzkyLDQuMTYyNzMgLTAuODA3NjgsNi4wNDE4NTcgLTEuNDA5OSwzLjI3NTgwNyAtNC44NTc5Miw1LjIxNDk0NyAtOC4yODc3Myw1LjY0NzYzNiAtMy4xNTI3MSwwLjQxMzgyNyAtNi42NDU4MiwwLjEyMTU1OCAtOS41NTA2MiwtMS40MDMzNyAtMS42NzY2NywtMS4xMTA4MTIgLTMuMjM0MjYsLTIuNTgyNzIgLTQuMDUzOCwtNC40NDg2NzkgLTAuNjU2NzUsLTEuODIzMTEyIC0wLjU1MzE4LC0zLjY2MDI1NCAtMC42NzA5NywtNS41NTEwNzIgLTAuMjQ1NDIsLTEwLjQ1NzcxNyAtMC4xODYwNywtMjAuOTIwMDAyIC0wLjI2MTY0LC0zMS4zNzk4NjkgLTAuMDI5MiwtNi43NDk3NjIgLTAuMDU5MiwtMTMuNDk5NTIxNCAtMC4wODc4LC0yMC4yNDkyODY1IC0zLjQyNTc4LDAgLTYuODUxNTYsMCAtMTAuMjc3MzQsMCAwLDAuMTc2NDMyMyAwLDAuMzUyODY0NiAwLDAuNTI5Mjk2OSB6IG0gNDkuNzQyMTksMC4yNTU4NTk0IGMgMCwyMy4yODY0NTgyIDAsNDYuNTcyOTE2MiAwLDY5Ljg1OTM3NTIgMy43MDQ0MywwIDcuNDA4ODUsMCAxMS4xMTMyOCwwIDAuMDM0OSwtMTcuNzcxNTU2IC0wLjA1NTYsLTM1LjU0Mzk4OSAwLjEzMzEsLTUzLjMxNDgxOSAwLjA3NjcsLTAuMzMxMzU4IC0wLjExMDYyLC0xLjg2NzM1MiAwLjE2NjQzLC0xLjI4NDcwOSA4LjcxNjg4LDE4LjEzMzEyMiAxNy4zMzU1NiwzNi4zMDM5ODkgMjUuOTk5Myw1NC40NjI4MDkgNC41NTA3NiwwLjA1MjI1IDkuMTAxNTUsMC4xMDI2MTkgMTMuNjUyMzQsMC4xNTIzNDQgMCwtMjMuNDY0ODQ0IDAsLTQ2LjkyOTY4OCAwLC03MC4zOTQ1MzE1IC0zLjYxNTg4LDAgLTcuMjMxNzcsMCAtMTAuODQ3NjUsMCAtMC4wMjY1LDE3Ljc3NTcwODUgMC4wNzIyLDM1LjU1MjI0MjUgLTAuMTA5MTgsNTMuMzI3MjkwNSAtMC4wNjMzLDAuMzkxMjk5IDAuMDgyOSwxLjcyMTI1OSAtMC4xMTk4NSwxLjQ4NzQ0OCAtOC44MTM1MywtMTguMTgyNDQyIC0xNy40Mzg0OSwtMzYuNDQ2ODg5IC0yNi4xNTE4MywtNTQuNjc4MDE5OCAtNC42MTE5NywtMC4wNTIzNjEgLTkuMjIzOTUsLTAuMTAyNDE2NyAtMTMuODM1OTQsLTAuMTUyMzQzNyAwLDAuMTc4Mzg1NCAwLDAuMzU2NzcwOCAwLDAuNTM1MTU2MyB6IE0gMzE0LjU1MjczLDg5LjkyOTY4OCBjIC0yLjg2Nzk5LDAuMDE5MSAtNS43NjcyNCwwLjUyNDc3NyAtOC4zMjY2NywxLjg2Nzc0NyAtMi43MzY0LDEuMzI4NjQyIC00Ljk0MzgxLDMuNTI4NTA1IC02LjkwNjU2LDUuODA5NTEgLTIuMDM4MjUsMi41MDQyNTUgLTMuMjAzNTQsNS41ODQ1NTUgLTQuMTk4Myw4LjYyMTQyNSAtMS40MTQwMSw0LjU1MDczIC0yLjE0NTE2LDkuMjk2NDMgLTIuMjY1ODYsMTQuMDU3ODUgLTAuMjM2OSw2LjUxNzE0IC0wLjM1NTUxLDEzLjA5NTIzIDAuNzgxMTMsMTkuNTQyMzkgMC45OTYzOSw1Ljg0NzczIDIuNzk0MTYsMTEuODI1OTcgNi43NTU0MiwxNi4zODM2OSAzLjA1Mjc1LDMuNTYwOCA3LjUzOTE1LDUuNzA4MiAxMi4xNzAwOSw2LjIyMDk5IDIuMDIyNzgsMC4yODE2NyA0LjA3Mjk1LDAuNDIzOTIgNi4xMDM1MiwwLjEyNjgyIDQuNDM1MiwtMC4zNDAyIDguOTE0MjYsLTEuODYyMzUgMTIuMTY1NjIsLTQuOTkyMTcgNC4wMTQzNCwtMy43NjY1MSA2LjI0MTQ5LC05LjAxODU4IDcuNDUzMzcsLTE0LjMwMDczIDAuOTkzNjEsLTQuMjI0MTUgMS42MDkzLC04LjU0OTI5IDEuNTU4MTksLTEyLjg5NjkgLTAuMDI0LC00LjU1NDg3IDAuMTUyOTYsLTkuMTIzMTYgLTAuMjMxNjMsLTEzLjY2NjgzIC0wLjY4MDUsLTUuNTkzNDEgLTEuODM0NjEsLTExLjI0OTgxIC00LjQ3NjM5LC0xNi4yNzc0OCAtMi4wMTM4NywtMy44NzY0MjQgLTUuMjc4NzcsLTcuMTMzOTg5IC05LjMyMTM5LC04Ljg1NTUyNSAtMi4zMDc2LC0xLjE5NDU2NCAtNC45MTI2OCwtMS42MzQ1OSAtNy40OTEyNCwtMS42Mzc0OTIgLTEuMjU2MiwtMC4wMzAwMyAtMi41MTI5MiwtMC4wMjE5NSAtMy43NjkzLC0wLjAwMzMgeiBtIDU5LjcwODk5LDAuMDA3OCBjIC0zLjIwNjk3LDAuMDMwMzQgLTYuNDQzMzgsMC41NTU4MjQgLTkuMzUyNjEsMS45NTY4ODIgLTUuMTA2NjEsMi4xNTU3MDEgLTkuMzI1NDgsNi4xNjE3NDcgLTExLjk4MDk1LDExLjAwNDIyIC0yLjY1NzA4LDQuNzg1MjggLTQuMTE0NTIsMTAuMTY5MSAtNC43NzYwMiwxNS41NzkxOCAtMC4zODg0OSw0LjkxNzI0IC0wLjQyNTY5LDkuODY5ODcgLTAuMTAwNjIsMTQuNzkxODcgMC42NDczOSw1Ljk3Njc2IDIuMjI1MTcsMTEuOTU1MTYgNS4zMTE3NiwxNy4xNTYxMyAyLjg3MjA2LDQuODUxMzggNy4zODAxNiw4Ljc3MzE0IDEyLjczOTA3LDEwLjYxMzY4IDcuMDc3OTQsMi40NTc5NCAxNS4wOTEzMiwyLjE0MDg0IDIxLjk1NzQ4LC0wLjg1NjE0IDIuNjYwMDYsLTEuMTM0ODYgNS4wMzY0MSwtMi44MTYwMiA3LjIzOSwtNC42NzE2IDAuMDA5LC0xMC4yNzE0OCAwLjAxODgsLTIwLjU0Mjk3IDAuMDI1NCwtMzAuODE0NDUgLTYuNzAzMTMsMCAtMTMuNDA2MjUsMCAtMjAuMTA5MzgsMCAwLDIuOTEwOCAwLDUuODIxNjEgMCw4LjczMjQyIDMuMzUxNTcsMCA2LjcwMzEzLDAgMTAuMDU0NjksMCAwLDUuOTY2NzkgMCwxMS45MzM1OSAwLDE3LjkwMDM5IC0yLjg1Nzc5LDIuMTM3MjkgLTYuNTQ4MDQsMi44MzQ1NSAtMTAuMDEzOSwyLjY3NTkyIC0zLjk5MjYsLTAuMTcxOCAtOC4xNDcwOSwtMS41NjQ0MSAtMTAuNzc3OTYsLTQuNzA4NjEgLTMuMjEyNjYsLTMuNzU1OTQgLTQuNjA2OTMsLTguNjkxMDggLTUuMzI3OTksLTEzLjQ5MDQxIC0wLjUzNjQ1LC00LjQ2NTUxIC0wLjYxNywtOC45MjY4NSAtMC40OTM2MywtMTMuNDMxNjEgMC4xMzQ2MSwtMy4xMDg5NiAwLjU2OTA1LC02LjI1MDM5IDEuMjY5NzMsLTkuMzM0MzUgMC44NjIyNywtMy42NDIzMSAyLjM4NjAxLC03LjQxMzYgNS4wNzk0MSwtMTAuMTc2OTUgMi4zMjcxMywtMi41NjQxMSA1LjY2NDksLTQuMDg1NTI0IDkuMTA0MjQsLTQuMzMyMzI0IDQuMDIxOTYsLTAuMzU5MjgxIDguMjQxNDQsMC4xMzgyNzUgMTEuNzc1MjEsMi4yMDk3MDQgMi41MzYyNiwxLjM5MDYyIDQuNzk5MTIsMy4yMDcyMSA3LjA1ODcyLDQuOTgxMjEgMCwtMy42NDY0OSAwLC03LjI5Mjk3NSAwLC0xMC45Mzk0NTkgLTIuNzkxOTQsLTEuNzA0MTM3IC01LjcxMTcyLC0zLjI1NTMyOSAtOC44OTA2NCwtNC4wOTkyODUgLTMuMTU1ODQsLTEuMDQzODUgLTYuNTIzODQsLTAuNzE5NjkgLTkuNzkxLC0wLjc0NjQxOCB6IG0gLTEzNi42Mjg5MSwxLjQyMzgyOCBjIDAsMjMuMzcxMDk0IDAsNDYuNzQyMTk0IDAsNzAuMTEzMjg0IDcuMzI3MzQsLTAuMDYzNSAxNC42OTMwMiwwLjIyMjk1IDIxLjk4MDQ3LC0wLjY5NzI3IDYuMTEyNTIsLTAuNzk0NjMgMTIuMjM3MDQsLTMuMjg4MjcgMTYuMzc2MDEsLTcuOTkyNzIgNC4yMTU5OCwtNC43MzA1NSA2LjE2NTI4LC0xMC45OTY2NiA3LjE3MjI3LC0xNy4xMzkwOCAwLjUxNTIyLC0zLjcwNjYgMC4yOTU5MywtNy40NjQzNyAwLjM0MDU1LC0xMS4xOTUxMiAwLjAxMjIsLTMuNTMxMzMgLTAuMDI2MSwtNy4wOTUwOSAtMC44NTM5NywtMTAuNTQ4MDIgLTEuMjM4ODEsLTUuOTQ2MjkgLTMuNzEzNzQsLTExLjg5ODcyIC04LjMyMDk1LC0xNi4wMjQ5MDUgLTQuNjIwMzIsLTQuMTk5MTg3IC0xMC44NjU1OCwtNi4xMTY0NjYgLTE2Ljk4ODA3LC02LjYyNjQxOSAtNi41NTI2NSwtMC41NjAzODggLTEzLjEzNzE4LC0wLjM4Mjg5MiAtMTkuNzA2MzEsLTAuNDE5MDQ3IDAsMC4xNzY0MzMgMCwwLjM1Mjg2NSAwLDAuNTI5Mjk3IHogbSA3OC42MDE1Nyw2Ljk4MDQ2OSBjIDIuODU3OTcsMC4wMDI1IDUuOTkwMzEsMS4wMzQ2ODEgNy45MDc3OCwzLjMzOTkxNSAyLjU2NjU2LDMuMDUxNTQgMy40OTIzOCw3LjA3Mjk4IDQuMTkwMTgsMTAuOTA0MDkgMC42NzYwNCwzLjg3NzQ1IDAuNjE0MTIsNy43OTYwMSAwLjcwNzQzLDExLjcyNTMyIDAuMDE2OCw0LjM0Njc4IDAuMDg2NCw4LjczNDA5IC0wLjMzNDY5LDEzLjAzMDY4IC0wLjYwNjU4LDQuMDA5NTEgLTEuMjI0MzIsOC4xNzQzNSAtMy4zMTkwNCwxMS43MjEyNSAtMS40NzIyNywyLjQ1Njc5IC00LjAyODQyLDQuMjg0OTEgLTYuODUyNDksNC43ODg4OSAtMy4xNDE0OCwwLjM4NjQyIC02LjY1NTA2LDAuMDUzNCAtOS4xMDMwNiwtMi4xNTY5NiAtMi44NTc4MSwtMi41Njk5NyAtMy45OTU0LC02LjQzNTc4IC00Ljc2Nzc1LC0xMC4wNzUyNyAtMS4yMjk3NSwtNS45MDU1IC0xLjEzMDA4LC0xMS45MzY4NiAtMS4wNzgxNiwtMTcuOTY4NzUgMC4xMTU3NywtNC42NDMyMyAwLjExMTk2LC05LjMxMjA2IDEuMjgwNCwtMTMuODQ3NjcgMC44MjE4MSwtMy4yODEzNSAxLjg2NzU5LC02LjgwNjkyIDQuNTg4MDUsLTkuMDM4NDUgMS44Njg4OSwtMS42MDMwNjYgNC4zMjk1OSwtMi40MzQxMDIgNi43ODEzNSwtMi40MjMwNDUgeiBtIC02Ni4yNDIxOSwxLjIyMjY1NiBjIDIuOTg3OTQsMC4wNjA4MyA2LjA3OTksMC4yMTgyMTUgOC45ODA0NywwLjc4OTA2OSAxLjg2MDQyLDAuMzc1ODIgMy44MzEyMSwwLjk4NDc5IDUuNDY2MzcsMS45MTYwNSAzLjMxMTM5LDEuNzYyMyA1LjQ0MzI4LDUuMTEzMTggNi41MjMxNyw4LjYyMDQ4IDEuMDk2MzIsMy40MTU3NyAxLjU1ODE0LDYuOTQ1NDQgMS42NTQ4NCwxMC40ODczOSAwLjE0NDU4LDQuNzIxNjUgMC4xNzcyNiw5LjQ0NzAzIC0wLjM0NDAzLDE0LjEyNjQzIC0wLjY0MTcsNC4zMTM2NCAtMS43NTMwMSw4Ljg0NDMzIC00Ljc4ODYzLDEyLjEzODcxIC0yLjkzMDI3LDMuMTYyMTMgLTcuMzIwOTcsNC4zMTU3MiAtMTEuNDcwMjQsNC43Mzk4OCAtMi41OTIzOCwwLjI0NTUxIC01LjE4MTI2LDAuMzczNzggLTcuNzk5MywwLjM1OTczIDAsLTE3LjcyNjU3IDAsLTM1LjQ1MzEzIDAsLTUzLjE3OTY5MiAwLjU5MjQ1LDYuNTFlLTQgMS4xODQ5LDAuMDAxMyAxLjc3NzM1LDAuMDAyIHoiIC8+PC9nPjwvZz48L2c+PC9nPjwvc3ZnPgo=";

  const generateVideoQR = async (url) => {
    // inline tiny QR via google charts API - works in print
    return `https://api.qrserver.com/v1/create-qr-code/?size=80x80&color=${DARK.slice(1)}&data=${encodeURIComponent(url)}`;
  };

  // Kopf und Fuss wie beim Uebungsplan-Druck, fuer den Befund-PDF (seit 102)
  const befundPrintParts = (patient, dateLabel) => {
    const isFFD = PRACTICE_SLUG==="fitfundog";
    const qrFor = (url) => `https://api.qrserver.com/v1/create-qr-code/?size=176x176&data=${encodeURIComponent(url)}`;
    const appUrl = practice.app_url || window.location.origin;
    const appQrSrc = isFFD ? APP_QR : qrFor(appUrl);
    const bookingQrSrc = isFFD ? BOOKING_QR : (practice.booking_url ? qrFor(practice.booking_url) : "");
    const footerCredit = isFFD
      ? `Made with Love by Claudia<br/><a href="https://fitfundog.vercel.app/" target="_blank" style="color:${MID};text-decoration:none">Fit Fun Dog</a>`
      : `<a href="${appUrl}" target="_blank" style="color:${MID};text-decoration:none">${practice.practice_name||""}</a>`;
    const css = `  .header{text-align:center;padding-bottom:12px;margin-bottom:16px;border-bottom:1px solid #e0e0e0}
  .logo{height:52px;object-fit:contain;margin-bottom:6px;mix-blend-mode:multiply}
  .brand-name{font-family:"DM Sans",sans-serif;font-size:22px;font-weight:700;letter-spacing:6px;color:#102828;margin-bottom:4px}
  .brand-sub{font-size:10px;letter-spacing:3px;color:#555;text-transform:uppercase}
  /* META ROW */
  .meta-row{display:grid;grid-template-columns:1fr 1fr;align-items:start;margin-bottom:16px;gap:24px}
  .contact-block{display:flex;flex-direction:column;gap:7px}
  .contact-item{display:flex;align-items:center;gap:0;font-size:11px;color:#555}.contact-item svg{width:16px;flex-shrink:0;margin-right:7px}
  .contact-icon{width:14px;text-align:center;color:${MID};font-size:12px}
  .patient-block{text-align:right}
  .patient-label{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#aaa;margin-bottom:6px}
  .patient-name{font-family:"Playfair Display",serif;font-size:16px;font-weight:700;color:${DARK};margin-bottom:3px}
  .patient-meta{font-size:11px;color:#666;line-height:1.7}
  .patient-condition{font-size:11px;color:${MID};margin-top:3px;font-style:italic}
  .plan-date{font-size:10px;color:#aaa;margin-top:6px;letter-spacing:1px}
  .footer-divider{border:none;border-top:1px solid #e0e0e0;margin:14px 0 10px}
  .footer-cols{display:flex;justify-content:center;align-items:center;gap:0;margin-bottom:0}
  .footer-col{flex:0 0 auto}
  .footer-col-label{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#aaa;margin-bottom:5px}
  .qr-box{display:flex;flex-direction:column;align-items:center;gap:6px}
  .qr-img{width:44px;height:44px}
  .qr-label{font-size:9px;color:#888;text-align:center;line-height:1.4}
  .footer-note{font-size:10px;color:#aaa;text-align:center;padding-top:18px;border-top:1px solid #f0f0f0;line-height:1.7}.print-footer{display:none;position:fixed;bottom:0;left:0;right:0;padding:6px 28px;background:white;border-top:1px solid #eee;font-size:8px;color:#aaa;font-family:sans-serif;display:flex;justify-content:space-between;align-items:center}
  @media print{body{padding:20px 28px}@page{margin:0.8cm}.no-print{display:none}.print-footer{display:block!important}}`;
    const header = `<!-- HEADER -->
<div class="header">
  <img class="logo" src="${practice.logo_dark_url||practice.logo_url||''}" alt="${practice.practice_name}" style="height:52px;object-fit:contain;margin-bottom:8px;display:block;margin-left:auto;margin-right:auto;"/>
  <div class="brand-name">${PRACTICE_SLUG==="fitfundog"?"F|T&nbsp;&nbsp;FUN&nbsp;&nbsp;DOG":practice.practice_name}</div>
  <div class="brand-sub">${PRACTICE_SLUG==="fitfundog"?"P&nbsp;H&nbsp;Y&nbsp;S&nbsp;I&nbsp;O&nbsp;T&nbsp;H&nbsp;E&nbsp;R&nbsp;A&nbsp;P&nbsp;I&nbsp;E&nbsp;&nbsp;&amp;&nbsp;&nbsp;O&nbsp;S&nbsp;T&nbsp;E&nbsp;O&nbsp;P&nbsp;A&nbsp;T&nbsp;H&nbsp;I&nbsp;E&nbsp;&nbsp;F&Uuml;&nbsp;R&nbsp;&nbsp;T&nbsp;I&nbsp;E&nbsp;R&nbsp;E":(practice.practice_subtitle||"")}</div>
</div>

<!-- META ROW: contact left, patient right -->
<div class="meta-row">
  <div class="contact-block">
    ${practice.website_url?`<div class="contact-item"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${MID}" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><a href="${practice.website_url}" target="_blank" style="color:#555;text-decoration:none">${practice.website_url?.replace(/^https?:\/\//,"")}</a></div>`:""}
    ${practice.contact_email?`<div class="contact-item"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${MID}" stroke-width="2.5" stroke-linecap="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg><a href="mailto:${practice.contact_email}" style="color:#555;text-decoration:none">${practice.contact_email}</a></div>`:""}
    ${practice.contact_phone?`<div class="contact-item"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${MID}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg><span style="color:#555">${practice.contact_phone}</span></div>`:""}
  </div>
  <div class="patient-block">
    <div class="patient-label">P&nbsp;A&nbsp;T&nbsp;I&nbsp;E&nbsp;N&nbsp;T</div>
    <div class="patient-name">${patient.avatar||""} ${patient.name}</div>
    <div class="patient-meta">
      ${[patient.breed, patientAgeLabel(patient, "de"), patient.owner].filter(Boolean).join(" · ")}
    </div>
    ${patient.condition ? `<div class="patient-condition">${patient.condition}</div>` : ""}
    <div class="plan-date">B E F U N D &nbsp;·&nbsp; ${dateLabel}</div>
  </div>
</div>
`;
    const footer = `<!-- FOOTER -->
<div class="footer-divider"></div>
<div class="footer-cols">
  <div class="footer-col" style="text-align:center;padding:0 40px">
    <div class="footer-col-label">A P P</div>
    <div class="qr-box">
      <img class="qr-img" src="${appQrSrc}" alt="App QR"/>
    </div>
  </div>
  <div class="footer-col" style="text-align:center;padding:0 40px;border-left:1px solid #f0f0f0;${bookingQrSrc?"border-right:1px solid #f0f0f0":""}">
    <div style="font-size:10px;color:#aaa;line-height:1.6">${footerCredit}</div>
  </div>
  ${bookingQrSrc?`<div class="footer-col" style="text-align:center;padding:0 40px">
    <div class="footer-col-label">${"T E R M I N &nbsp; B U C H E N"}</div>
    <div class="qr-box">
      <img class="qr-img" src="${bookingQrSrc}" alt="Termin QR"/>
    </div>
  </div>`:""}
</div>

<div class="print-footer"><span>${PRACTICE_SLUG==="fitfundog"?"Fit Fun Dog · Tierphysiotherapie &amp; Osteopathie · www.fit-fun-dog.de":practice.practice_name+" · "+(practice.practice_subtitle||"")+" · "+(practice.website_url||"").replace(/^https?:\/\//,"")}</span><span>${PRACTICE_SLUG==="fitfundog"?"info@fit-fun-dog.de · 0159 / 04976681":(practice.contact_email||"")+(practice.contact_phone?" · "+practice.contact_phone:"")}</span></div>
`;
    return { css, header, footer };
  };

  const printExercisePlan = async (patient) => {
    const patExercises = exercises.filter(e => e.patient_id === patient.id);
    const locale = lang==="es"?"es-ES":lang==="en"?"en-GB":"de-DE";
    const date = new Date().toLocaleDateString(locale, {day:"2-digit",month:"long",year:"numeric"});
    const labelHome = lang==="en"?"HOME EXERCISES":lang==="es"?"EJERCICIOS EN CASA":"H\u00a0E\u00a0I\u00a0M\u00dc\u00a0B\u00a0U\u00a0N\u00a0G\u00a0E\u00a0N";
    const labelExUnit = lang==="en"?`exercise${patExercises.length!==1?"s":""}`:lang==="es"?`ejercicio${patExercises.length!==1?"s":""}`:` \u00dcbung${patExercises.length!==1?"en":""}`;
    const labelStepByStep = lang==="en"?"S T E P &nbsp; B Y &nbsp; S T E P":lang==="es"?"P A S O &nbsp; A &nbsp; P A S O":"S\u00a0C\u00a0H\u00a0R\u00a0I\u00a0T\u00a0T &nbsp; F\u00dc\u00a0R &nbsp; S\u00a0C\u00a0H\u00a0R\u00a0I\u00a0T\u00a0T";
    const labelPerWeek = lang==="en"?"× per week":lang==="es"?"× por semana":"× pro Woche";
    const labelVideo = lang==="en"?"Watch exercise video":lang==="es"?"Ver video del ejercicio":"Video zur Übung ansehen";

    // Build video QR entries
    const videoQRs = {};
    for (const ex of patExercises) {
      if (ex.video_url) {
        videoQRs[ex.id] = `https://api.qrserver.com/v1/create-qr-code/?size=80x80&color=${DARK.slice(1)}&bgcolor=ffffff&data=${encodeURIComponent(ex.video_url)}`;
      }
    }

    // Footer je Praxis (seit 085): FFD nutzt die festen QR-Codes, andere Praxen bekommen ihre eigenen Adressen
    const isFFD = PRACTICE_SLUG==="fitfundog";
    const qrFor = (url) => `https://api.qrserver.com/v1/create-qr-code/?size=176x176&data=${encodeURIComponent(url)}`;
    const appUrl = practice.app_url || window.location.origin;
    const appQrSrc = isFFD ? APP_QR : qrFor(appUrl);
    const bookingQrSrc = isFFD ? BOOKING_QR : (practice.booking_url ? qrFor(practice.booking_url) : "");
    const footerCredit = isFFD
      ? `Made with Love by Claudia<br/><a href="https://fitfundog.vercel.app/" target="_blank" style="color:${MID};text-decoration:none">Fit Fun Dog</a>`
      : `<a href="${appUrl}" target="_blank" style="color:${MID};text-decoration:none">${practice.practice_name||""}</a>`;

    const html = `<!DOCTYPE html>
<html lang="de">
<head>
<meta charset="UTF-8"/>
<title>${lang==="en"?"Exercise Plan":lang==="es"?"Plan de ejercicios":"Übungsplan"} ${patient.name}</title>
<link href="${window.location.origin}/fonts/fonts.css" rel="stylesheet"/>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  body{font-family:"DM Sans",sans-serif;color:#102828;background:white;padding:24px 40px;font-size:13px}
  /* HEADER */
  .header{text-align:center;padding-bottom:12px;margin-bottom:16px;border-bottom:1px solid #e0e0e0}
  .logo{height:52px;object-fit:contain;margin-bottom:6px;mix-blend-mode:multiply}
  .brand-name{font-family:"DM Sans",sans-serif;font-size:22px;font-weight:700;letter-spacing:6px;color:#102828;margin-bottom:4px}
  .brand-sub{font-size:10px;letter-spacing:3px;color:#555;text-transform:uppercase}
  /* META ROW */
  .meta-row{display:grid;grid-template-columns:1fr 1fr;align-items:start;margin-bottom:16px;gap:24px}
  .contact-block{display:flex;flex-direction:column;gap:7px}
  .contact-item{display:flex;align-items:center;gap:0;font-size:11px;color:#555}.contact-item svg{width:16px;flex-shrink:0;margin-right:7px}
  .contact-icon{width:14px;text-align:center;color:${MID};font-size:12px}
  .patient-block{text-align:right}
  .patient-label{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#aaa;margin-bottom:6px}
  .patient-name{font-family:"Playfair Display",serif;font-size:16px;font-weight:700;color:${DARK};margin-bottom:3px}
  .patient-meta{font-size:11px;color:#666;line-height:1.7}
  .patient-condition{font-size:11px;color:${MID};margin-top:3px;font-style:italic}
  .plan-date{font-size:10px;color:#aaa;margin-top:6px;letter-spacing:1px}
  /* DIVIDER */
  .divider{border:none;border-top:1px solid #e8e8e8;margin:0 0 14px}
  /* SECTION */
  .section-label{font-size:9px;letter-spacing:2.5px;text-transform:uppercase;color:#aaa;margin-bottom:12px}
  /* EXERCISE */
  .exercise{display:flex;gap:14px;margin-bottom:16px;padding-bottom:16px;border-bottom:1px solid #f0f0f0;page-break-inside:avoid}
  .exercise:last-child{border-bottom:none;margin-bottom:0;padding-bottom:0}
  .ex-img{width:72px;height:72px;border-radius:8px;object-fit:contain;background:#f7fbfb;flex-shrink:0;border:1px solid #e8f5f5;padding:3px}
  .ex-img-placeholder{width:72px;height:72px;border-radius:8px;background:#f7fbfb;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:26px;border:1px solid #e8f5f5}
  .ex-body{flex:1;min-width:0}
  .ex-title{font-family:"Playfair Display",serif;font-size:14px;font-weight:700;color:#102828;margin-bottom:5px}
  .ex-tags{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px}
  .tag{font-size:9px;font-weight:600;padding:2px 8px;border-radius:20px;background:#f0f9f9;color:${MID};letter-spacing:0.3px}
  .tag-freq{background:${DARK};color:white}
  .tag-diff-leicht{background:#e8f8f0;color:#2E7D32}
  .tag-diff-mittel{background:#fff3e0;color:#e65100}
  .tag-diff-schwer{background:#fde8e8;color:#c0392b}
  .ex-desc{font-size:11px;color:#444;line-height:1.6;margin-bottom:8px}
  .steps-label{font-size:9px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${MID};margin-bottom:7px}
  .step{display:flex;gap:8px;margin-bottom:4px;align-items:flex-start}
  .step-num{width:18px;height:18px;border-radius:50%;background:${BRAND};color:white;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}
  .step-text{font-size:11px;color:#333;line-height:1.5}
  .video-row{display:flex;align-items:center;gap:10px;margin-top:10px;padding:8px 10px;background:#f7fbfb;border-radius:7px;border:1px solid #e0f0f0}
  .video-qr{width:44px;height:44px;flex-shrink:0}
  .video-text{font-size:10px;color:${MID};line-height:1.5}
  .video-url{font-size:9px;color:#aaa;word-break:break-all;margin-top:1px}
  /* FOOTER SECTION */
  .footer-divider{border:none;border-top:1px solid #e0e0e0;margin:14px 0 10px}
  .footer-cols{display:flex;justify-content:center;align-items:center;gap:0;margin-bottom:0}
  .footer-col{flex:0 0 auto}
  .footer-col-label{font-size:9px;letter-spacing:2px;text-transform:uppercase;color:#aaa;margin-bottom:5px}
  .qr-box{display:flex;flex-direction:column;align-items:center;gap:6px}
  .qr-img{width:44px;height:44px}
  .qr-label{font-size:9px;color:#888;text-align:center;line-height:1.4}
  .footer-note{font-size:10px;color:#aaa;text-align:center;padding-top:18px;border-top:1px solid #f0f0f0;line-height:1.7}.print-footer{display:none;position:fixed;bottom:0;left:0;right:0;padding:6px 28px;background:white;border-top:1px solid #eee;font-size:8px;color:#aaa;font-family:sans-serif;display:flex;justify-content:space-between;align-items:center}
  @media print{body{padding:20px 28px}@page{margin:0.8cm}.no-print{display:none}.print-footer{display:block!important}}
</style>
</head>
<body>

<!-- HEADER -->
<div class="header">
  <img class="logo" src="${practice.logo_dark_url||practice.logo_url||''}" alt="${practice.practice_name}" style="height:52px;object-fit:contain;margin-bottom:8px;display:block;margin-left:auto;margin-right:auto;"/>
  <div class="brand-name">${PRACTICE_SLUG==="fitfundog"?"F|T&nbsp;&nbsp;FUN&nbsp;&nbsp;DOG":practice.practice_name}</div>
  <div class="brand-sub">${PRACTICE_SLUG==="fitfundog"?"P&nbsp;H&nbsp;Y&nbsp;S&nbsp;I&nbsp;O&nbsp;T&nbsp;H&nbsp;E&nbsp;R&nbsp;A&nbsp;P&nbsp;I&nbsp;E&nbsp;&nbsp;&amp;&nbsp;&nbsp;O&nbsp;S&nbsp;T&nbsp;E&nbsp;O&nbsp;P&nbsp;A&nbsp;T&nbsp;H&nbsp;I&nbsp;E&nbsp;&nbsp;F&Uuml;&nbsp;R&nbsp;&nbsp;T&nbsp;I&nbsp;E&nbsp;R&nbsp;E":(practice.practice_subtitle||"")}</div>
</div>

<!-- META ROW: contact left, patient right -->
<div class="meta-row">
  <div class="contact-block">
    ${practice.website_url?`<div class="contact-item"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${MID}" stroke-width="2.5" stroke-linecap="round"><circle cx="12" cy="12" r="10"/><line x1="2" y1="12" x2="22" y2="12"/><path d="M12 2a15.3 15.3 0 0 1 4 10 15.3 15.3 0 0 1-4 10 15.3 15.3 0 0 1-4-10 15.3 15.3 0 0 1 4-10z"/></svg><a href="${practice.website_url}" target="_blank" style="color:#555;text-decoration:none">${practice.website_url?.replace(/^https?:\/\//,"")}</a></div>`:""}
    ${practice.contact_email?`<div class="contact-item"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${MID}" stroke-width="2.5" stroke-linecap="round"><path d="M4 4h16c1.1 0 2 .9 2 2v12c0 1.1-.9 2-2 2H4c-1.1 0-2-.9-2-2V6c0-1.1.9-2 2-2z"/><polyline points="22,6 12,13 2,6"/></svg><a href="mailto:${practice.contact_email}" style="color:#555;text-decoration:none">${practice.contact_email}</a></div>`:""}
    ${practice.contact_phone?`<div class="contact-item"><svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="${MID}" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round"><path d="M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72c.127.96.361 1.903.7 2.81a2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45c.907.339 1.85.573 2.81.7A2 2 0 0 1 22 16.92z"/></svg><span style="color:#555">${practice.contact_phone}</span></div>`:""}
  </div>
  <div class="patient-block">
    <div class="patient-label">P&nbsp;A&nbsp;T&nbsp;I&nbsp;E&nbsp;N&nbsp;T</div>
    <div class="patient-name">${patient.avatar||""} ${patient.name}</div>
    <div class="patient-meta">
      ${[patient.breed, patientAgeLabel(patient, lang), patient.owner].filter(Boolean).join(" · ")}
    </div>
    ${patient.condition ? `<div class="patient-condition">${patient.condition}</div>` : ""}
    <div class="plan-date">${lang==="en"?"E X E R C I S E &nbsp; P L A N":lang==="es"?"P L A N &nbsp; D E &nbsp; E J E R C I C I O S":"Ü B U N G S P L A N"} &nbsp;·&nbsp; ${date}</div>
  </div>
</div>

<hr class="divider"/>
<div class="section-label">${labelHome} &nbsp;·&nbsp; ${patExercises.length}${labelExUnit}</div>

<!-- EXERCISES -->
${patExercises.map((ex) => `
<div class="exercise">
  ${ex.image_url
    ? `<img class="ex-img" src="${ex.image_url}" alt="${exT(ex,'title')}"/>`
    : `<div class="ex-img-placeholder">🐾</div>`}
  <div class="ex-body">
    <div class="ex-title">${exT(ex,"title")}</div>
    <div class="ex-tags">
      ${(ex.categories||[]).map(c=>`<span class="tag">${tCat(c)}</span>`).join("")}
      ${ex.difficulty ? `<span class="tag tag-diff-${ex.difficulty.toLowerCase()}">${tDiff(ex.difficulty)}</span>` : ""}
      ${ex.repeat_count ? `<span class="tag tag-freq">${ex.repeat_count}${labelPerWeek}</span>` : ""}
      ${ex.active_from||ex.active_until ? `<span class="tag tag-freq">${ex.active_from?fmtShortDate(ex.active_from):""}–${ex.active_until?fmtShortDate(ex.active_until):""}</span>` : ""}
      ${ex.duration ? `<span class="tag">${ex.duration}</span>` : ""}
    </div>
    ${exT(ex,"description") ? `<div class="ex-desc">${exT(ex,"description")}</div>` : ""}
    ${(exT(ex,"instructions")||[]).filter(Boolean).length > 0 ? `
      <div class="steps-label">${labelStepByStep}</div>
      ${(exT(ex,"instructions")||[]).filter(Boolean).map((step,j) => `
      <div class="step">
        <div class="step-num">${j+1}</div>
        <div class="step-text">${step}</div>
      </div>`).join("")}` : ""}
    ${ex.video_url ? `
      <div class="video-row">
        <img class="video-qr" src="https://api.qrserver.com/v1/create-qr-code/?size=88x88&color=${DARK.slice(1)}&bgcolor=${PALE.slice(1)}&data=${encodeURIComponent(ex.video_url)}" alt="Video QR"/>
        <div>
          <div class="video-text">${labelVideo}</div>
          <a href="${ex.video_url}" target="_blank" style="font-size:9px;color:${MID};word-break:break-all;display:block;margin-top:2px">${ex.video_url}</a>
        </div>
      </div>` : ""}
  </div>
</div>`).join("")}

<!-- FOOTER -->
<div class="footer-divider"></div>
<div class="footer-cols">
  <div class="footer-col" style="text-align:center;padding:0 40px">
    <div class="footer-col-label">A P P</div>
    <div class="qr-box">
      <img class="qr-img" src="${appQrSrc}" alt="App QR"/>
    </div>
  </div>
  <div class="footer-col" style="text-align:center;padding:0 40px;border-left:1px solid #f0f0f0;${bookingQrSrc?"border-right:1px solid #f0f0f0":""}">
    <div style="font-size:10px;color:#aaa;line-height:1.6">${footerCredit}</div>
  </div>
  ${bookingQrSrc?`<div class="footer-col" style="text-align:center;padding:0 40px">
    <div class="footer-col-label">${lang==="en"?"B O O K &nbsp; A P P O I N T M E N T":lang==="es"?"R E S E R V A R &nbsp; C I T A":"T E R M I N &nbsp; B U C H E N"}</div>
    <div class="qr-box">
      <img class="qr-img" src="${bookingQrSrc}" alt="Termin QR"/>
    </div>
  </div>`:""}
</div>

<div class="print-footer"><span>${PRACTICE_SLUG==="fitfundog"?"Fit Fun Dog · Tierphysiotherapie &amp; Osteopathie · www.fit-fun-dog.de":practice.practice_name+" · "+(practice.practice_subtitle||"")+" · "+(practice.website_url||"").replace(/^https?:\/\//,"")}</span><span>${PRACTICE_SLUG==="fitfundog"?"info@fit-fun-dog.de · 0159 / 04976681":(practice.contact_email||"")+(practice.contact_phone?" · "+practice.contact_phone:"")}</span></div>
</body></html>`;

    // Druckansicht in der App statt neuem Fenster (seit 103) – funktioniert auch in der iPhone-App vom Home-Bildschirm
    openPrintView(html);
  };



  const printPlanTemplate = (plan) => {
    const planExs = planTemplateExercises.filter(pe => pe.plan_template_id === plan.id);
    const date = new Date().toLocaleDateString("de-DE", {day:"2-digit",month:"long",year:"numeric"});
    const html = `<!DOCTYPE html><html lang="de"><head><meta charset="UTF-8"/><title>Behandlungsplan: ${plan.title}</title>
<link href="${window.location.origin}/fonts/fonts.css" rel="stylesheet"/>
<style>*{box-sizing:border-box;margin:0;padding:0}body{font-family:"DM Sans",sans-serif;color:#102828;background:white;padding:24px 40px;font-size:13px}.header{text-align:center;padding-bottom:12px;margin-bottom:16px;border-bottom:1px solid #e0e0e0}.brand-name{font-size:22px;font-weight:700;letter-spacing:6px;color:#102828;margin-bottom:4px}.brand-sub{font-size:10px;letter-spacing:3px;color:#555;text-transform:uppercase}.plan-header{margin-bottom:20px;padding-bottom:14px;border-bottom:1px solid #e8e8e8}.plan-title{font-family:"Playfair Display",serif;font-size:22px;font-weight:700;color:${DARK};margin-bottom:4px}.plan-note{font-size:13px;color:#555;margin-top:4px;font-style:italic}.plan-meta{font-size:10px;color:#aaa;margin-top:6px;letter-spacing:1px}.section-label{font-size:9px;letter-spacing:2.5px;text-transform:uppercase;color:#aaa;margin-bottom:12px}.exercise{display:flex;gap:14px;margin-bottom:16px;padding-bottom:16px;border-bottom:1px solid #f0f0f0;page-break-inside:avoid}.exercise:last-child{border-bottom:none;margin-bottom:0;padding-bottom:0}.ex-img{width:72px;height:72px;border-radius:8px;object-fit:contain;background:#f7fbfb;flex-shrink:0;border:1px solid #e8f5f5;padding:3px}.ex-img-placeholder{width:72px;height:72px;border-radius:8px;background:#f7fbfb;flex-shrink:0;display:flex;align-items:center;justify-content:center;font-size:26px;border:1px solid #e8f5f5}.ex-body{flex:1;min-width:0}.ex-title{font-family:"Playfair Display",serif;font-size:14px;font-weight:700;color:#102828;margin-bottom:5px}.ex-tags{display:flex;gap:5px;flex-wrap:wrap;margin-bottom:8px}.tag{font-size:9px;font-weight:600;padding:2px 8px;border-radius:20px;background:#f0f9f9;color:${MID}}.tag-freq{background:${DARK};color:white}.tag-diff-leicht{background:#e8f8f0;color:#2E7D32}.tag-diff-mittel{background:#fff3e0;color:#e65100}.tag-diff-schwer{background:#fde8e8;color:#c0392b}.ex-desc{font-size:11px;color:#444;line-height:1.6;margin-bottom:8px}.steps-label{font-size:9px;font-weight:700;letter-spacing:1.5px;text-transform:uppercase;color:${MID};margin-bottom:7px}.step{display:flex;gap:8px;margin-bottom:4px;align-items:flex-start}.step-num{width:18px;height:18px;border-radius:50%;background:${BRAND};color:white;font-size:9px;font-weight:700;display:flex;align-items:center;justify-content:center;flex-shrink:0;margin-top:1px}.step-text{font-size:11px;color:#333;line-height:1.5}.video-row{display:flex;align-items:center;gap:10px;margin-top:10px;padding:8px 10px;background:#f7fbfb;border-radius:7px;border:1px solid #e0f0f0}.footer-divider{border:none;border-top:1px solid #e0e0e0;margin:14px 0 10px}.footer-note{font-size:10px;color:#aaa;text-align:center;line-height:1.7}@media print{body{padding:20px 28px}@page{margin:0.8cm}}</style></head><body>
<div class="header">${PRACTICE_SLUG==="fitfundog"?`<div class="brand-name">F|T&nbsp;&nbsp;FUN&nbsp;&nbsp;DOG</div><div class="brand-sub">P&nbsp;H&nbsp;Y&nbsp;S&nbsp;I&nbsp;O&nbsp;T&nbsp;H&nbsp;E&nbsp;R&nbsp;A&nbsp;P&nbsp;I&nbsp;E&nbsp;&nbsp;&amp;&nbsp;&nbsp;O&nbsp;S&nbsp;T&nbsp;E&nbsp;O&nbsp;P&nbsp;A&nbsp;T&nbsp;H&nbsp;I&nbsp;E</div>`:`<div class="brand-name">${practice.practice_name||""}</div><div class="brand-sub">${practice.practice_subtitle||""}</div>`}</div>
<div class="plan-header">
  <div class="plan-title">${plan.title}</div>
  ${plan.note?`<div class="plan-note">${plan.note}</div>`:""}
  <div class="plan-meta">B E H A N D L U N G S P L A N &nbsp;·&nbsp; ${date} &nbsp;·&nbsp; ${planExs.length} Übung${planExs.length!==1?"en":""}</div>
</div>
<div class="section-label">Ü B U N G E N</div>
${planExs.map((pe,idx)=>{
  const tmpl=templates.find(t=>t.id===pe.exercise_template_id);
  if(!tmpl)return"";
  return`<div class="exercise">
${tmpl.image_url?`<img class="ex-img" src="${tmpl.image_url}" alt="${tmpl.title}"/>`:`<div class="ex-img-placeholder">🐾</div>`}
<div class="ex-body">
<div class="ex-title">${tmpl.title}</div>
<div class="ex-tags">
${(tmpl.categories||[]).map(c=>`<span class="tag">${c}</span>`).join("")}
${tmpl.difficulty?`<span class="tag tag-diff-${tmpl.difficulty.toLowerCase()}">${tmpl.difficulty}</span>`:""}
${pe.default_repeat_count?`<span class="tag tag-freq">${pe.default_repeat_count}× pro Woche</span>`:""}
${pe.default_duration?`<span class="tag">${pe.default_duration}</span>`:""}
</div>
${tmpl.description?`<div class="ex-desc">${tmpl.description}</div>`:""}
${tmpl.instructions&&tmpl.instructions.filter(Boolean).length>0?`<div class="steps-label">S C H R I T T &nbsp; F Ü R &nbsp; S C H R I T T</div>${tmpl.instructions.filter(Boolean).map((step,j)=>`<div class="step"><div class="step-num">${j+1}</div><div class="step-text">${step}</div></div>`).join("")}`:""}
${tmpl.video_url?`<div class="video-row"><img style="width:44px;height:44px;flex-shrink:0" src="https://api.qrserver.com/v1/create-qr-code/?size=88x88&color=${DARK.slice(1)}&bgcolor=${PALE.slice(1)}&data=${encodeURIComponent(tmpl.video_url)}" alt="QR"/><div><div style="font-size:10px;color:${MID}">Video zur Übung</div><a href="${tmpl.video_url}" style="font-size:9px;color:${MID};word-break:break-all">${tmpl.video_url}</a></div></div>`:""}
</div></div>`;
}).join("")}
<div class="footer-divider"></div>
<div class="footer-note">${PRACTICE_SLUG==="fitfundog"?"Fit Fun Dog · Tierphysiotherapie &amp; Osteopathie · www.fit-fun-dog.de · info@fit-fun-dog.de · 0159 / 04976681":practice.practice_name+" · "+(practice.practice_subtitle||"")+" · "+(practice.website_url||"").replace(/^https?:\/\//,"")+" · "+(practice.contact_email||"")+(practice.contact_phone?" · "+practice.contact_phone:"")}</div>
</body></html>`;
    openPrintView(html); // seit 103: Druckansicht in der App
  };

  // Ohne Netz bleibt die Anmeldung bestehen, das muss die App sagen (seit 112). Rückgabe: true, wenn das Abmelden geklappt hat.
  const signOutNow=async()=>{
    sessionStorage.removeItem("_tfpw");
    const{error}=await supabase.auth.signOut();
    if(error)return false;
    if(isAdmin)dropAllDrafts(); // nicht gespeicherte Befunde bleiben nach dem Abmelden nicht auf dem Gerät (seit 110)
    return true;
  };
  const handleLogout=async()=>{if(!(await signOutNow()))showToast("error",t.logoutError);};

  const closeSheet=()=>{
    setSheet(null);setSheetData(null);setSelectedTemplate(null);
    setAssignFilterCats([]);setAssignFilterRegions([]);
    setDuration("");setRepeatCount(1);
    setAssignFrom("");setAssignUntil("");
    setEditTemplateData(null);setEditPatientData(null);
    setNewAccountMode("new");setSelectedExistingUserId("");
    setResetEmailSent(false);setUserSearch("");
    setNewPassword("");setShowPasswordChange(false);
    setNewSheet(EMPTY_SHEET);setEditSheetData(null);setSheetReviewPrompt(false);
  };
  // Von X und Zurück-Taste gemeinsam genutzt (seit 110)
  const closeNews=()=>{setNewsOpen(false);setNewsEdit(null);};
  const closeFeedback=()=>{setFeedbackSheet(null);setFeedbackPain(0);setFeedbackComment("");};
  const closeHistory=()=>{historyReq.current++;setHistoryPatient(null);setHistoryData(null);};
  const closeTemplateView=()=>{setViewTemplateData(null);requestAnimationFrame(()=>window.scrollTo(0,templateListScrollRef.current));};

  const exForPatient=(pid)=>exercises.filter(e=>e.patient_id===pid);

  // ── Weekly repeat logic ──
  const getDoneCountThisWeek=(eid)=>doneLogs.filter(l=>l.exercise_id===eid&&l.done_date>=weekStart).length;
  const isFullyDone=(ex)=>getDoneCountThisWeek(ex.id)>=(ex.repeat_count||1);

  // Abhaken (seit 084): mode "add" setzt einen Haken, "remove" nimmt genau einen zurück, "reset" leert die Woche.
  // Ohne mode: altes Verhalten (add, bei voller Übung reset). Pro Übung läuft nur eine Anfrage gleichzeitig –
  // schnelles Doppeltippen kann so nicht mehr Haken speichern als vorgesehen.
  const toggleBusy=useRef(new Set());
  // Als Admin (Vorschau) wird vor dem Speichern gefragt, close schließt danach das Übungsfenster (seit 110).
  const toggleRepeat=async(eid,repeatCount,mode,{confirmed=false,close=false}={})=>{
    const _ex=exercises.find(e=>e.id===eid);
    if(_ex&&exPhase(_ex)!=="active")return; // upcoming/beendete Phasen nicht abhakbar (seit 064)
    if(lacks("logs")){showToast("error",t.ticksMissing);return;} // ohne geladene Haken entstünden doppelte (seit 110)
    if(isAdmin&&!confirmed){setPreviewAsk({kind:"tick",pid:_ex?.patient_id,eid,repeatCount,mode,close});return;}
    if(close)setSelectedExercise(null);
    if(toggleBusy.current.has(eid))return;
    toggleBusy.current.add(eid);
    try{
      const today=todayLocalStr(),weekStart=mondayStrOf(new Date()); // frisch je Tipp (seit 083)
      const weekLogs=doneLogs.filter(l=>l.exercise_id===eid&&l.done_date>=weekStart);
      const maxCount=repeatCount||1;
      const action=mode||(weekLogs.length<maxCount?"add":"reset");
      if(action==="add"){
        if(weekLogs.length>=maxCount)return;
        const{data,error}=await supabase.from("exercise_logs").insert({exercise_id:eid,done_date:today,done:true}).select().single();
        if(error||!data){showToast("error",t.saveErrorToast);return;}
        setDoneLogs(prev=>[...prev,data]);
        setHistoryLogs(prev=>[...prev,{exercise_id:eid,done_date:data.done_date}]); // Verlauf sofort mitziehen (seit 083)
      } else if(action==="remove"){
        const last=[...weekLogs].sort((x,y)=>(x.done_date<y.done_date?1:-1))[0];
        if(!last)return;
        const{error}=await supabase.from("exercise_logs").delete().eq("id",last.id);
        if(error){showToast("error",t.saveErrorToast);return;}
        setDoneLogs(prev=>prev.filter(l=>l.id!==last.id));
        setHistoryLogs(prev=>{const i=prev.findIndex(l=>l.exercise_id===eid&&l.done_date===last.done_date);return i<0?prev:[...prev.slice(0,i),...prev.slice(i+1)];});
      } else {
        const{error}=await supabase.from("exercise_logs").delete().eq("exercise_id",eid).gte("done_date",weekStart).lte("done_date",today);
        if(error){showToast("error",t.saveErrorToast);return;}
        setDoneLogs(prev=>prev.filter(l=>l.exercise_id!==eid));
        setHistoryLogs(prev=>prev.filter(l=>!(l.exercise_id===eid&&l.done_date>=weekStart)));
      }
    }finally{toggleBusy.current.delete(eid);}
  };

  // ── Push notifications ──
  function urlBase64ToUint8Array(base64String){
    const padding="=".repeat((4-base64String.length%4)%4);
    const base64=(base64String+padding).replace(/-/g,"+").replace(/_/g,"/");
    const raw=atob(base64);
    return Uint8Array.from([...raw].map(c=>c.charCodeAt(0)));
  }

  const isPWA=()=>window.matchMedia("(display-mode: standalone)").matches||window.navigator.standalone===true;

  // Sprachabhängige Übungsfelder: gibt den übersetzten Wert zurück, fällt auf DE zurück.
  // Schritte und Kernpunkte müssen Listen sein. Die Spalten der Schritte nehmen auch einfachen Text an, daran scheiterte das Übungsfenster (bis 111).
  const exT=(ex,field)=>{
    if(lang==="de")return ex[field];
    const translated=ex[`${field}_${lang}`];
    const usable=["instructions","key_points"].includes(field)?Array.isArray(translated)&&translated.length>0:typeof translated==="string"&&translated.trim()!=="";
    return usable?translated:ex[field];
  };

  // Kategorie/Region-Übersetzung: DE-Wert auf t.categories/t.targetRegions mappen
  const DE_CATS=["Regeneration","Balance","Kräftigung","Koordination","Mobilisation"];
  const DE_REGS=["Ganzer Körper","Hinterhand","Vorderhand","Rumpf","Vorderpfoten","Rücken"];
  const DE_DIFFS=["Leicht","Mittel","Schwer"];
  const tCat=(c)=>{const i=DE_CATS.indexOf(c);return i>=0?t.categories[i]:c;};
  const tReg=(r)=>{const i=DE_REGS.indexOf(r);return i>=0?t.targetRegions[i]:r;};
  const tDiff=(d)=>{const i=DE_DIFFS.indexOf(d);return i>=0?t.difficulties[i]:d;};

  const checkPushStatus=async()=>{
    if(!("serviceWorker" in navigator)||!("PushManager" in window))return;
    try{
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.getSubscription();
      if(sub){
        // Aktiv nur, wenn dieses Gerät auch serverseitig angemeldet ist (seit 084) – sonst zeigte die App "aktiv", obwohl nichts ankommt
        const{data,error}=await supabase.from("push_subscriptions").select("reminder_time,reminders_enabled,news_enabled").eq("endpoint",sub.endpoint).maybeSingle();
        if(error)return;
        setPushEnabled(!!data&&data.reminders_enabled!==false);
        setNewsPushEnabled(!!data&&data.news_enabled!==false);
        if(data?.reminder_time){savedPushTime.current=data.reminder_time.substring(0,5);setPushTime(savedPushTime.current);}
      } else {setPushEnabled(false);setNewsPushEnabled(false);}
      setPushChecked(true);
    }catch(e){console.error("checkPushStatus error",e);}
  };

  // kind: "reminders" (Uebungserinnerung) oder "news" (Neuigkeiten, seit 096). Ein Geraet hat genau eine Push-Anmeldung,
  // die beiden Schalter sind Spalten darauf. Ist das Geraet schon angemeldet, wird nur der Schalter gesetzt.
  const enablePush=async(kind="reminders")=>{
    const col=kind==="news"?"news_enabled":"reminders_enabled";
    const setOn=kind==="news"?setNewsPushEnabled:setPushEnabled;
    const setBusy=kind==="news"?setNewsPushLoading:setPushLoading;
    if((kind==="news"?pushEnabled:newsPushEnabled)&&("serviceWorker" in navigator)){
      setBusy(true);
      try{
        const reg=await navigator.serviceWorker.ready;
        const cur=await reg.pushManager.getSubscription();
        if(cur){
          const{data,error}=await supabase.from("push_subscriptions").update({[col]:true}).eq("user_id",session.user.id).eq("endpoint",cur.endpoint).select("id");
          if(!error&&data?.length){setOn(true);setBusy(false);return;}
        }
      }catch(e){console.error("enablePush flag error",e);}
      setBusy(false);
    }
    // iOS: must be running as PWA (added to home screen)
    const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)&&!window.MSStream;
    if(isIOS&&!isPWA()){
      showToast("error",t.pushIosFirst);
      return;
    }
    if(!("serviceWorker" in navigator)||!("PushManager" in window)){
      showToast("error",t.pushUnsupported);
      return;
    }
    setBusy(true);
    try{
      const reg=await navigator.serviceWorker.ready;
      // Ältere Android-Browser (Samsung Internet <11) nutzen Callback statt Promise
      const permission=await new Promise(resolve=>{
        const result=Notification.requestPermission(resolve);
        if(result instanceof Promise)result.then(resolve);
      });
      if(permission==="denied"){
        showToast("error",t.alertPushBlocked);
        setBusy(false);
        return;
      }
      if(permission!=="granted"){
        showToast("error",t.pushNotAllowed);
        setBusy(false);
        return;
      }
      // Nur die alte Anmeldung DIESES Geräts ersetzen – andere Geräte desselben Users bleiben angemeldet (seit 084)
      const existing=await reg.pushManager.getSubscription();
      if(existing){
        await supabase.from("push_subscriptions").delete().eq("user_id",session.user.id).eq("endpoint",existing.endpoint);
        await existing.unsubscribe();
      }
      // Neue Subscription erstellen
      const sub=await reg.pushManager.subscribe({userVisibleOnly:true,applicationServerKey:urlBase64ToUint8Array(VAPID_PUBLIC_KEY)});
      const{endpoint,keys}=sub.toJSON();
      const{error:subErr}=await supabase.from("push_subscriptions").upsert({
        user_id:session.user.id,endpoint,p256dh:keys.p256dh,auth:keys.auth,
        reminder_time:pushTime,timezone:Intl.DateTimeFormat().resolvedOptions().timeZone,
        reminders_enabled:kind==="reminders",news_enabled:kind==="news"
      },{onConflict:"user_id,endpoint"});
      if(subErr){await sub.unsubscribe().catch(()=>{});throw subErr;}
      savedPushTime.current=pushTime;
      setPushEnabled(kind==="reminders");setNewsPushEnabled(kind==="news");
    }catch(e){
      console.error("enablePush error",e);
      showToast("error",t.pushEnableError+e.message);
    }
    setBusy(false);
  };

  const disablePush=async(kind="reminders")=>{
    const setOff=kind==="news"?setNewsPushEnabled:setPushEnabled;
    const setBusy=kind==="news"?setNewsPushLoading:setPushLoading;
    // Anderer Schalter noch an: Anmeldung behalten, nur diesen Schalter ausschalten (seit 096)
    if((kind==="news"?pushEnabled:newsPushEnabled)&&("serviceWorker" in navigator)){
      setBusy(true);
      try{
        const reg=await navigator.serviceWorker.ready;
        const cur=await reg.pushManager.getSubscription();
        if(cur)await supabase.from("push_subscriptions").update({[kind==="news"?"news_enabled":"reminders_enabled"]:false}).eq("user_id",session.user.id).eq("endpoint",cur.endpoint);
      }catch(e){console.error("disablePush flag error",e);}
      setOff(false);setBusy(false);return;
    }
    setPushLoading(true);setNewsPushLoading(true);
    try{
      // Nur dieses Gerät abmelden – andere Geräte desselben Users behalten ihre Erinnerungen (seit 084)
      if("serviceWorker" in navigator){
        const reg=await navigator.serviceWorker.ready;
        const sub=await reg.pushManager.getSubscription();
        if(sub){
          await supabase.from("push_subscriptions").delete().eq("user_id",session.user.id).eq("endpoint",sub.endpoint);
          await sub.unsubscribe();
        }
      }
    }catch(e){console.error("disablePush error",e);}
    setPushEnabled(false);setNewsPushEnabled(false);
    setPushLoading(false);setNewsPushLoading(false);
  };

  // ── Neuigkeiten (seit 096): Beiträge der Praxis, Glocke für Besitzer, Push über Edge Function send-news ──
  // background = bei der Rückkehr in die App (seit 112). Wurde währenddessen etwas gespeichert, zählt die Antwort nicht:
  // Sonst wäre eine gerade geöffnete Neuigkeit wieder ungelesen.
  const loadNews=async(userId,practiceId,{background=false}={})=>{
    if(!userId||!practiceId)return;
    const before=writeState();
    const[{data:n,error:nErr},{data:seen,error:seenErr}]=await Promise.all([
      supabase.from("practice_news").select("*").eq("practice_id",practiceId).order("created_at",{ascending:false}).limit(50),
      supabase.from("news_seen").select("seen_at").eq("user_id",userId).maybeSingle()
    ]);
    if(loadedFor.current!==userId)return; // inzwischen abgemeldet oder anderes Konto
    if(background){const after=writeState();if(before.running||after.running||after.writes!==before.writes)return;}
    if(nErr||seenErr){setNewsFailed(true);return;} // sonst sähe es aus wie "keine Neuigkeiten" oder "alles ungelesen" (seit 110)
    setNews(n||[]);setNewsSeenAt(seen?.seen_at||null);setNewsLoaded(true);setNewsFailed(false);
  };
  const newsUnreadCount=isAdmin?0:news.filter(n=>!newsSeenAt||new Date(n.created_at)>new Date(newsSeenAt)).length;
  const newsUnread=newsUnreadCount>0;
  // Zahl am App-Symbol an die ungelesenen Neuigkeiten angleichen (seit 098); still ignorieren, wo nicht unterstuetzt.
  // Muss NACH newsUnreadCount stehen: die Abhaengigkeitsliste wird beim Rendern ausgewertet (Absturz in 098/099).
  useEffect(()=>{
    if(!newsLoaded||!("setAppBadge" in navigator))return;
    (newsUnreadCount>0?navigator.setAppBadge(newsUnreadCount):navigator.clearAppBadge()).catch(()=>{});
  },[newsLoaded,newsUnreadCount]);
  const openNews=async()=>{
    setNewsOpen(true);
    if(isAdmin||!newsUnread)return;
    const now=new Date().toISOString();
    setNewsSeenAt(now);
    await supabase.from("news_seen").upsert({user_id:session.user.id,seen_at:now},{onConflict:"user_id"});
  };
  const postNews=async()=>{
    const title=newsDraft.title.trim(),body=newsDraft.body.trim();
    if(!title||!body)return;
    setNewsPosting(true);
    const{data,error}=await supabase.from("practice_news").insert({practice_id:practice.id,title,body,push:newsDraft.push}).select().single();
    if(error){showToast("error","Fehler: "+error.message);setNewsPosting(false);return;}
    let row=data;
    if(newsDraft.push){
      const{data:res,error:fnErr}=await supabase.functions.invoke("send-news",{body:{news_id:data.id}});
      if(fnErr||res?.error)showToast("error","Beitrag gespeichert, Push fehlgeschlagen: "+(res?.error||fnErr?.message||"unbekannt"));
      else{row={...row,push_sent_count:res?.sent??0};showToast("success",`Veröffentlicht, Push an ${res?.sent??0} Gerät${(res?.sent??0)===1?"":"e"} gesendet`);}
    } else showToast("success","Veröffentlicht (ohne Push)");
    setNews(prev=>[row,...prev]);
    setNewsDraft({title:"",body:"",push:true});
    setNewsPosting(false);
  };
  // Korrektur ohne erneute Push-Nachricht (seit 097)
  const saveNewsEdit=async()=>{
    const title=newsEdit?.title.trim(),body=newsEdit?.body.trim();
    if(!title||!body)return;
    setNewsPosting(true);
    const{data,error}=await supabase.from("practice_news").update({title,body}).eq("id",newsEdit.id).select().single();
    setNewsPosting(false);
    if(error){showToast("error","Fehler: "+error.message);return;}
    setNews(prev=>prev.map(n=>n.id===data.id?data:n));
    setNewsEdit(null);
    showToast("success","Beitrag korrigiert");
  };
  const deleteNews=async(id)=>{
    const{error}=await supabase.from("practice_news").delete().eq("id",id);
    if(error){showToast("error","Fehler: "+error.message);return;}
    setNews(prev=>prev.filter(n=>n.id!==id));
    showToast("success","Beitrag gelöscht");
  };

  // Klappt das Speichern nicht, steht danach wieder die Zeit da, die noch gilt (seit 112)
  const updatePushTime=async(time)=>{
    if(!time)return; // Feld geleert, etwa mit der Löschtaste: Die alte Zeit gilt, bis eine neue dasteht
    setPushTime(time);
    if(!pushEnabled)return;
    try{
      const reg=await navigator.serviceWorker.ready;
      const sub=await reg.pushManager.getSubscription();
      if(!sub)return;
      const{error}=await supabase.from("push_subscriptions").update({reminder_time:time}).eq("endpoint",sub.endpoint);
      if(error)throw error;
      savedPushTime.current=time;
    }catch(e){
      console.error("updatePushTime error",e);
      setPushTime(cur=>cur===time?savedPushTime.current:cur);
      showToast("error",t.saveErrorToast);
    }
  };

  // Was vor dem Speichern noch fehlt, auch beim Login-Konto (seit 112): Mit Email, aber ohne Passwort entstand vorher still ein Tier ohne Login
  const newPatientMissing=[!newPatient.name&&"Name des Hundes",...(newAccountMode==="new"?missingLogin(newPatient.ownerEmail,newPatient.ownerPassword,true):newAccountMode==="existing"&&!selectedExistingUserId?["Bestehendes Login"]:[])].filter(Boolean);
  const editPatientMissing=[!editPatientData?.name&&"Name",...(editAccountMode==="new"?missingLogin(editPatientData?.ownerEmail,editPatientData?.ownerPassword):[])].filter(Boolean);

  const addPatient=async()=>{
    if(newPatientMissing.length)return;
    setSaving(true);

    // practice_id direkt aus DB holen – nicht aus State (könnte noch nicht gesetzt sein)
    const{data:ps,error:psErr}=await supabase.from("practice_settings").select("id,admin_user_id,therapist_email").eq("slug",PRACTICE_SLUG).maybeSingle();
    if(psErr||!ps){showToast("error","Fehler: Praxis-Einstellungen konnten nicht geladen werden.");setSaving(false);return;}
    const practiceId=ps.id;

    let userId=null;
    const adminUserId=ps.admin_user_id||session?.user?.id;
    if(newAccountMode==="existing"){
      userId=selectedExistingUserId||null;
    }else if(newAccountMode==="new"&&newPatient.ownerEmail&&newPatient.ownerPassword){
      // User serverseitig anlegen – Admin-Session bleibt unberuehrt (seit 058)
      const{data:cu,error:cuErr}=await supabase.functions.invoke("create-user",{
        body:{email:newPatient.ownerEmail,password:newPatient.ownerPassword,
          must_change_password:newPatient.ownerPassword===newPatient.ownerEmail}
      });
      if(cuErr||cu?.error){
        let msg=cu?.error||cuErr?.message||"Unbekannt";
        if(cuErr?.context){try{const body=await cuErr.context.json();if(body?.error)msg=body.error;}catch(e){}}
        showToast("error","Account-Fehler: "+msg);setSaving(false);return;
      }
      userId=cu?.user_id||null; // In user_invitations trägt create-user das Konto selbst ein, ein zweiter Eintrag von hier wurde immer abgelehnt (bis 111)
    }
    const{data,error}=await supabase.rpc("insert_patient_for_practice",{
      p_name:newPatient.name, p_breed:newPatient.breed, p_age:"", p_birth_date:newPatient.birth_date||null,
      p_owner:newPatient.owner, p_condition:newPatient.condition, p_avatar:newPatient.avatar,
      p_user_id:userId, p_practice_id:practiceId
    });
    if(error){showToast("error","Fehler: "+error.message);setSaving(false);return;}
    if(data&&newPatient.owner_lang&&newPatient.owner_lang!=="de"){
      const{error:langErr}=await supabase.from("patients").update({owner_lang:newPatient.owner_lang}).eq("id",data);
      if(langErr)showToast("error","Sprache konnte nicht gespeichert werden: "+langErr.message);
    }
    // Mobilitaets-Check standardmaessig an (seit 101); RPC kennt survey_type nicht
    if(data&&newPatient.survey_type){
      const{error:svErr}=await supabase.from("patients").update({survey_type:newPatient.survey_type}).eq("id",data);
      if(svErr)showToast("error","Mobilitäts-Check konnte nicht aktiviert werden: "+svErr.message);
    }
    const ok=await loadAll(adminUserId);
    showToast("success","Patient angelegt");
    setSaving(false);setNewPatient(EMPTY_PATIENT);closeSheet();
    if(data&&ok){setNextStepsPid(data);setSheet("nextSteps");} // ohne geladenes Tier bliebe das Fenster leer
  };

  const updatePatient=async()=>{
    if(!editPatientData||editPatientMissing.length)return;
    setSaving(true);
    const{id,_newUserId,ownerEmail,ownerPassword,...fields}=editPatientData;
    const adminUserIdUp=practice.admin_user_id||session?.user?.id;
    // Neuen Account anlegen falls editAccountMode === "new"
    if(editAccountMode==="new"&&ownerEmail&&ownerPassword){
      // User serverseitig anlegen – Admin-Session bleibt unberuehrt (seit 058)
      const{data:cu,error:cuErr}=await supabase.functions.invoke("create-user",{
        body:{email:ownerEmail,password:ownerPassword,
          must_change_password:ownerPassword===ownerEmail}
      });
      if(cuErr||cu?.error){
        let msg=cu?.error||cuErr?.message||"Unbekannt";
        if(cuErr?.context){try{const body=await cuErr.context.json();if(body?.error)msg=body.error;}catch(e){}}
        showToast("error","Account-Fehler: "+msg);setSaving(false);return;
      }
      fields.user_id=cu?.user_id||null;
    } else if(editAccountMode==="none"){
      fields.user_id=null; // "Kein Login" trennt das Konto wirklich (seit 085)
    } else if(_newUserId!==undefined){
      fields.user_id=_newUserId||null;
    }
    const{data,error}=await supabase.from("patients").update(fields).eq("id",id).select().single();
    if(error){showToast("error","Fehler: "+error.message);setSaving(false);return;}
    await loadAll(adminUserIdUp);
    showToast("success","Patient gespeichert");
    setSaving(false);closeSheet();
  };

  const deleteAccount=async()=>{
    if(!session?.user?.id)return;
    setSaving(true);
    try{
      // delete-user löst das Konto vom Tier und löscht es, die Datenbank entfernt dabei die Push-Anmeldungen.
      // Bis 111 waren sie schon vorher weg, auch wenn das Löschen dann scheiterte.
      const{data,error}=await supabase.functions.invoke("delete-user",{body:{user_id:session.user.id}});
      if(error)throw error;
      if(data?.error)throw new Error(data.error.message||"Unbekannter Fehler");
      await supabase.auth.signOut();
    }catch(e){
      console.error("deleteAccount error:",e);
      showToast("error",t.delError(practice.contact_email||""));
    }
    setSaving(false);
  };

  const sendPasswordReset=async(email)=>{
    if(!email)return;
    const{error}=await supabase.auth.resetPasswordForEmail(email,{redirectTo:window.location.origin+"/"});
    if(error){showToast("error","Reset-Email konnte nicht gesendet werden: "+error.message);return;}
    setResetEmailSent(true);
  };

  // ── Video-Upload zu Supabase Storage (seit 063) ──
  // ── Bild-Upload zu Supabase Storage (seit 088) ──
  // Alte Bilder werden bewusst NICHT gelöscht: zugewiesene Übungen und Starter-Kopien verweisen auf dieselbe Adresse.
  const [imageUploading,setImageUploading]=useState(false);
  const shrinkImage=(file,maxSide=1600)=>new Promise(resolve=>{
    const url=URL.createObjectURL(file);const img=new Image();
    img.onload=()=>{
      URL.revokeObjectURL(url);
      const scale=Math.min(1,maxSide/Math.max(img.width,img.height));
      if(scale===1&&file.size<=1024*1024){resolve(file);return;} // klein genug – unverändert hochladen
      const c=document.createElement("canvas");c.width=Math.round(img.width*scale);c.height=Math.round(img.height*scale);
      c.getContext("2d").drawImage(img,0,0,c.width,c.height);
      const type=file.type==="image/png"?"image/png":"image/jpeg"; // PNG behält Transparenz
      c.toBlob(b=>resolve(b&&b.size<file.size?new File([b],file.name,{type}):file),type,0.85);
    };
    img.onerror=()=>{URL.revokeObjectURL(url);resolve(file);};
    img.src=url;
  });
  const uploadImage=async(file,setUrl)=>{
    if(!["image/jpeg","image/png","image/webp"].includes(file.type)){showToast("error","Nur JPG, PNG oder WebP erlaubt.");return;}
    setImageUploading(true);
    try{
      const img=await shrinkImage(file);
      if(img.size>5*1024*1024){showToast("error",`Bild ist ${(img.size/1024/1024).toFixed(1)} MB — maximal 5 MB.`);return;}
      const ext=img.type==="image/png"?"png":img.type==="image/webp"?"webp":"jpg";
      const path=`${crypto.randomUUID()}.${ext}`;
      const{error}=await supabase.storage.from("exercise-images").upload(path,img,{contentType:img.type,cacheControl:"31536000"});
      if(error){showToast("error","Upload fehlgeschlagen: "+error.message);return;}
      const{data:pub}=supabase.storage.from("exercise-images").getPublicUrl(path);
      setUrl(pub.publicUrl);
      showToast("success","Bild hochgeladen");
    }finally{setImageUploading(false);}
  };

  const [videoUploading,setVideoUploading]=useState(false);
  const uploadExerciseVideo=async(file,setUrl)=>{
    if(!["video/mp4","video/quicktime","video/webm"].includes(file.type)){showToast("error","Nur MP4, MOV oder WebM erlaubt.");return;}
    if(file.size>25*1024*1024){showToast("error",`Video ist ${(file.size/1024/1024).toFixed(0)} MB — maximal 25 MB. Bitte vorher als 720p exportieren.`);return;}
    setVideoUploading(true);
    const ext=file.name.split(".").pop().toLowerCase()||"mp4";
    const path=`${crypto.randomUUID()}.${ext}`;
    const{error}=await supabase.storage.from("exercise-videos").upload(path,file,{contentType:file.type,cacheControl:"31536000"});
    if(error){showToast("error","Upload fehlgeschlagen: "+error.message);setVideoUploading(false);return;}
    const{data:pub}=supabase.storage.from("exercise-videos").getPublicUrl(path);
    setUrl(pub.publicUrl);
    setVideoUploading(false);
    showToast("success","Video hochgeladen");
  };
  // Entfernen nimmt nur den Link heraus und gilt erst mit dem Speichern (seit 110). Die Datei bleibt wie bei den Bildern liegen:
  // zugewiesene Übungen und Starter-Kopien verweisen auf dieselbe Adresse.
  const removeExerciseVideo=(setUrl)=>{setUrl("");showToast("success","Video entfernt. Wirksam nach dem Speichern.");};

  // ── Verlaufs-Sheet: Logs + Feedback der letzten 12 Wochen laden (seit 062) ──
  const openHistory=async(p)=>{
    const req=++historyReq.current;
    setHistoryPatient(p);setHistoryLoading(true);setHistoryData(null);
    const from=new Date();from.setDate(from.getDate()-7*12);from.setHours(0,0,0,0);
    const fromStr=`${from.getFullYear()}-${String(from.getMonth()+1).padStart(2,"0")}-${String(from.getDate()).padStart(2,"0")}`;
    const exIds=exercises.filter(e=>e.patient_id===p.id).map(e=>e.id);
    let logs=[];
    if(exIds.length){
      const{data:lg,error:lgErr}=await supabase.from("exercise_logs").select("exercise_id,done_date,done").in("exercise_id",exIds).gte("done_date",fromStr);
      if(req!==historyReq.current)return;
      if(lgErr){showToast("error","Fehler: "+lgErr.message);setHistoryLoading(false);return;}
      logs=lg||[];
    }
    const{data:fb,error:fbErr}=await supabase.from("exercise_feedback").select("*").eq("patient_id",p.id).gte("created_at",from.toISOString()).order("created_at",{ascending:false});
    if(req!==historyReq.current)return;
    if(fbErr){showToast("error","Fehler: "+fbErr.message);setHistoryLoading(false);return;}
    const{data:svh,error:svErr}=await supabase.from("outcome_surveys").select("*").eq("patient_id",p.id).order("created_at",{ascending:true}).limit(24);
    if(req!==historyReq.current)return;
    if(svErr){showToast("error","Fehler: "+svErr.message);setHistoryLoading(false);return;}
    setHistoryData({logs,feedbacks:fb||[],surveys:svh||[]});setHistoryLoading(false);
  };

  // Mobilitäts-Check fällig? (seit 066) — surveys ist created_at-absteigend sortiert
  const surveyDueFor=(p)=>{
    if(!p?.survey_type||lacks("surveys"))return false;
    const last=surveys.find(sv=>sv.patient_id===p.id);
    if(!last)return true;
    return (Date.now()-new Date(last.created_at).getTime())>=28*24*3600*1000;
  };

  // ── Tiere mit Befundung fuer den Filter "Nur Patienten mit Befund" (seit 107) ──
  const loadBefundPatientIds=async(pid)=>{
    if(!pid)return;
    const{data,error}=await supabase.from("assessments").select("patient_id").eq("practice_id",pid);
    if(error){showToast("error","Befunde konnten nicht geladen werden: "+error.message);return;}
    setBefundPatientIds(new Set((data||[]).map(r=>r.patient_id)));
    loadedKeys.current.add("befund");
    setLoadIssue(v=>v.missing.includes("befund")?{...v,missing:v.missing.filter(k=>k!=="befund")}:v);
  };

  // ── Edukations-Merkblätter (seit 069) ──
  const canEditSheet=(sh)=>sh.is_global?practice?.slug==="fitfundog":true;
  // "Kein Merkblatt erforderlich" beim Tier speichern (seit 109)
  const setEduNotNeeded=async(patientId,val)=>{
    const{error}=await supabase.from("patients").update({edu_not_needed:val}).eq("id",patientId);
    if(error){showToast("error","Fehler: "+error.message);return;}
    setPatients(ps=>ps.map(x=>x.id===patientId?{...x,edu_not_needed:val}:x));
  };
  const sheetAssignedIds=(patientId)=>patientEdu.filter(pe=>pe.patient_id===patientId).map(pe=>pe.sheet_id);

  const addSheet=async()=>{
    if(!newSheet.title.trim()||!newSheet.content.trim())return;
    setSaving(true);
    const allowGlobal=practice?.slug==="fitfundog";
    const payload={
      practice_id:practice.id,
      is_global:allowGlobal?!!newSheet.is_global:false,
      title:newSheet.title.trim(),title_en:newSheet.title_en?.trim()||null,title_es:newSheet.title_es?.trim()||null,
      key_points:(newSheet.key_points||[]).map(x=>(x||"").trim()).filter(Boolean),
      content:newSheet.content.trim(),content_en:newSheet.content_en?.trim()||null,content_es:newSheet.content_es?.trim()||null,
      image_url:newSheet.image_url?.trim()||null,image_focus:newSheet.image_url?.trim()?(newSheet.image_focus||null):null
    };
    if(allowGlobal)payload.reviewed_at=newSheet.reviewed_at||null; // fachlich geprueft, nur intern bei Fit Fun Dog (seit 094)
    const{data,error}=await supabase.from("education_sheets").insert(payload).select().single();
    if(error){showToast("error","Fehler: "+error.message);}
    else{setEduSheets(prev=>[...prev,data].sort((a,b)=>(b.is_global-a.is_global)||a.title.localeCompare(b.title)));showToast("success","Merkblatt gespeichert.");setNewSheet(EMPTY_SHEET);closeSheet();}
    setSaving(false);
  };

  // resetReview: undefined = noch nicht gefragt, true = Pruefung zuruecksetzen, false = Haken behalten (seit 094)
  const updateSheet=async(resetReview)=>{
    if(!editSheetData.title.trim()||!editSheetData.content.trim())return;
    const fields={
      title:editSheetData.title.trim(),title_en:editSheetData.title_en?.trim()||null,title_es:editSheetData.title_es?.trim()||null,
      key_points:(editSheetData.key_points||[]).map(x=>(x||"").trim()).filter(Boolean),
      content:editSheetData.content.trim(),content_en:editSheetData.content_en?.trim()||null,content_es:editSheetData.content_es?.trim()||null,
      image_url:editSheetData.image_url?.trim()||null,image_focus:editSheetData.image_url?.trim()?(editSheetData.image_focus||null):null
    };
    if(practice?.slug==="fitfundog"){
      const orig=eduSheets.find(x=>x.id===editSheetData.id)||{};
      const contentChanged=fields.title!==(orig.title||"")||fields.content!==(orig.content||"")||(fields.image_url||"")!==(orig.image_url||"")
        ||JSON.stringify(fields.key_points)!==JSON.stringify(orig.key_points||[]);
      fields.reviewed_at=editSheetData.reviewed_at||null;
      if(orig.reviewed_at&&fields.reviewed_at&&contentChanged){
        if(resetReview===undefined){setSheetReviewPrompt(true);return;}
        if(resetReview)fields.reviewed_at=null;
      }
    }
    setSheetReviewPrompt(false);
    setSaving(true);
    const{data,error}=await supabase.from("education_sheets").update(fields).eq("id",editSheetData.id).select().single();
    if(error){showToast("error","Fehler: "+error.message);}
    else{setEduSheets(prev=>prev.map(x=>x.id===data.id?data:x));showToast("success","Merkblatt aktualisiert.");closeSheet();}
    setSaving(false);
  };

  const deleteSheet=async(sid)=>{
    const{error}=await supabase.from("education_sheets").delete().eq("id",sid);
    if(error){showToast("error","Fehler: "+error.message);return;}
    setEduSheets(prev=>prev.filter(x=>x.id!==sid));
    setPatientEdu(prev=>prev.filter(pe=>pe.sheet_id!==sid));
    showToast("success","Merkblatt gelöscht.");
  };

  const toggleSheetAssignment=async(patientId,sheetId)=>{
    const existing=patientEdu.find(pe=>pe.patient_id===patientId&&pe.sheet_id===sheetId);
    if(existing){
      const{error}=await supabase.from("patient_education").delete().eq("id",existing.id);
      if(error){showToast("error","Fehler: "+error.message);return;}
      setPatientEdu(prev=>prev.filter(pe=>pe.id!==existing.id));
    }else{
      const{data,error}=await supabase.from("patient_education").insert({patient_id:patientId,sheet_id:sheetId}).select().single();
      if(error){showToast("error","Fehler: "+error.message);return;}
      setPatientEdu(prev=>[...prev,data]);
    }
  };

  const submitSurvey=async(confirmed=false)=>{
    const qs=SURVEY_QUESTIONS[lang]||SURVEY_QUESTIONS.de;
    if(!ownerPatient||Object.keys(surveyAnswers).length<qs.length)return;
    if(isAdmin&&!confirmed){setPreviewAsk({kind:"survey",pid:ownerPatient.id});return;}
    setSaving(true);
    const total=qs.reduce((sum,_,i)=>sum+(surveyAnswers[i]||0),0);
    const{data,error}=await supabase.from("outcome_surveys")
      .insert({patient_id:ownerPatient.id,practice_id:practice.id,survey_type:"mobility",answers:surveyAnswers,total_score:total})
      .select().single();
    if(error){showToast("error","Fehler: "+error.message);}
    else{setSurveys(prev=>[data,...prev]);showToast("success",t.surveyThanks);setSurveySheet(false);setSurveyAnswers({});}
    setSaving(false);
  };

  const deletePatient=async(pid)=>{
    setDeleting(pid);
    const pt=patients.find(p=>p.id===pid);
    const exIds=exForPatient(pid).map(e=>e.id);
    let err=null;
    if(exIds.length)({error:err}=await supabase.from("exercise_logs").delete().in("exercise_id",exIds));
    if(!err)({error:err}=await supabase.from("exercises").delete().eq("patient_id",pid));
    if(!err){
      const{data:gone,error:pErr}=await supabase.from("patients").delete().eq("id",pid).select("id");
      err=pErr||((gone||[]).length===0?{message:"Patient konnte nicht gelöscht werden."}:null);
    }
    if(err){showToast("error","Fehler: "+err.message);setDeleting(null);return;} // nichts als gelöscht melden, was noch da ist (seit 085)
    // Login nur entfernen, wenn kein weiterer Patient dasselbe Konto nutzt (seit 085) – sonst verliert der zweite Hund seinen Zugang
    const sharesLogin=!!pt?.user_id&&patients.some(p=>p.id!==pid&&p.user_id===pt.user_id);
    if(pt?.user_id&&!sharesLogin){
      await supabase.from("user_invitations").delete().eq("user_id",pt.user_id);
      const{error:delErr}=await supabase.functions.invoke("delete-user",{body:{user_id:pt.user_id}});
      if(delErr)console.warn("Auth-User konnte nicht gelöscht werden:",delErr.message);
    }
    dropPatientDrafts(pid);
    setExercises(prev=>prev.filter(e=>e.patient_id!==pid));
    setPatients(prev=>prev.filter(p=>p.id!==pid));
    if(selectedPatient?.id===pid)setSelectedPatient(null);
    if(ownerPatient?.id===pid)setOwnerPatient(null);
    setDeleting(null);closeSheet();
    showToast("success",sharesLogin?"Patient gelöscht – das Login bleibt für den weiteren Patienten bestehen":"Patient gelöscht");
  };

  const addExercise=async()=>{
    if(!selectedTemplate||!selectedPatient||!duration)return;
    setSaving(true);
    const{data,error}=await supabase.from("exercises").insert({
      patient_id:selectedPatient.id,title:selectedTemplate.title,
      categories:selectedTemplate.categories||[],target_regions:selectedTemplate.target_regions||[],
      difficulty:selectedTemplate.difficulty,description:selectedTemplate.description,
      instructions:selectedTemplate.instructions,image_url:selectedTemplate.image_url||null,
      video_url:selectedTemplate.video_url||null,duration,repeat_count:repeatCount,
      template_id:selectedTemplate.id||null,
      title_en:selectedTemplate.title_en||null,description_en:selectedTemplate.description_en||null,
      instructions_en:selectedTemplate.instructions_en||null,
      title_es:selectedTemplate.title_es||null,description_es:selectedTemplate.description_es||null,
      instructions_es:selectedTemplate.instructions_es||null,
      active_from:assignFrom||null,active_until:assignUntil||null,
      practice_id:practice.id
    }).select().single();
    setSaving(false);
    if(error||!data){showToast("error","Fehler: "+(error?.message||"Übung konnte nicht zugewiesen werden."));return;} // Sheet bleibt offen (seit 085)
    setExercises(prev=>[...prev,data]);setAssignFrom("");setAssignUntil("");
    showToast("success","Übung zugewiesen");
    closeSheet();
  };

  const deleteExercise=async(eid)=>{
    setDeleting(eid);
    let{error}=await supabase.from("exercise_logs").delete().eq("exercise_id",eid);
    if(!error)({error}=await supabase.from("exercises").delete().eq("id",eid));
    if(error){showToast("error","Fehler: "+error.message);setDeleting(null);return;}
    setExercises(prev=>prev.filter(e=>e.id!==eid));
    setDoneLogs(prev=>prev.filter(l=>l.exercise_id!==eid));
    setDeleting(null);closeSheet();setSelectedExercise(null);
  };

  const addTemplate=async()=>{
    if(!newTemplate.title)return;
    setSaving(true);
    const payload={...newTemplate,instructions:newTemplate.instructions.filter(Boolean),practice_id:practice.id};
    const{data,error}=await supabase.from("exercise_templates").insert(payload).select().single();
    if(error||!data){showToast("error","Fehler: "+(error?.message||"Übung konnte nicht gespeichert werden."));setSaving(false);return;} // Eingaben bleiben erhalten (seit 085)
    {
      setTemplates(prev=>[...prev,data]);
      if(data.is_starter){
        const{data:allPractices}=await supabase.from("practice_settings").select("id,slug").neq("slug",practice.slug);
        if(allPractices?.length){
          const copies=allPractices.map(pr=>({
            title:data.title,categories:data.categories,target_regions:data.target_regions,
            difficulty:data.difficulty,description:data.description,instructions:data.instructions,
            image_url:data.image_url,video_url:data.video_url,is_starter:true,
            practice_id:pr.id
          }));
          const{error:copyErr}=await supabase.from("exercise_templates").insert(copies);
          if(copyErr)showToast("error","Starter-Kopie für andere Praxen fehlgeschlagen: "+copyErr.message);
        }
      }
    }
    showToast("success","Übung gespeichert");
    setSaving(false);setNewTemplate(EMPTY_TEMPLATE);closeSheet();
  };

  const updateTemplate=async()=>{
    if(!editTemplateData?.title)return;
    setSaving(true);
    const fields={
      title:editTemplateData.title,categories:editTemplateData.categories||[],
      target_regions:editTemplateData.target_regions||[],difficulty:editTemplateData.difficulty,
      description:editTemplateData.description,instructions:(editTemplateData.instructions||[]).filter(Boolean),
      image_url:editTemplateData.image_url||null,video_url:editTemplateData.video_url||null,
      is_starter:!!editTemplateData.is_starter
    };
    // Abgleich mit Altbeständen läuft über den Titel VOR der Änderung (seit 085) – sonst greift er nach einer Umbenennung nie
    const origTitle=editTemplateData._origTitle||editTemplateData.title;
    const{data,error}=await supabase.from("exercise_templates").update(fields).eq("id",editTemplateData.id).select().single();
    if(error||!data){showToast("error","Fehler: "+(error?.message||"Übung konnte nicht gespeichert werden."));setSaving(false);return;}
    // Jeder weitere Schritt wird geprüft (seit 112). Fehlt etwas, bleibt das Fenster offen, und nochmaliges Speichern holt es nach.
    let partial=false;
    const ok=(result)=>{if(result.error)partial=true;return result;};
    {
      setTemplates(prev=>prev.map(t=>t.id===data.id?data:t));
      const updatePayload={
        title:fields.title,categories:fields.categories,target_regions:fields.target_regions,
        difficulty:fields.difficulty,description:fields.description,instructions:fields.instructions,
        image_url:fields.image_url,video_url:fields.video_url,
        title_en:data.title_en||null,description_en:data.description_en||null,instructions_en:data.instructions_en||null,
        title_es:data.title_es||null,description_es:data.description_es||null,instructions_es:data.instructions_es||null
      };
      // 1+2. Patienten-Übungen dieser Praxis aktualisieren
      if(propagateTemplateUpdate){
        ok(await supabase.from("exercises").update(updatePayload).eq("template_id",editTemplateData.id));
        const{data:titleMatches}=ok(await supabase.from("exercises").select("id").eq("practice_id",practice.id).eq("title",origTitle).is("template_id",null));
        if(titleMatches&&titleMatches.length>0){
          ok(await supabase.from("exercises").update({...updatePayload,template_id:editTemplateData.id}).in("id",titleMatches.map(e=>e.id)));
        }
      }
      // 3. Starter-Propagation zu anderen Praxen — unabhängig von propagateTemplateUpdate
      if(editTemplateData.is_starter&&propagateStarterUpdate){
        const{data:otherTmpls}=ok(await supabase.from("exercise_templates").select("id,title").eq("is_starter",true).eq("title",origTitle).neq("id",editTemplateData.id));
        for(const ot of otherTmpls||[]){
          // Erst die zugewiesenen Übungen, dann die Vorlage: Sie wird über den alten Titel gefunden, so trifft ein zweiter Versuch sie wieder
          const linked=ok(await supabase.from("exercises").update(updatePayload).eq("template_id",ot.id));
          const found=ok(await supabase.from("exercises").select("id").eq("title",ot.title).is("template_id",null));
          const matched=found.data?.length?ok(await supabase.from("exercises").update({...updatePayload,template_id:ot.id}).in("id",found.data.map(e=>e.id))):found;
          if(!linked.error&&!matched.error)ok(await supabase.from("exercise_templates").update(fields).eq("id",ot.id));
        }
      }
      // 4. Reload
      const{data:ed}=await supabase.from("exercises").select("*").order("created_at");
      if(ed)setExercises(ed);
    }
    setSaving(false);
    if(partial){showToast("error","Die Übung ist gespeichert, aber noch nicht überall übernommen. Bitte noch einmal speichern.");return;}
    showToast("success","Übung gespeichert");
    setPropagateTemplateUpdate(true);setPropagateStarterUpdate(false);closeSheet();
  };

  const deleteTemplate=async(tid)=>{
    setDeleting(tid);
    const{error}=await supabase.from("exercise_templates").delete().eq("id",tid);
    if(error){showToast("error","Fehler: "+error.message);setDeleting(null);return;}
    setTemplates(prev=>prev.filter(t=>t.id!==tid));
    setPlanTemplateExercises(prev=>prev.filter(pe=>pe.exercise_template_id!==tid)); // DB entfernt sie per Cascade aus Plänen
    setDeleting(null);closeSheet();
  };

  // ── Plan Template CRUD ──
  const addPlanTemplate=async()=>{
    if(!newPlan.title)return;
    setSaving(true);
    const{data:planData,error:planErr}=await supabase.from("plan_templates").insert({title:newPlan.title,note:newPlan.note||null,practice_id:practice.id}).select().single();
    if(planErr||!planData){showToast("error","Fehler: "+(planErr?.message||"Unbekannt"));setSaving(false);return;}
    // insert exercises
    if(planExerciseDraft.length>0){
      const rows=planExerciseDraft.map((ex,i)=>({plan_template_id:planData.id,exercise_template_id:ex.exercise_template_id,default_duration:ex.default_duration||"",default_repeat_count:ex.default_repeat_count||1,start_week:ex.start_week||null,end_week:ex.end_week||null,sort_order:i,practice_id:practice.id}));
      const{error:rowsErr}=await supabase.from("plan_template_exercises").insert(rows);
      if(rowsErr)showToast("error","Plan angelegt, aber die Übungen konnten nicht gespeichert werden: "+rowsErr.message);
    }
    await loadAll(practice.admin_user_id||session?.user?.id);
    setSaving(false);setNewPlan(EMPTY_PLAN);setPlanExerciseDraft([]);setSelectedPlanTemplate(null);closeSheet();
  };

  const updatePlanTemplate=async()=>{
    if(!editPlanData?.title)return;
    setSaving(true);
    const fail=(m)=>{showToast("error","Fehler: "+m);setSaving(false);};
    const{error:pErr}=await supabase.from("plan_templates").update({title:editPlanData.title,note:editPlanData.note||null}).eq("id",editPlanData.id);
    if(pErr)return fail(pErr.message);
    // Übungen ersetzen (seit 085): erst die neuen anlegen, dann die alten löschen – scheitert das Anlegen, bleibt der Plan unverändert
    const{data:oldRows,error:oErr}=await supabase.from("plan_template_exercises").select("id").eq("plan_template_id",editPlanData.id);
    if(oErr)return fail(oErr.message);
    if(planExerciseDraft.length>0){
      const rows=planExerciseDraft.map((ex,i)=>({plan_template_id:editPlanData.id,exercise_template_id:ex.exercise_template_id,default_duration:ex.default_duration||"",default_repeat_count:ex.default_repeat_count||1,start_week:ex.start_week||null,end_week:ex.end_week||null,sort_order:i,practice_id:practice.id}));
      const{error:iErr}=await supabase.from("plan_template_exercises").insert(rows);
      if(iErr)return fail(iErr.message);
    }
    if((oldRows||[]).length>0){
      const{error:dErr}=await supabase.from("plan_template_exercises").delete().in("id",oldRows.map(r=>r.id));
      if(dErr)showToast("error","Alte Plan-Übungen konnten nicht entfernt werden: "+dErr.message);
    }
    await loadAll(practice.admin_user_id||session?.user?.id);
    showToast("success","Plan gespeichert");
    setSaving(false);setEditPlanData(null);setPlanExerciseDraft([]);setSelectedPlanTemplate(null);closeSheet();
  };

  const deletePlanTemplate=async(pid)=>{
    setDeleting(pid);
    let{error}=await supabase.from("plan_template_exercises").delete().eq("plan_template_id",pid);
    if(!error)({error}=await supabase.from("plan_templates").delete().eq("id",pid));
    if(error){showToast("error","Fehler: "+error.message);setDeleting(null);return;}
    setPlanTemplates(prev=>prev.filter(p=>p.id!==pid));
    setPlanTemplateExercises(prev=>prev.filter(p=>p.plan_template_id!==pid));
    setDeleting(null);closeSheet();
  };

  const assignPlanToPatient=async()=>{
    if(!planAssignState||!planAssignPatient)return;
    setSaving(true);
    const startBase=planAssignStartDate||todayLocalStr();
    const addDays=(iso,n)=>{const d=new Date(iso+"T00:00:00");d.setDate(d.getDate()+n);return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,"0")}-${String(d.getDate()).padStart(2,"0")}`;};
    const rows=planAssignState.exercises.map(ex=>({
      active_from:ex.start_week?addDays(startBase,(ex.start_week-1)*7):null,
      active_until:ex.end_week?addDays(startBase,ex.end_week*7-1):null,
      patient_id:planAssignPatient.id,
      title:ex.title,categories:ex.categories||[],target_regions:ex.target_regions||[],
      difficulty:ex.difficulty,description:ex.description,instructions:ex.instructions||[],
      image_url:ex.image_url||null,video_url:ex.video_url||null,
      duration:ex.duration||"",repeat_count:ex.repeat_count||1,
      template_id:ex.exercise_template_id||null,
      title_en:ex.title_en||null,description_en:ex.description_en||null,
      instructions_en:ex.instructions_en||null,
      title_es:ex.title_es||null,description_es:ex.description_es||null,
      instructions_es:ex.instructions_es||null,
      practice_id:practice.id
    }));
    const{data:newExercises,error}=await supabase.from("exercises").insert(rows).select();
    if(error||!newExercises){showToast("error","Fehler: "+(error?.message||"Plan konnte nicht zugewiesen werden."));setSaving(false);return;}
    setExercises(prev=>[...prev,...newExercises]);
    setPlanAssignDone({patient:planAssignPatient,plan:planAssignState.plan});
    // Patient bleibt ausgewählt (Fix 065) — nur Plan-Auswahl + Startdatum zurücksetzen
    setSaving(false);setPlanAssignState(null);setPlanAssignStartDate(todayLocalStr());
  };

  // Mail-Vorlage je Praxis (seit 085) und je Sprache (seit 090): gezielt die Zeile der eigenen Praxis ändern oder anlegen.
  // Kein upsert auf "key" – das traf früher die eine gemeinsame Zeile, und andere Praxen konnten nie speichern.
  const saveMailTemplate=async()=>{
    setMailTemplateSaving(true);
    const key=mailKey(mailTplLang);
    const value=JSON.stringify(mailTemplates[mailTplLang]);
    const{data:upd,error:uErr}=await supabase.from("settings").update({value}).eq("key",key).eq("practice_id",practice.id).select("key");
    let error=uErr;
    if(!error&&(upd||[]).length===0)({error}=await supabase.from("settings").insert({key,value,practice_id:practice.id}));
    if(error)showToast("error","Vorlage konnte nicht gespeichert werden: "+error.message);
    else{snap.current.mail[mailTplLang]=value;showToast("success","Vorlage gespeichert");}
    setMailTemplateSaving(false);
  };

  // Welche Vorlage gilt für dieses Tier? Sprache der Besitzerin, sonst Deutsch (auch wenn EN/ES noch leer ist).
  const mailLangFor=(patient)=>{
    const l=patient?.owner_lang||"de";
    const tpl=mailTemplates[l];
    return tpl&&((tpl.subject||"").trim()||(tpl.body||"").trim())?l:"de";
  };
  const buildMail=(patient)=>{
    const email=getUserEmail(patient.user_id)||"";
    const tpl=mailTemplates[mailLangFor(patient)]||mailTemplates.de;
    const fill=(txt)=>(txt||"")
      .replace(/\{\{patient\}\}/g,patient.name||"")
      .replace(/\{\{besitzer\}\}/g,patient.owner||"")
      .replace(/\{\{email\}\}/g,email);
    return{email,subject:fill(tpl.subject),body:fill(tpl.body)};
  };
  const mailtoFor=(patient)=>{const m=buildMail(patient);return `mailto:${m.email}?subject=${encodeURIComponent(m.subject)}&body=${encodeURIComponent(m.body)}`;};
  const openPlanMail=(patient)=>{
    if(lacks("mail")){showToast("error","Die Mail-Vorlage konnte nicht geladen werden. Bitte tippe oben auf „Erneut versuchen“.");return;} // sonst öffnet sich eine leere Mail (seit 110)
    window.location.href=mailtoFor(patient);
  };

  // Rückmeldungen (seit 084): jede Meldung ist ein eigener Eintrag mit Datum – so entsteht ein echter Schmerzverlauf.
  // Nur eine Meldung vom selben Tag wird korrigiert statt verdoppelt.
  const getTodaysFeedback=(eid)=>{const f=feedbacks.find(x=>x.exercise_id===eid);return f&&localDateStr(new Date(f.created_at))===todayLocalStr()?f:null;};
  const saveFeedback=async(confirmed=false)=>{
    if(!feedbackSheet||feedbackPain===0)return;
    if(isAdmin&&!confirmed){setPreviewAsk({kind:"feedback",pid:feedbackSheet.patient_id});return;}
    setSaving(true);
    const existing=getTodaysFeedback(feedbackSheet.id);
    let data,error;
    if(existing){
      ({data,error}=await supabase.from("exercise_feedback").update({
        pain_level:feedbackPain,comment:feedbackComment.trim()||null
      }).eq("id",existing.id).select().single());
      if(!error&&data)setFeedbacks(prev=>prev.map(f=>f.id===data.id?data:f));
    } else {
      ({data,error}=await supabase.from("exercise_feedback").insert({
        exercise_id:feedbackSheet.id,patient_id:feedbackSheet.patient_id,
        pain_level:feedbackPain,comment:feedbackComment.trim()||null
      }).select().single());
      if(!error&&data)setFeedbacks(prev=>[data,...prev]);
    }
    setSaving(false);
    if(error||!data){showToast("error",t.saveErrorToast);return;} // Sheet bleibt offen, Eingabe geht nicht verloren
    closeFeedback();
  };

  // Rückfrage der Admin-Vorschau bestätigt (seit 110)
  const previewName=previewAsk?patients.find(p=>p.id===previewAsk.pid)?.name||"":"";
  const confirmPreview=()=>{
    const a=previewAsk;
    setPreviewAsk(null);
    if(a.kind==="tick")toggleRepeat(a.eid,a.repeatCount,a.mode,{confirmed:true,close:a.close});
    else if(a.kind==="feedback")saveFeedback(true);
    else submitSurvey(true);
  };

  const getLatestFeedback=(eid)=>feedbacks.find(f=>f.exercise_id===eid)||null;

  const PAIN_COLORS=["","#2E7D32","#8BC34A","#FF9800","#F44336","#B71C1C"];
  const ownerExs=ownerPatient?exForPatient(ownerPatient.id):[];
  const myEduSheets=ownerPatient?eduSheets.filter(sh=>sheetAssignedIds(ownerPatient.id).includes(sh.id)):[];
  const ownerActiveExs=ownerExs.filter(e=>exPhase(e)==="active"); // nur aktive Phasen zählen (seit 064)
  const doneCount=ownerActiveExs.filter(e=>isFullyDone(e)).length;
  const totalCount=ownerActiveExs.length;
  const progress=totalCount>0?(doneCount/totalCount)*100:0;
  const allDone=totalCount>0&&doneCount===totalCount;

  // ── Streak & calendar logic ──
  const ownerExIds=ownerExs.map(e=>e.id);

  // Montag einer Woche als lokaler Datums-String
  const getMondayStr=(date)=>mondayStrOf(date);
  const currentMondayStr=getMondayStr(new Date());

  // Für jede Übung: wie oft wurde sie in einer gegebenen Woche (Montag) erledigt?
  const getDoneCountForWeek=(eid,mondayStr)=>{
    const sundayStr=addDaysStr(mondayStr,6);
    return historyLogs.filter(l=>l.exercise_id===eid&&l.done_date>=mondayStr&&l.done_date<=sundayStr).length;
  };

  // Welche Übungen galten in einer Woche? (seit 083) – nur solche, die es da schon gab und deren Phase
  // die Woche berührt. Sonst macht jede neu zugewiesene Übung alle früheren Wochen rückwirkend "nicht geschafft".
  const exsForWeek=(mondayStr)=>{
    const sundayStr=addDaysStr(mondayStr,6);
    return ownerExs.filter(ex=>(!ex.created_at||localDateStr(new Date(ex.created_at))<=sundayStr)
      &&(!ex.active_from||ex.active_from<=sundayStr)
      &&(!ex.active_until||ex.active_until>=mondayStr));
  };

  // War eine Woche "erfolgreich"? = alle damals gültigen Übungen haben ihre repeat_count erreicht
  const wasWeekSuccessful=(mondayStr)=>{
    const exs=exsForWeek(mondayStr);
    if(exs.length===0)return false;
    return exs.every(ex=>getDoneCountForWeek(ex.id,mondayStr)>=(ex.repeat_count||1));
  };
  const currentWeekSuccess=doneCount===totalCount&&totalCount>0;

  // Wochen-Streak: aufeinanderfolgende abgeschlossene Wochen. Die laufende Woche zählt mit, sobald sie
  // geschafft ist – solange sie noch offen ist, bleibt die Serie der Vorwochen stehen (seit 083).
  const calcWeekStreak=()=>{
    let streak=currentWeekSuccess?1:0;
    for(let i=1;i<16;i++){
      if(wasWeekSuccessful(addDaysStr(currentMondayStr,-7*i)))streak++;
      else break;
    }
    return streak;
  };
  const streak=calcWeekStreak();

  // Kalender: 16 Wochen-Kacheln (eine pro Woche)
  const calendarWeeks=Array.from({length:16},(_,i)=>{
    const mondayStr=addDaysStr(currentMondayStr,-(15-i)*7);
    const isCurrentWeek=(currentMondayStr===mondayStr);
    const success=isCurrentWeek?currentWeekSuccess:wasWeekSuccessful(mondayStr);
    return{mondayStr,isCurrentWeek,success};
  });

  // ── Verlauf (vereinfachte Kundenansicht, seit 079) ──
  const verlaufWeeks=Array.from({length:8},(_,i)=>{
    const mondayStr=addDaysStr(currentMondayStr,-(7-i)*7);
    const isCurrentWeek=(currentMondayStr===mondayStr);
    const exs=exsForWeek(mondayStr);
    const soll=exs.reduce((s,ex)=>s+(ex.repeat_count||1),0);
    const ist=exs.reduce((s,ex)=>s+Math.min(getDoneCountForWeek(ex.id,mondayStr),ex.repeat_count||1),0);
    return{mondayStr,isCurrentWeek,pct:soll>0?Math.round(ist/soll*100):null};
  });
  const verlaufActiveMonday=verlaufSelectedWeek||currentMondayStr;
  const verlaufWeekDetail=exsForWeek(verlaufActiveMonday).map(ex=>{
    const done=Math.min(getDoneCountForWeek(ex.id,verlaufActiveMonday),ex.repeat_count||1);
    const target=ex.repeat_count||1;
    return{ex,done,target,status:done>=target?"done":done>0?"partial":"none"};
  });
  const verlaufWithData=verlaufWeeks.filter(w=>w.pct!==null);
  const verlaufAvgPct=verlaufWithData.length?Math.round(verlaufWithData.reduce((s,w)=>s+w.pct,0)/verlaufWithData.length):null;

  // ── Auffälligkeiten für den Admin (seit 088) ──
  const alertData=(()=>{
    if(!isAdmin)return{pain:[],idle:[]};
    const todayStr=todayLocalStr(),sinceStr=addDaysStr(todayStr,-ALERT_DAYS);
    const fmt=(iso)=>parseLocalDate(iso).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit"});
    const patById=new Map(patients.map(p=>[p.id,p]));
    const exById=new Map(exercises.map(e=>[e.id,e]));
    // Schmerz: jüngste Meldung ab Schwelle je Patient (feedbacks ist absteigend sortiert)
    const pain=[];const seen=new Set();
    for(const f of feedbacks){
      const day=localDateStr(new Date(f.created_at));
      if(day<sinceStr)break;
      if((f.pain_level||0)<ALERT_PAIN||seen.has(f.patient_id))continue;
      const p=patById.get(f.patient_id);if(!p)continue;
      seen.add(f.patient_id);
      pain.push({patient:p,level:f.pain_level,dateStr:fmt(day),exTitle:exById.get(f.exercise_id)?.title||"Übung",comment:(f.comment||"").slice(0,80)});
    }
    // Inaktiv: Login vorhanden, aktive Übung seit mindestens ALERT_DAYS Tagen zugewiesen, seither kein Haken
    const lastLog=new Map();
    for(const l of historyLogs){const ex=exById.get(l.exercise_id);if(!ex)continue;const cur=lastLog.get(ex.patient_id);if(!cur||l.done_date>cur)lastLog.set(ex.patient_id,l.done_date);}
    const idle=[];
    for(const p of patients){
      if(!p.user_id)continue; // ohne Login kann niemand abhaken
      const due=exercises.filter(e=>e.patient_id===p.id&&exPhase(e)==="active"&&localDateStr(new Date(e.created_at))<=sinceStr&&(!e.active_from||e.active_from<=sinceStr));
      if(due.length===0)continue;
      const last=lastLog.get(p.id)||null;
      if(last&&last>=sinceStr)continue;
      idle.push({patient:p,last,lastStr:last?fmt(last):"",exCount:due.length});
    }
    idle.sort((a,b)=>(a.last||"")<(b.last||"")?-1:1);
    return{pain,idle};
  })();

  const filteredOwnerExs=ownerExs.filter(ex=>{
    const cOk=filterCats.length===0||(ex.categories||[]).some(c=>filterCats.includes(c));
    const rOk=filterRegions.length===0||(ex.target_regions||[]).some(r=>filterRegions.includes(r));
    return cOk&&rOk;
  });
  const filteredTemplates=templates.filter(t2=>{
    const cOk=assignFilterCats.length===0||(t2.categories||[]).some(c=>assignFilterCats.includes(c));
    const rOk=assignFilterRegions.length===0||(t2.target_regions||[]).some(r=>assignFilterRegions.includes(r));
    return cOk&&rOk;
  });
  const getPatientExerciseInfo=(pid)=>{
    const exs=exercises.filter(e=>e.patient_id===pid);
    const count=exs.length;
    if(!count)return{count:0,lastDate:null,lastDateStr:""};
    const sorted=[...exs].sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
    const lastDate=new Date(sorted[0].created_at);
    const lastDateStr=lastDate.toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"numeric"});
    return{count,lastDate,lastDateStr};
  };
  const filteredPatients=patients.filter(p=>{
    const info=getPatientExerciseInfo(p.id);
    if(filterHasExercises&&info.count===0)return false;
    if(filterHasBefund&&!lacks("befund")&&!befundPatientIds.has(p.id))return false;
    const q=patientSearch.trim().toLowerCase();
    if(!q)return true;
    const badgeStr=info.count>0?`${info.count} übung ${info.lastDateStr}`:"";
    return (p.name||"").toLowerCase().includes(q)||(p.owner||"").toLowerCase().includes(q)||(p.breed||"").toLowerCase().includes(q)||badgeStr.toLowerCase().includes(q);
  });
  const filteredAssignPatients=patients.filter(p=>{
    const q=assignPatientSearch.trim().toLowerCase();
    return (p.name||"").toLowerCase().includes(q)||(p.owner||"").toLowerCase().includes(q);
  });
  const filteredUsers=userEmails.filter(u=>{
    const q=userSearch.trim().toLowerCase();
    return u.id!==practice.admin_user_id&&(u.email||"").toLowerCase().includes(q);
  });

  // Hinweis oben, wenn Daten fehlen oder nur der letzte Stand zu sehen ist (seit 110)
  const issueText=loadIssue.missing.length>0||(newsFailed&&!newsLoaded)?t.loadPartial:loadIssue.stale||newsFailed?t.loadStale:"";
  const noHist=lacks("history")||lacks("logs");
  const noPlans=lacks("plans")||lacks("templates"); // Pläne ohne Vorlagen hätten Übungen ohne Titel
  // Nicht gespeicherte Befunde auf diesem Gerät, für Patientenkarte und Abmelden (seit 110)
  const draftIds=isAdmin&&((view==="therapist"&&!befundPatient)||confirmLogout)?draftPatientIds():[];

  const patLabel=(p)=>`${p.avatar||""} ${p.name||""} - ${p.breed||""} - ${p.owner||""}`.trim();
  const getUserEmail=(uid)=>userEmails.find(u=>u.id===uid)?.email||null;

  const inp={width:"100%",padding:"11px 14px",borderRadius:10,border:`1.5px solid ${BORDER}`,fontSize:16,fontFamily:"'DM Sans',sans-serif",outline:"none",background:"white",color:"#102828",WebkitTextFillColor:"#102828",boxSizing:"border-box"};
  // Kompakter Datums-Style (seit 067): kleinere Schrift + minWidth:0, damit date-Inputs das Sheet nicht sprengen
  const dateInp={width:"100%",minWidth:0,padding:"8px 6px",borderRadius:9,border:`1.5px solid ${BORDER}`,fontSize:14,fontFamily:"'DM Sans',sans-serif",outline:"none",background:"white",color:"#102828",WebkitTextFillColor:"#102828",boxSizing:"border-box",textAlign:"center"};
  const SL=({text})=><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".7px",textTransform:"uppercase",marginBottom:7}}>{text}</div>;
  const SheetHeader=({title,onClose})=>(<div style={{position:"sticky",top:0,zIndex:10,background:"white",display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8,marginBottom:18,paddingBottom:12,borderBottom:`1px solid ${BORDER}`}}><div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,color:"#102828",flex:1}}>{title}</div><button onClick={onClose} style={{background:LIGHT,borderRadius:"50%",width:32,height:32,minWidth:32,minHeight:32,border:"none",cursor:"pointer",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="close" size={14} color={MUTED}/></button></div>);

  if(loadError)return <div style={{minHeight:"100vh",background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:14,padding:24,textAlign:"center"}}><Icon name="paw" size={48} color={BRAND}/><div style={{fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:700,color:DARK}}>{t.loadErrorTitle}</div><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,lineHeight:1.5,color:MUTED,maxWidth:320}}>{t.loadErrorText}</div><button className="btn" onClick={()=>window.location.reload()} style={{marginTop:6,padding:"12px 22px",borderRadius:12,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15,border:"none"}}>{t.loadErrorRetry}</button></div>;
  if(authLoading)return <div style={{minHeight:"100vh",background:`linear-gradient(160deg,${DARK},${BRAND})`,display:"flex",alignItems:"center",justifyContent:"center"}}><img src={practice.logo_url||"/favicon.png"} alt="" style={{height:60,objectFit:"contain"}}/></div>;
  if(isRecoveryMode)return <PasswordResetScreen lang={lang} practice={practice} onDone={()=>{sessionStorage.removeItem("_recovery");setIsRecoveryMode(false);window.location.hash="";}} />;
  if(!session)return <LoginScreen practice={practice||{logo_url:"",practice_name:"",practice_subtitle:"",therapist_email:"",privacy_url:"",imprint_url:""}}/>;
  if(loading)return <div style={{minHeight:"100vh",background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexDirection:"column",gap:12}}><Icon name="paw" size={48} color={BRAND}/><div style={{fontFamily:"'DM Sans',sans-serif",color:MUTED}}>Wird geladen...</div></div>;
  // Startpasswort muss vor der Nutzung geändert werden (seit 086) – vorher war es nur ein Hinweis-Banner
  if(mustChangePassword&&!isAdmin)return <PasswordResetScreen forced lang={lang} practice={practice} email={session.user?.email||""} onLogout={signOutNow} onDone={()=>{setMustChangePassword(false);showToast("success",t.pwChanged);}} />;

  return (
    <div style={{fontFamily:"Georgia,serif",minHeight:"100vh",background:LIGHT,color:"#102828"}} onClick={()=>setLangOpen(false)}>
      <style>{`
        *{box-sizing:border-box;margin:0;padding:0;}
        body{-webkit-text-size-adjust:100%;}
        .btn{cursor:pointer;border:none;transition:all .18s;background:none;}
        .date-field::-webkit-date-and-time-value{text-align:left;}
        .btn:hover{opacity:.85;}
        .card{background:white;border-radius:16px;box-shadow:0 2px 16px ${BRAND}1A;text-align:left;}
        .ex-card{transition:all .18s;cursor:pointer;}
        .ex-card:hover{transform:translateY(-2px);box-shadow:0 8px 24px ${BRAND}2E;}
        .tag{display:inline-block;padding:3px 9px;border-radius:20px;font-size:11px;font-weight:600;font-family:'DM Sans',sans-serif;}
        input,textarea,select{font-family:'DM Sans',sans-serif;outline:none;-webkit-text-fill-color:#102828;color:#102828;font-size:16px;}
        input:focus,textarea:focus,select:focus{border-color:${BRAND}!important;box-shadow:0 0 0 3px ${BRAND}26;}
        .overlay{position:fixed;inset:0;background:rgba(16,40,40,0.55);z-index:100;display:flex;align-items:flex-end;justify-content:center;}
        .sheet{background:white;border-radius:24px 24px 0 0;width:100%;max-width:480px;max-height:90vh;overflow-y:auto;padding:24px 20px 40px;}
        .pbar{height:8px;background:rgba(255,255,255,0.2);border-radius:99px;overflow:hidden;}
        .pfill{height:100%;border-radius:99px;background:linear-gradient(90deg,${ACCENT},#ffffff88);transition:width .6s ease;}
        .nav-tab{padding:9px 0;font-size:12px;font-weight:600;cursor:pointer;font-family:'DM Sans',sans-serif;border:none;transition:all .18s;flex:1;display:flex;align-items:center;justify-content:center;gap:5px;}
        .practice-tab{flex:1;padding:13px 6px;margin-bottom:-2px;font-family:'DM Sans',sans-serif;font-size:11px;font-weight:700;display:flex;align-items:center;justify-content:center;gap:4px;}
        @media(max-width:379px){.practice-tab{flex-direction:column;gap:3px;padding:9px 2px;}}
        .tmpl-row{padding:10px 12px;border-radius:10px;cursor:pointer;border:2px solid transparent;display:flex;align-items:center;gap:10px;transition:all .15s;}
        .tmpl-row:hover{background:${LIGHT};}
        .tmpl-row.sel{border-color:${BRAND};background:${LIGHT};}
        .iBtn{width:32px;height:32px;border-radius:8px;display:flex;align-items:center;justify-content:center;cursor:pointer;border:none;flex-shrink:0;transition:all .15s;}
        .iBtn:hover{opacity:.8;}
        .mode-btn{flex:1;padding:9px 6px;border-radius:9px;font-size:11px;font-weight:700;cursor:pointer;font-family:'DM Sans',sans-serif;border:2px solid;transition:all .15s;display:flex;align-items:center;justify-content:center;gap:4px;}
        .repeat-box{width:32px;height:32px;border-radius:8px;border:2px solid;display:flex;align-items:center;justify-content:center;cursor:pointer;transition:all .2s;flex-shrink:0;}
        @keyframes toastIn{from{opacity:0;transform:translateY(-12px);}to{opacity:1;transform:translateY(0);}}
      `}</style>

      {/* TOASTS (seit 058) */}
      {toasts.length>0&&(
        <div style={{position:"fixed",top:"calc(env(safe-area-inset-top) + 12px)",left:"50%",transform:"translateX(-50%)",zIndex:300,display:"flex",flexDirection:"column",gap:8,width:"calc(100% - 28px)",maxWidth:452}}>
          {toasts.map(t2=>(
            <div key={t2.id} style={{display:"flex",alignItems:"flex-start",gap:10,background:t2.type==="error"?"#C0392B":"#E8F5E9",color:t2.type==="error"?"white":"#2E7D32",borderRadius:12,padding:"12px 14px",boxShadow:"0 6px 20px rgba(0,0,0,0.25)",animation:"toastIn .25s ease"}}>
              <div style={{flexShrink:0,marginTop:1}}><Icon name={t2.type==="error"?"info":"check"} size={16} color={t2.type==="error"?"white":"#2E7D32"}/></div>
              <div style={{flex:1,fontFamily:"'DM Sans',sans-serif",fontSize:13,lineHeight:1.45}}>{t2.message}</div>
              {t2.type==="error"&&(
                <button onClick={()=>dismissToast(t2.id)} style={{background:"rgba(255,255,255,0.15)",border:"none",borderRadius:"50%",width:24,height:24,minWidth:24,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",flexShrink:0}}>
                  <Icon name="close" size={11} color="white"/>
                </button>
              )}
            </div>
          ))}
        </div>
      )}

      {/* HEADER */}
      <div style={{background:DARK,position:"sticky",top:0,zIndex:20}}>
        <div style={{maxWidth:480,margin:"0 auto"}}>
          <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",padding:"12px 16px 10px"}}>
            <div style={{display:"flex",alignItems:"center",gap:10}}>
              <img src={practice.logo_url||"/favicon.png"} alt={practice.practice_name} style={{height:36,objectFit:"contain"}}/>
              <div>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:LIGHT,lineHeight:1.1}}>{practice.practice_name}</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:9,color:ACCENT,letterSpacing:"0.3px"}}>{practice.practice_subtitle||""}</div>
              </div>
            </div>
            <div style={{display:"flex",gap:6,alignItems:"center"}}>
              {(
                <button className="btn" aria-label={t.newsTitle} onClick={openNews} style={{position:"relative",background:NAV_BG,borderRadius:9,padding:"7px 9px",display:"flex"}}>
                  <Icon name="bell" size={15} color={ACCENT}/>
                  {newsUnread&&<span style={{position:"absolute",top:4,right:5,width:8,height:8,borderRadius:"50%",background:"#E53935",boxShadow:`0 0 0 2px ${NAV_BG}`}}/>}
                </button>
              )}
              <div style={{position:"relative"}} onClick={e=>e.stopPropagation()}>
                <button className="btn" onClick={()=>setLangOpen(o=>!o)} style={{display:"flex",alignItems:"center",background:NAV_BG,borderRadius:9,padding:"7px 9px"}}>
                  <Icon name="lang" size={15} color={ACCENT}/>
                </button>
                {langOpen&&<div style={{position:"absolute",right:0,top:"calc(100% + 6px)",background:"white",borderRadius:12,boxShadow:"0 8px 24px rgba(0,0,0,0.15)",overflow:"hidden",minWidth:140,zIndex:50}}>
                  {[["de","🇩🇪 Deutsch"],["en","🇬🇧 English"],["es","🇪🇸 Español"]].map(([l,label])=>(
                    <button key={l} className="btn" onClick={()=>{setLang(l);setLangOpen(false);}} style={{width:"100%",padding:"11px 16px",textAlign:"left",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:l===lang?700:400,color:l===lang?BRAND:"#102828",background:l===lang?LIGHT:"white",display:"block"}}>{label}</button>
                  ))}
                </div>}
              </div>
              <button className="btn" aria-label={t.logoutConfirm} onClick={()=>setConfirmLogout(true)} style={{background:NAV_BG,borderRadius:9,padding:"7px 9px",display:"flex"}}>
                <Icon name="logout" size={15} color={ACCENT}/>
              </button>
            </div>
          </div>
          <div style={{display:"flex",background:NAV_BG}}>
            {[["owner","home",isAdmin?"Vorschau":t.navOwner],...(isAdmin?[["therapist","practice",t.navTherapist]]:[["profile","profile",t.navProfile]]),["info","info",t.navInfo],...(isAdmin?[["admin","profile",t.navAdmin]]:[])].map(([v,ic,lb])=>(
              <button key={v} className="nav-tab" onClick={()=>startTransition(()=>setView(v))} style={{background:view===v?"white":"transparent",color:view===v?DARK:"rgba(255,255,255,0.75)",borderRadius:view===v?"10px 10px 0 0":0,marginTop:view===v?3:0}}>
                <Icon name={ic} size={14} color={view===v?DARK:"rgba(255,255,255,0.75)"}/>{lb}
              </button>
            ))}
          </div>
        </div>
      </div>

      {/* HINWEIS BEI LADEFEHLERN (seit 110) */}
      {issueText&&(
        <div style={{maxWidth:480,margin:"0 auto",padding:"12px 14px 0"}}>
          <div role="status" style={{display:"flex",alignItems:"center",gap:10,background:"#F6E6E2",borderRadius:12,padding:"8px 8px 8px 12px"}}>
            <Icon name="info" size={16} color="#A8401A"/>
            <div style={{flex:1,fontFamily:"'DM Sans',sans-serif",fontSize:12.5,fontWeight:600,lineHeight:1.4,color:"#A8401A"}}>{issueText}</div>
            <button className="btn" onClick={retryLoad} disabled={retrying} style={{flexShrink:0,minHeight:40,padding:"0 12px",borderRadius:10,border:"1.5px solid #A8401A",color:"#A8401A",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700}}>{retrying?"...":t.loadErrorRetry}</button>
          </div>
        </div>
      )}

      {/* OWNER VIEW */}
      {view==="owner"&&(
        <div style={{maxWidth:480,margin:"0 auto",padding:"16px 14px 80px"}}>
          {!isAdmin&&pushChecked&&!newsPushEnabled&&!newsPromptSnoozed&&(typeof Notification==="undefined"||Notification.permission!=="denied")&&(
            <div className="card" style={{padding:"14px 16px",marginBottom:12,border:`1.5px solid ${BRAND}`}}>
              <div style={{display:"flex",gap:10,alignItems:"flex-start",marginBottom:12}}>
                <div style={{width:36,height:36,borderRadius:10,background:BRAND+"18",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="bell" size={18} color={BRAND}/></div>
                <div style={{flex:1}}>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:DARK,marginBottom:3}}>{t.newsPromptTitle}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12.5,color:MUTED,lineHeight:1.5}}>{t.newsPromptText}</div>
                </div>
              </div>
              <div style={{display:"flex",gap:8}}>
                <button className="btn" onClick={async()=>{await enablePush("news");}} disabled={newsPushLoading} style={{flex:1,padding:"11px",borderRadius:10,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>{newsPushLoading?"...":t.newsPromptYes}</button>
                <button className="btn" onClick={snoozeNewsPrompt} style={{flex:1,padding:"11px",borderRadius:10,background:"white",border:`1.5px solid ${BORDER}`,color:MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>{t.newsPromptLater}</button>
              </div>
            </div>
          )}
          {isAdmin&&(
            <>
              <div style={{background:BRAND+"18",border:`1.5px solid ${BRAND}`,borderRadius:12,padding:"10px 14px",marginBottom:10,display:"flex",alignItems:"center",gap:8}}>
                <Icon name="info" size={15} color={BRAND}/>
                <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:MID}}>{t.adminPreviewHint}</span>
              </div>
              <SearchInput value={ownerSearch} onChange={setOwnerSearch} placeholder="Besitzer oder Patient suchen..."/>
            </>
          )}
          {/* Owner name greeting */}
          {ownerPatient&&(()=>{
            const h=new Date().getHours();
            const greet=h<12?t.greetMorning:h<18?t.greetDay:t.greetEvening;
            return(
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK,marginBottom:12}}>
                {greet}{(ownerPatient.owner||"").trim()?`, ${ownerPatient.owner}`:""}!
              </div>
            );
          })()}

          {(()=>{
            const visiblePts=isAdmin&&ownerSearch
              ?patients.filter(p=>{const q=ownerSearch.trim().toLowerCase();return (p.name||"").toLowerCase().includes(q)||(p.owner||"").toLowerCase().includes(q);})
              :patients;
            if(isAdmin&&ownerSearch&&visiblePts.length===1&&ownerPatient?.id!==visiblePts[0].id){
              setOwnerPatient(visiblePts[0]);setFilterCats([]);setFilterRegions([]);setVerlaufSelectedWeek(null);
            }
            return visiblePts.length>1&&(
              <div style={{marginBottom:12}}>
                <CustomSelect value={ownerPatient?.id||""} onChange={e=>{setOwnerPatient(patients.find(p=>p.id===e.target.value)||null);setFilterCats([]);setFilterRegions([]);setVerlaufSelectedWeek(null);}}>
                  {visiblePts.map(p=><option key={p.id} value={p.id}>{patLabel(p)}</option>)}
                </CustomSelect>
              </div>
            );
          })()}

          {!ownerPatient?(
            <div className="card" style={{padding:28,textAlign:"center",color:MUTED}}>
              <div style={{display:"flex",justifyContent:"center",marginBottom:10}}><Icon name="paw" size={44} color={ACCENT}/></div>
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:600}}>{t.noPatient}</div>
            </div>
          ):(<>
            {/* ── Dankestext wenn alles erledigt ── */}
            {allDone&&(
              <div style={{background:`linear-gradient(135deg,#0F3D2E 0%,${DARK} 100%)`,borderRadius:16,padding:"14px 16px",marginBottom:10,display:"flex",alignItems:"center",gap:12,boxShadow:"0 4px 16px rgba(30,74,75,0.3)"}}>
                <div style={{fontSize:36,lineHeight:1,flexShrink:0}}>{ownerPatient.avatar||"🐕"}</div>
                <div>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:17,fontWeight:700,color:"#6EE7B7",marginBottom:2}}>{t.allDoneShort}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:"#B8E8E8"}}>{t.saysThanks(ownerPatient.name)}</div>
                </div>
                <div style={{marginLeft:"auto",flexShrink:0}}>
                  <Icon name="check" size={22} color="#6EE7B7"/>
                </div>
              </div>
            )}
            {/* ── Mobilitäts-Check fällig (seit 066) ── */}
            {surveyDueFor(ownerPatient)&&(
              <div className="card" style={{padding:"14px 16px",marginBottom:10,border:`1.5px solid ${BRAND}`,background:LIGHT}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:DARK,marginBottom:4}}>{t.surveyCardTitle(ownerPatient.name)}</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12.5,color:MUTED,marginBottom:10}}>{t.surveyCardText}</div>
                <button className="btn" onClick={()=>{setSurveyAnswers({});setSurveySheet(true);}} style={{background:BRAND,color:"#102828",borderRadius:10,padding:"10px 16px",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,display:"inline-flex",alignItems:"center",gap:6}}>
                  <Icon name="check" size={14} color="#102828"/>{t.surveyStart}
                </button>
              </div>
            )}
            {/* ── Stat tiles ── */}
            <div style={{display:"grid",gridTemplateColumns:"1fr 1fr",gap:10,marginBottom:10}}>
              {/* Tile 1: Wochenfortschritt */}
              <div style={{background:`linear-gradient(135deg,${DARK} 0%,${MID} 100%)`,borderRadius:16,padding:"16px 14px 14px",boxShadow:"0 4px 16px rgba(30,74,75,0.25)",display:"flex",flexDirection:"column",justifyContent:"space-between",minHeight:120}}>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start"}}>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:10,color:ACCENT,letterSpacing:"1px",textTransform:"uppercase"}}>{t.thisWeek}</div>
                  <div style={{fontSize:22,lineHeight:1}}>{ownerPatient.avatar||"🐕"}</div>
                </div>
                <div>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:42,fontWeight:700,color:"white",lineHeight:1}}>{lacks("logs")?"–":doneCount}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:allDone?"#6EE7B7":ACCENT,marginTop:3,fontWeight:allDone?700:400}}>
                    {lacks("logs")?t.notLoaded:allDone?t.allDoneShort:t.ofExercises(totalCount)}
                  </div>
                </div>
                <div style={{marginTop:10,height:4,borderRadius:99,background:"rgba(255,255,255,0.15)"}}>
                  <div style={{height:"100%",borderRadius:99,background:allDone?"#6EE7B7":ACCENT,width:`${progress}%`,transition:"width .5s ease"}}/>
                </div>
              </div>
              {/* Tile 2: Streak */}
              <div style={{background:`linear-gradient(135deg,${MID} 0%,${BRAND} 100%)`,borderRadius:16,padding:"16px 14px 14px",boxShadow:`0 4px 16px ${BRAND}40`,display:"flex",flexDirection:"column",justifyContent:"space-between",minHeight:120}}>
                <div style={{display:"flex",alignItems:"center",gap:5}}>
                  <Icon name="star" size={12} color="#FBBF24"/>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:10,color:LIGHT,letterSpacing:"1px",textTransform:"uppercase"}}>{t.streakLabel}</div>
                </div>
                <div>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:42,fontWeight:700,color:"white",lineHeight:1}}>
                    {noHist?"–":streak>0?streak:"—"}
                  </div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:LIGHT,marginTop:3}}>
                    {noHist?t.notLoaded:streak===1?t.streakDay:streak>1?t.streakDays:t.streakNone}
                  </div>
                </div>
                <div style={{marginTop:10,display:"flex",gap:3}}>
                  {Array.from({length:8}).map((_,i)=>(
                    <div key={i} style={{flex:1,height:4,borderRadius:99,background:!noHist&&streak>0&&i<(streak%8||8)?"rgba(255,255,255,0.75)":"rgba(255,255,255,0.2)"}}/>
                  ))}
                </div>
              </div>
            </div>
            {/* ── 16-Wochen Kalender ── */}
            {!noHist&&<div style={{background:PALE,borderRadius:14,marginBottom:14,overflow:"hidden",border:`1px solid ${LIGHT}`}}>
              <button className="btn" onClick={()=>setCalendarOpen(o=>!o)} style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"space-between",padding:"10px 14px",gap:4}}>
                <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,letterSpacing:"0.8px",textTransform:"uppercase",fontWeight:600}}>{t.last28}</span>
                <Icon name="chevdown" size={12} color={MID}/>
              </button>
              {calendarOpen&&(
                <div style={{padding:"0 14px 12px"}}>
                  <div style={{display:"grid",gridTemplateColumns:"repeat(8,1fr)",gap:4,marginBottom:6}}>
                    {calendarWeeks.map(({mondayStr,isCurrentWeek,success})=>(
                      <div key={mondayStr} style={{height:22,borderRadius:6,background:success?BRAND:isCurrentWeek?ACCENT+"40":LIGHT,outline:isCurrentWeek?`2px solid ${ACCENT}`:"none",outlineOffset:1}}/>
                    ))}
                  </div>
                  <div style={{display:"flex",justifyContent:"space-between",fontFamily:"'DM Sans',sans-serif",fontSize:10,color:MUTED}}>
                    <span>{t.calAgo}</span>
                    <span>{t.calToday}</span>
                  </div>
                  <div style={{display:"flex",gap:14,flexWrap:"wrap",marginTop:8,fontFamily:"'DM Sans',sans-serif",fontSize:10.5,color:MUTED}}>
                    <span style={{display:"inline-flex",alignItems:"center",gap:5}}><span style={{width:12,height:12,borderRadius:4,background:BRAND,display:"inline-block"}}/>{t.calLegendDone}</span>
                    <span style={{display:"inline-flex",alignItems:"center",gap:5}}><span style={{width:10,height:10,borderRadius:4,background:ACCENT+"40",outline:`2px solid ${ACCENT}`,display:"inline-block",margin:"0 2px"}}/>{t.calLegendCurrent}</span>
                  </div>
                </div>
              )}
            </div>}

            <div style={{display:"flex",gap:8,marginBottom:12}}>
              <FilterDropdown label={t.filterCategory} icon="filter" options={CATEGORIES} selected={filterCats} onChange={setFilterCats} color={BRAND} labelFn={tCat}/>
              <FilterDropdown label={t.filterRegion} icon="target" options={TARGET_REGIONS} selected={filterRegions} onChange={setFilterRegions} color={MID} labelFn={tReg}/>
            </div>

            {filteredOwnerExs.length===0&&<div className="card" style={{padding:20,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{ownerExs.length>0?t.noFilterMatch:t.noExercises}</div>}

            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              {filteredOwnerExs.map(ex=>{
                const rc=ex.repeat_count||1;
                const doneNow=getDoneCountThisWeek(ex.id);
                const fullyDone=doneNow>=rc;
                const phase=exPhase(ex);
                return(
                  <div key={ex.id} className="card ex-card" onClick={()=>setSelectedExercise(ex)} style={{padding:"14px",opacity:fullyDone||phase!=="active"?0.6:1}}>
                    <div style={{display:"flex",gap:12,alignItems:"center"}}>
                      {ex.image_url?<img src={ex.image_url} alt={ex.title} style={{width:50,height:50,borderRadius:12,objectFit:"contain",flexShrink:0,background:LIGHT,padding:2}}/>
                        :<div style={{width:50,height:50,borderRadius:12,background:BRAND+"18",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="paw" size={22} color={BRAND}/></div>}
                      <div style={{flex:1,minWidth:0}}>
                        <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:600,lineHeight:1.3,textDecoration:fullyDone?"line-through":"none",color:fullyDone?ACCENT:"#102828",marginBottom:5}}>{exT(ex,"title")}</div>
                        <div style={{display:"flex",gap:5,flexWrap:"wrap",marginBottom:7}}>
                          {phase==="upcoming"&&<span className="tag" style={{background:ACCENT+"30",color:DARK,fontWeight:700}}>{t.phaseFrom(fmtShortDate(ex.active_from))}</span>}
                          {phase==="ended"&&<span className="tag" style={{background:LIGHT,color:MUTED,fontWeight:700}}>{t.phaseEnded}</span>}
                          {(ex.categories||[]).slice(0,2).map(c=><span key={c} className="tag" style={{background:BRAND+"20",color:BRAND}}>{tCat(c)}</span>)}
                          <span className="tag" style={{background:(difficultyColor[ex.difficulty]||BRAND)+"20",color:difficultyColor[ex.difficulty]||BRAND}}>{tDiff(ex.difficulty)}</span>
                          <span className="tag" style={{background:LIGHT,color:MUTED}}>⏱ {ex.duration}</span>
                        </div>
                        {/* Repeat checkboxes */}
                        <div style={{display:"flex",alignItems:"center",gap:8,flexWrap:"wrap"}} onClick={e=>e.stopPropagation()}>
                          <Icon name="repeat" size={13} color={MUTED}/>
                          <div style={{display:"flex",gap:8,flexWrap:"wrap",flex:1,minWidth:0}}>
                            {Array.from({length:rc}).map((_,i)=>{
                              const checked=i<doneNow;
                              return(
                                <button key={i} className="repeat-box" onClick={e=>{e.stopPropagation();toggleRepeat(ex.id,rc,checked?"remove":"add");}}
                                  style={{borderColor:checked?BRAND:BORDER,background:checked?BRAND:"white",width:44,height:44,borderRadius:12,cursor:phase==="active"?"pointer":"default",opacity:phase==="active"&&!lacks("logs")?1:0.45}}>
                                  {checked&&<Icon name="check" size={20} color="white"/>}
                                </button>
                              );
                            })}
                          </div>
                          <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>{lacks("logs")?"–":doneNow}/{rc}× {t.thisWeekShort}</span>
                        </div>
                        {/* Feedback button + latest feedback indicator */}
                        <div style={{display:"flex",alignItems:"center",gap:6,marginTop:7}} onClick={e=>e.stopPropagation()}>
                          <button className="btn" onClick={e=>{e.stopPropagation();const fb=getTodaysFeedback(ex.id);setFeedbackSheet(ex);setFeedbackPain(fb?.pain_level||0);setFeedbackComment(fb?.comment||"");}}
                            style={{display:"flex",alignItems:"center",gap:4,background:LIGHT,borderRadius:8,padding:"4px 10px",fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:600,color:MUTED,border:`1px solid ${BORDER}`}}>
                            <Icon name="info" size={12} color={MUTED}/> {t.reportSymptom}
                          </button>
                          {(()=>{const fb=getLatestFeedback(ex.id);return fb?(<span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:PAIN_COLORS[fb.pain_level],fontWeight:600}}>● {t.painLabels[fb.pain_level]}</span>):null;})()}
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </>)}
        </div>
      )}

      {/* PROFILE VIEW */}
      {view==="profile"&&!isAdmin&&(
        <div style={{maxWidth:480,margin:"0 auto",padding:"16px 14px 80px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK,marginBottom:4}}>{t.navProfile}</div>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:20}}>
            {ownerPatient?.owner||""}
          </div>

          {/* Push notifications card */}
          {(()=>{
            const isIOS=/iPad|iPhone|iPod/.test(navigator.userAgent)&&!window.MSStream;
            const isRunningAsPWA=isPWA();
            const showIOSHint=isIOS&&!isRunningAsPWA;
            return(
          <div className="card" style={{padding:"18px 20px",marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}>
              <div style={{width:40,height:40,borderRadius:12,background:pushEnabled?BRAND+"18":LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <Icon name={pushEnabled?"bell":"belloff"} size={20} color={pushEnabled?BRAND:MUTED}/>
              </div>
              <div style={{flex:1}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:DARK}}>{t.reminders}</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginTop:1}}>
                  {pushEnabled?t.reminderActive:t.reminderInactive}
                </div>
              </div>
            </div>

            {showIOSHint&&(
              <div style={{background:"#FFF8E1",border:"1.5px solid #FFB300",borderRadius:12,padding:"12px 14px",marginBottom:14}}>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:700,color:"#E65100",marginBottom:4}}>{t.iosNotInstalled}</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"#5D4037",lineHeight:1.6}}>
                  {t.iosInstallHint}<br/>
                  <strong>{t.iosInstallStep}</strong><br/>
                  {t.iosInstallAfter}
                </div>
              </div>
            )}

            {pushEnabled&&(
              <div style={{background:LIGHT,borderRadius:12,padding:"14px 16px",marginBottom:14}}>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".7px",textTransform:"uppercase",marginBottom:10}}>{t.reminderTime}</div>
                <div style={{display:"flex",alignItems:"center",gap:12}}>
                  <div style={{display:"flex",alignItems:"center",gap:8,flex:1,background:"white",borderRadius:10,border:`1.5px solid ${BRAND}`,padding:"10px 14px"}}>
                    <Icon name="clock" size={16} color={BRAND}/>
                    <input type="time" value={pushTime} onChange={e=>updatePushTime(e.target.value)}
                      style={{fontFamily:"'DM Sans',sans-serif",fontSize:16,fontWeight:600,color:DARK,border:"none",outline:"none",background:"transparent",WebkitTextFillColor:DARK,flex:1}}/>
                  </div>
                  {t.oclock&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED}}>{t.oclock}</div>}
                </div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:ACCENT,marginTop:8}}>
                  {t.reminderHint}
                </div>
              </div>
            )}

            <button className="btn" onClick={()=>pushEnabled?disablePush("reminders"):enablePush("reminders")} disabled={pushLoading}
              style={{width:"100%",padding:"13px",borderRadius:12,background:pushEnabled?"#FFE8E8":BRAND,color:pushEnabled?"#C0392B":"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
              <Icon name={pushEnabled?"belloff":"bell"} size={16} color={pushEnabled?"#C0392B":"#102828"}/>
              {pushLoading?"...":(pushEnabled?t.reminderDisable:t.reminderEnable)}
            </button>
          </div>
            );
          })()}

          {/* Neuigkeiten-Benachrichtigung (seit 096) */}
          <div className="card" style={{padding:"18px 20px",marginBottom:12}}>
            <div style={{display:"flex",alignItems:"center",gap:10,marginBottom:16}}>
              <div style={{width:40,height:40,borderRadius:12,background:newsPushEnabled?BRAND+"18":LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <Icon name={newsPushEnabled?"bell":"belloff"} size={20} color={newsPushEnabled?BRAND:MUTED}/>
              </div>
              <div style={{flex:1}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:DARK}}>{t.newsTitle}</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginTop:1}}>{newsPushEnabled?t.newsPushActive:t.newsPushInactive}</div>
              </div>
            </div>
            <button className="btn" onClick={()=>newsPushEnabled?disablePush("news"):enablePush("news")} disabled={newsPushLoading}
              style={{width:"100%",padding:"13px",borderRadius:12,background:newsPushEnabled?"#FFE8E8":BRAND,color:newsPushEnabled?"#C0392B":"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
              <Icon name={newsPushEnabled?"belloff":"bell"} size={16} color={newsPushEnabled?"#C0392B":"#102828"}/>
              {newsPushLoading?"...":(newsPushEnabled?t.newsPushDisable:t.newsPushEnable)}
            </button>
          </div>
        {/* Feedback + Delete Account */}
        <div style={{padding:"4px 0 8px",display:"flex",flexDirection:"column",gap:8}}>
          <button className="btn" onClick={()=>{setAppFeedbackText("");setShowAppFeedback(true);}}
            style={{width:"100%",padding:"12px",borderRadius:12,background:LIGHT,color:MID,fontFamily:"'DM Sans',sans-serif",fontWeight:600,fontSize:13,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
            <Icon name="mail" size={15} color={MID}/>{t.feedbackTitle}
          </button>
        </div>

        {/* Termin buchen */}
        <a href={practice.booking_url||"#"} target="_blank"
          style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,width:"100%",padding:"13px",borderRadius:12,background:DARK,color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,textDecoration:"none",boxSizing:"border-box",marginBottom:8}}>
          <Icon name="clock" size={16} color="white"/>{t.bookAppointment}
        </a>
        {/* Legal + Konto löschen links */}
        <div style={{textAlign:"center",padding:"8px 0 16px",display:"flex",justifyContent:"center",gap:20,flexWrap:"wrap"}}>
          <a href={practice.privacy_url||"#"} target="_blank" style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,opacity:.65,textDecoration:"none"}}>{t.privacyLink}</a>
          <a href={practice.imprint_url||"#"} target="_blank" style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,opacity:.65,textDecoration:"none"}}>{t.imprintLink}</a>
          <button onClick={()=>{setDeleteConfirmText("");setShowDeleteAccount(true);}} style={{background:"none",border:"none",cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,opacity:.65,padding:0,textDecoration:"none"}}>{t.deleteAccount}</button>
        </div>
        <div style={{textAlign:"center",padding:"4px 0 8px",fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,opacity:.65,letterSpacing:".3px"}}>Made with Love in Berlin · v{APP_VERSION}</div>
      </div>
      )}

      {/* THERAPIST VIEW */}
      {view==="therapist"&&isAdmin&&befundPatient&&(
        <div style={{maxWidth:480,margin:"0 auto"}}>
          <Befundung
            patient={befundPatient}
            practice={practice}
            colors={{BRAND,DARK,MID,LIGHT,BORDER,MUTED}}
            Icon={Icon}
            showToast={showToast}
            printParts={befundPrintParts}
            onClose={()=>{const bid=befundPatient?.id;setBefundPatient(null);loadBefundPatientIds(practice?.id);if(nextStepsPid&&bid===nextStepsPid)setSheet("nextSteps");}}
            onReportModeChange={(mode)=>{setPatients(prev=>prev.map(x=>x.id===befundPatient.id?{...x,report_mode:mode}:x));setBefundPatient(bp=>({...bp,report_mode:mode}));}}
          />
        </div>
      )}

      {view==="therapist"&&isAdmin&&!befundPatient&&(
        <div style={{maxWidth:480,margin:"0 auto",padding:"0 0 80px"}}>
          <div style={{display:"flex",gap:0,background:"white",borderBottom:`2px solid ${LIGHT}`,padding:"0 14px"}}>
            {[["patients","user","Patienten"],["exercises","tip","Übungen"],["plans","star","Pläne"],["assign","assign","Zuweisen"],["education","info","Wissen"]].map(([tab,ic,lb])=>(
              <button key={tab} className="btn practice-tab" onClick={()=>{if(tab==="education")setEduTab("assign");setPracticeTab(tab);}} style={{color:practiceTab===tab?BRAND:MUTED,borderBottom:practiceTab===tab?`2px solid ${BRAND}`:"2px solid transparent"}}>
                <Icon name={ic} size={13} color={practiceTab===tab?BRAND:MUTED}/>{lb}
              </button>
            ))}
          </div>

          {practiceTab==="patients"&&(
            <div style={{padding:"16px 14px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK}}>Patienten</div>
                <button className="btn" onClick={()=>{setNewPatient(EMPTY_PATIENT);setNewAccountMode("new");setSheet("addPatient");}} style={{background:BRAND,color:"#102828",borderRadius:10,padding:"9px 14px",fontSize:12,fontFamily:"'DM Sans',sans-serif",fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
                  <Icon name="plus" size={14} color="#102828"/> Neuer Patient
                </button>
              </div>
              {!lacks("feedback")&&!noHist&&<AlertsCard pain={alertData.pain} idle={alertData.idle} onOpen={openHistory}/>}
              <SearchInput value={patientSearch} onChange={setPatientSearch} placeholder="Patient, Besitzer oder Rasse suchen..."/>
              <div onClick={()=>setFilterHasExercises(v=>!v)} style={{display:"flex",alignItems:"center",gap:8,marginBottom:10,cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,userSelect:"none"}}>
                <div style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${filterHasExercises?BRAND:BORDER}`,background:filterHasExercises?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,transition:"background .15s,border-color .15s"}}>
                  {filterHasExercises&&<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>}
                </div>
                Nur Patienten mit Übungen
              </div>
              {!lacks("befund")&&<div onClick={()=>setFilterHasBefund(v=>!v)} style={{display:"flex",alignItems:"center",gap:8,marginBottom:10,cursor:"pointer",fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,userSelect:"none"}}>
                <div style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${filterHasBefund?BRAND:BORDER}`,background:filterHasBefund?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,transition:"background .15s,border-color .15s"}}>
                  {filterHasBefund&&<svg width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round"><polyline points="20 6 9 17 4 12"/></svg>}
                </div>
                Nur Patienten mit Befund
              </div>}
              <div style={{display:"flex",flexDirection:"column",gap:10}}>
                {filteredPatients.map(p=>{
                  const userEmail=getUserEmail(p.user_id);
                  const info=getPatientExerciseInfo(p.id);
                  const patExs=exercises.filter(e=>e.patient_id===p.id).sort((a,b)=>new Date(b.created_at)-new Date(a.created_at));
                  return(
                    <PatientCard
                      key={p.id}
                      p={p}
                      userEmail={userEmail}
                      info={info}
                      patExs={patExs}
                      onPrint={()=>printExercisePlan(p)}
                      onMail={()=>openPlanMail(p,null)}
                      onEdit={()=>{setEditPatientData({...p});setEditAccountMode(p.user_id?"existing":"none");setResetEmailSent(false);setSheet("editPatient");}}
                      onDelete={()=>{setSheetData(p);setSheet("confirmDeletePt");}}
                      onHistory={()=>openHistory(p)}
                      onBefund={()=>{setBefundPatient(p);window.scrollTo(0,0);}}
                      missBefund={!lacks("befund")&&isRecentPatient(p)&&!befundPatientIds.has(p.id)}
                      hasDraft={draftIds.includes(p.id)}
                      missEdu={!lacks("sheets")&&isRecentPatient(p)&&!p.edu_not_needed&&sheetAssignedIds(p.id).length===0}
                      onEdu={()=>{setEduOnlyWithSheets(false);setEduAssignPatient(p);setEduTab("assign");setPracticeTab("education");window.scrollTo(0,0);}}
                    />
                  );
                })}
                {filteredPatients.length===0&&<div className="card" style={{padding:20,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{patientSearch?"Keine Patienten gefunden.":"Noch keine Patienten angelegt."}</div>}
              </div>
            </div>
          )}

          {practiceTab==="exercises"&&(
            <div style={{padding:"16px 14px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK}}>Übungsvorlagen</div>
                <button className="btn" onClick={()=>{setNewTemplate(EMPTY_TEMPLATE);setSheet("addTemplate");}} style={{background:BRAND,color:"#102828",borderRadius:10,padding:"9px 14px",fontSize:12,fontFamily:"'DM Sans',sans-serif",fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
                  <Icon name="plus" size={14} color="#102828"/> Neue Übung
                </button>
              </div>
              <div style={{marginBottom:12}}>
                <SearchInput value={templateSearch} onChange={setTemplateSearch} placeholder="Übung suchen..."/>
              </div>
              {(()=>{const q=templateSearch.trim().toLowerCase();const filteredTmpls=q?templates.filter(t=>(t.title||"").toLowerCase().includes(q)||(t.categories||[]).some(c=>c.toLowerCase().includes(q))):templates;return(<div id="templateList" style={{display:"flex",flexDirection:"column",gap:8}}>
                {filteredTmpls.map(tmpl=>(
                  <div key={tmpl.id} className="card" style={{padding:"12px 14px",display:"flex",gap:10,alignItems:"center",cursor:"pointer"}} onClick={()=>{templateListScrollRef.current=window.scrollY;setViewTemplateData(tmpl);}}>
                    {tmpl.image_url?<img src={tmpl.image_url} alt={tmpl.title} style={{width:42,height:42,borderRadius:9,objectFit:"contain",flexShrink:0,background:LIGHT,padding:2}}/>
                      :<div style={{width:42,height:42,borderRadius:9,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="paw" size={18} color={ACCENT}/></div>}
                    <div style={{flex:1,minWidth:0}}>
                      <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:600,color:"#102828"}}>{tmpl.title}</div>
                      <div style={{display:"flex",gap:5,marginTop:4,flexWrap:"wrap"}}>
                        {(tmpl.categories||[]).map(c=><span key={c} className="tag" style={{background:BRAND+"18",color:BRAND}}>{c}</span>)}
                        <span className="tag" style={{background:(difficultyColor[tmpl.difficulty]||BRAND)+"18",color:difficultyColor[tmpl.difficulty]||BRAND}}>{tmpl.difficulty}</span>
                        {tmpl.is_starter&&<span className="tag" style={{background:"#F0F0F0",color:"#888"}}>Vorlage</span>}
                      </div>
                    </div>
                    <div style={{display:"flex",gap:5}} onClick={e=>e.stopPropagation()}>
                      {(!tmpl.is_starter||practice.slug==="fitfundog")&&<button className="iBtn" onClick={()=>{setEditTemplateData({...tmpl,_origTitle:tmpl.title,instructions:tmpl.instructions?.length?tmpl.instructions:[""]});setPropagateTemplateUpdate(true);setPropagateStarterUpdate(false);setSheet("editTemplate");}} style={{background:BRAND+"20"}}><Icon name="edit" size={14} color={MID}/></button>}
                      {!tmpl.is_starter&&<button className="iBtn" title="Kopieren" onClick={()=>{setNewTemplate({title:"Kopie "+tmpl.title,categories:tmpl.categories||[],target_regions:tmpl.target_regions||[],difficulty:tmpl.difficulty||"Leicht",description:tmpl.description||"",instructions:tmpl.instructions?.length?[...tmpl.instructions]:[""],image_url:tmpl.image_url||"",video_url:tmpl.video_url||"",is_starter:false});setSheet("addTemplate");}} style={{background:BRAND+"10"}}><Icon name="copy" size={14} color={MID}/></button>}
                      <button className="iBtn" onClick={()=>{setSheetData(tmpl);setSheet("confirmDeleteTmpl");}} style={{background:"#FFE8E8"}}><Icon name="trash" size={14} color="#C0392B"/></button>
                    </div>
                  </div>
                ))}
                {templates.length===0&&!q&&<div className="card" style={{padding:24,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{lacks("templates")?t.notLoaded:"Noch keine Übungsvorlagen erstellt."}</div>}
                {filteredTmpls.length===0&&q&&<div className="card" style={{padding:24,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>Keine Treffer.</div>}
              </div>);})()}
            </div>
          )}

          {practiceTab==="plans"&&(
            <div style={{padding:"16px 14px"}}>
              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:14}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK}}>Behandlungspläne</div>
                <button className="btn" onClick={()=>{setNewPlan(EMPTY_PLAN);setPlanExerciseDraft([]);setSelectedPlanTemplate(null);setSheet("addPlan");}} style={{background:BRAND,color:"#102828",borderRadius:10,padding:"9px 14px",fontSize:12,fontFamily:"'DM Sans',sans-serif",fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
                  <Icon name="plus" size={14} color="#102828"/> Neuer Plan
                </button>
              </div>
              {(noPlans||planTemplates.length===0)&&<div className="card" style={{padding:24,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{noPlans?t.notLoaded:"Noch keine Behandlungspläne erstellt."}</div>}
              <div style={{display:"flex",flexDirection:"column",gap:10}}>
                {!noPlans&&planTemplates.map(plan=>{
                  const planExs=planTemplateExercises.filter(pe=>pe.plan_template_id===plan.id);
                  return(
                    <div key={plan.id} className="card" style={{padding:"14px 16px"}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"flex-start",gap:8,marginBottom:planExs.length>0?10:0}}>
                        <div style={{flex:1,minWidth:0}}>
                          <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:"#102828"}}>{plan.title}</div>
                          {plan.note&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginTop:3}}>{plan.note}</div>}
                          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:ACCENT,marginTop:4}}>{planExs.length} Übung{planExs.length!==1?"en":""}</div>
                        </div>
                        <div style={{display:"flex",gap:5,flexShrink:0}}>
                      <button className="btn" onClick={()=>printPlanTemplate(plan)} style={{background:"#E8F5E9",borderRadius:9,width:34,height:34,display:"flex",alignItems:"center",justifyContent:"center",cursor:"pointer",border:"none"}} title="Plan drucken">
                        <Icon name="print" size={14} color="#2E7D32"/>
                      </button>
                          <button className="iBtn" onClick={()=>{
                            setEditPlanData({...plan});
                            const draft=planExs.map(pe=>({exercise_template_id:pe.exercise_template_id,default_duration:pe.default_duration||"",default_repeat_count:pe.default_repeat_count||1,start_week:pe.start_week||"",end_week:pe.end_week||"",sort_order:pe.sort_order}));
                            setPlanExerciseDraft(draft);setSelectedPlanTemplate(null);setSheet("editPlan");
                          }} style={{background:BRAND+"20"}}><Icon name="edit" size={14} color={MID}/></button>
                          <button className="iBtn" onClick={()=>{setSheetData(plan);setSheet("confirmDeletePlan");}} style={{background:"#FFE8E8"}}><Icon name="trash" size={14} color="#C0392B"/></button>
                        </div>
                      </div>
                      {planExs.length>0&&(
                        <div style={{display:"flex",flexDirection:"column",gap:5}}>
                          {planExs.map((pe,idx)=>{
                            const tmpl=templates.find(t=>t.id===pe.exercise_template_id);
                            return(
                              <div key={pe.id||idx} style={{display:"flex",alignItems:"center",gap:8,background:LIGHT,borderRadius:9,padding:"7px 10px"}}>
                                {tmpl?.image_url?<img src={tmpl.image_url} alt={tmpl.title} style={{width:26,height:26,borderRadius:6,objectFit:"contain",flexShrink:0,background:"white",padding:1}}/>
                                  :<div style={{width:26,height:26,borderRadius:6,background:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="paw" size={12} color={ACCENT}/></div>}
                                <div style={{flex:1,minWidth:0}}>
                                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:"#102828",whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis"}}>{tmpl?.title||"Unbekannte Übung"}</div>
                                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>{pe.default_duration||"—"} · {pe.default_repeat_count||1}× pro Woche</div>
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {practiceTab==="assign"&&(
            <div style={{padding:"16px 14px"}}>
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK,marginBottom:12}}>Zuweisen</div>

              {/* Sub-Tabs */}
              <div style={{display:"flex",gap:6,marginBottom:16,background:"white",borderRadius:12,padding:4,boxShadow:"0 2px 12px rgba(95,184,185,0.08)"}}>
                {[["exercises","Einzelne Übung"],["plans","Behandlungsplan"]].map(([tab,label])=>(
                  <button key={tab} className="btn" onClick={()=>setAssignSubTab(tab)} style={{flex:1,padding:"9px 8px",borderRadius:9,background:assignSubTab===tab?BRAND:"transparent",color:assignSubTab===tab?"#102828":MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:12,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
                    <Icon name={tab==="exercises"?"assign":"star"} size={13} color={assignSubTab===tab?"#102828":MUTED}/>{label}
                  </button>
                ))}
              </div>

              {/* Sub-Tab: Einzelne Übung */}
              {assignSubTab==="exercises"&&(<>
                <div style={{marginBottom:14}}>
                  <SL text="Patient suchen & auswählen"/>
                  <PatientPicker patients={patients} value={selectedPatient} onSelect={setSelectedPatient}/>
                </div>
                {selectedPatient&&(<>
                  <div style={{display:"flex",gap:8,marginBottom:14}}>
                    <button className="btn" onClick={()=>setSheet("addExercise")} style={{flex:1,background:DARK,color:LIGHT,borderRadius:12,padding:"12px",fontSize:13,fontFamily:"'DM Sans',sans-serif",fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
                      <Icon name="assign" size={16} color={LIGHT}/> Übung zuweisen
                    </button>
                    <button className="iBtn" title="Übungsplan drucken" onClick={()=>printExercisePlan(selectedPatient)} style={{background:"#E8F5E9",width:44,height:44,borderRadius:12,flexShrink:0}}><Icon name="print" size={16} color="#2E7D32"/></button>
                    <button className="iBtn" title="Plan-Info per Mail senden" onClick={()=>openPlanMail(selectedPatient)} disabled={!getUserEmail(selectedPatient.user_id)} style={{background:getUserEmail(selectedPatient.user_id)?"#E3F2FD":"#F5F5F5",width:44,height:44,borderRadius:12,flexShrink:0,opacity:getUserEmail(selectedPatient.user_id)?1:0.4}}><Icon name="mail" size={16} color={getUserEmail(selectedPatient.user_id)?"#1565C0":"#aaa"}/></button>
                  </div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,textTransform:"uppercase",letterSpacing:".5px",marginBottom:10}}>{t.homeExercises(exForPatient(selectedPatient.id).length)}</div>
                  {exForPatient(selectedPatient.id).length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:ACCENT,textAlign:"center",padding:"12px 0"}}>{t.noExercisesYet}</div>}
                  <div style={{display:"flex",flexDirection:"column",gap:8}}>
                    {exForPatient(selectedPatient.id).map(ex=>{
                      const rc=ex.repeat_count||1;
                      const doneNow=getDoneCountThisWeek(ex.id);
                      const fullyDone=doneNow>=rc;
                      return(
                        <div key={ex.id} className="card" style={{padding:"11px 13px",display:"flex",gap:10,alignItems:"center",borderLeft:`4px solid ${fullyDone?BRAND:"#E0E0E0"}`,opacity:fullyDone?0.75:1}}>
                          {ex.image_url?<img src={ex.image_url} alt={ex.title} style={{width:38,height:38,borderRadius:8,objectFit:"contain",flexShrink:0,background:LIGHT,padding:2,cursor:"pointer"}} onClick={()=>setSelectedExercise(ex)}/>
                            :<div style={{width:38,height:38,borderRadius:8,background:fullyDone?BRAND+"20":LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:"pointer"}} onClick={()=>setSelectedExercise(ex)}><Icon name="paw" size={17} color={fullyDone?BRAND:ACCENT}/></div>}
                          <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>setSelectedExercise(ex)}>
                            <div style={{fontFamily:"'Playfair Display',serif",fontSize:13,fontWeight:600,color:fullyDone?MUTED:"#102828",textDecoration:fullyDone?"line-through":"none"}}>{exT(ex,"title")}</div>
                            <div style={{display:"flex",alignItems:"center",gap:5,marginTop:3}}>
                              {Array.from({length:rc}).map((_,i)=>(
                                <div key={i} style={{width:10,height:10,borderRadius:3,background:i<doneNow?BRAND:"#E0E0E0"}}/>
                              ))}
                              <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>{lacks("logs")?"–":doneNow}/{rc} · {ex.duration}</span>
                            </div>
                            {(()=>{const fb=getLatestFeedback(ex.id);return fb?(
                              <div style={{marginTop:5,display:"flex",alignItems:"center",gap:6}}>
                                <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:PAIN_COLORS[fb.pain_level]}}>● {t.painLabels[fb.pain_level]}</span>
                                <button className="btn" onClick={e=>{e.stopPropagation();setViewFeedbackEx(ex);}} style={{display:"flex",alignItems:"center",gap:3,background:LIGHT,borderRadius:6,padding:"2px 8px",fontFamily:"'DM Sans',sans-serif",fontSize:10,fontWeight:600,color:MUTED,border:`1px solid ${BORDER}`}}>
                                  <Icon name="info" size={10} color={MUTED}/> anzeigen
                                </button>
                              </div>
                            ):null;})()}
                          </div>
                          <button className="iBtn" onClick={()=>{setSheetData(ex);setSheet("confirmDeleteEx");}} style={{background:"#FFE8E8"}}><Icon name="trash" size={14} color="#C0392B"/></button>
                        </div>
                      );
                    })}
                  </div>
                </>)}
                {!selectedPatient&&<div className="card" style={{padding:24,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>Bitte zuerst einen Patienten auswählen.</div>}
              </>)}

              {/* Sub-Tab: Behandlungsplan */}
              {assignSubTab==="plans"&&(<>
                {/* 1. Patient suchen & auswählen */}
                <div style={{marginBottom:14}}>
                  <SL text="Patient suchen & auswählen"/>
                  <PatientPicker patients={patients} value={planAssignPatient} onSelect={p=>{setPlanAssignPatient(p);setPlanAssignState(null);}}/>
                </div>

                {planAssignPatient&&(<>
                  {/* 2. Plan auswählen */}
                  <div style={{marginBottom:14}}>
                    <SL text="Plan auswählen"/>
                    {noPlans||planTemplates.length===0
                      ?<div className="card" style={{padding:16,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{noPlans?t.notLoaded:"Noch keine Behandlungspläne erstellt."}</div>
                      :<div style={{display:"flex",flexDirection:"column",gap:6}}>
                        {planTemplates.map(plan=>{
                          const planExs=planTemplateExercises.filter(pe=>pe.plan_template_id===plan.id);
                          return(
                            <div key={plan.id} className="card" style={{padding:"11px 13px",cursor:"pointer",border:`2px solid ${planAssignState?.plan?.id===plan.id?BRAND:"transparent"}`,background:planAssignState?.plan?.id===plan.id?LIGHT:"white"}}
                              onClick={()=>{
                                const exItems=planExs.map(pe=>{
                                  const tmpl=templates.find(t=>t.id===pe.exercise_template_id);
                                  return{...pe,title:tmpl?.title||"",categories:tmpl?.categories||[],target_regions:tmpl?.target_regions||[],difficulty:tmpl?.difficulty||"Leicht",description:tmpl?.description||"",instructions:tmpl?.instructions||[],image_url:tmpl?.image_url||null,video_url:tmpl?.video_url||null,
                                    title_en:tmpl?.title_en||null,description_en:tmpl?.description_en||null,instructions_en:tmpl?.instructions_en||null,
                                    title_es:tmpl?.title_es||null,description_es:tmpl?.description_es||null,instructions_es:tmpl?.instructions_es||null,
                                    duration:pe.default_duration||"",repeat_count:pe.default_repeat_count||1};
                                });
                                if(planAssignState?.plan?.id===plan.id){setPlanAssignState(null);}
                                else{setPlanAssignState({plan,exercises:exItems});}
                              }}>
                              <div style={{display:"flex",justifyContent:"space-between",alignItems:"center"}}>
                                <div>
                                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:13,fontWeight:700,color:"#102828"}}>{plan.title}</div>
                                  {plan.note&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:2}}>{plan.note}</div>}
                                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:ACCENT,marginTop:2}}>{planExs.length} Übung{planExs.length!==1?"en":""}</div>
                                </div>
                                {planAssignState?.plan?.id===plan.id&&<Icon name="check" size={16} color={BRAND}/>}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    }
                  </div>

                  {/* 3. Übungen anpassen (wenn Plan gewählt) */}
                  {planAssignState&&planAssignState.exercises.length>0&&(
                    <div style={{marginBottom:14}}>
                      <SL text="Übungen anpassen"/>
                      <div style={{display:"flex",flexDirection:"column",gap:5}}>
                        {planAssignState.exercises.map((ex,idx)=>(
                          <div key={idx} style={{background:PALE,borderRadius:10,padding:"8px 10px",border:`1.5px solid ${LIGHT}`}}>
                            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:"#102828",marginBottom:6}}>{exT(ex,"title")}</div>
                            <div style={{display:"flex",alignItems:"center",gap:6}}>
                              {(ex.start_week||ex.end_week)&&<span className="tag" style={{background:ACCENT+"30",color:DARK,flexShrink:0,fontWeight:700}}>Wo. {ex.start_week||1}{ex.end_week?`–${ex.end_week}`:"+"}</span>}
                              <input value={ex.duration} onChange={e=>setPlanAssignState(prev=>({...prev,exercises:prev.exercises.map((x,i)=>i===idx?{...x,duration:e.target.value}:x)}))} placeholder="Dauer..." style={{...inp,fontSize:16,padding:"4px 8px",flex:1}}/>
                              <div style={{display:"flex",alignItems:"center",gap:3,flexShrink:0}}>
                                <button className="btn" onClick={()=>setPlanAssignState(prev=>({...prev,exercises:prev.exercises.map((x,i)=>i===idx?{...x,repeat_count:Math.max(1,(x.repeat_count||1)-1)}:x)}))} style={{width:22,height:22,borderRadius:5,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700,color:DARK}}>−</button>
                                <span style={{fontFamily:"'Playfair Display',serif",fontSize:13,fontWeight:700,color:DARK,minWidth:20,textAlign:"center"}}>{ex.repeat_count||1}x</span>
                                <button className="btn" onClick={()=>setPlanAssignState(prev=>({...prev,exercises:prev.exercises.map((x,i)=>i===idx?{...x,repeat_count:Math.min(7,(x.repeat_count||1)+1)}:x)}))} style={{width:22,height:22,borderRadius:5,background:BRAND,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700,color:"#102828"}}>+</button>
                              </div>
                            </div>
                          </div>
                        ))}
                      </div>
                    </div>
                  )}

                  {planAssignState&&planAssignState.exercises.some(e=>e.start_week||e.end_week)&&(
                    <div style={{marginBottom:12}}>
                      <SL text="Plan-Start (Woche 1 beginnt am)"/>
                      <input type="date" value={planAssignStartDate} onChange={e=>setPlanAssignStartDate(e.target.value)} style={{...dateInp,maxWidth:200,margin:"0 auto",display:"block"}}/>
                    </div>
                  )}

                  {/* 4. Zuweisen + Drucken Buttons */}
                  <div style={{display:"flex",gap:8,marginBottom:14}}>
                    <button className="btn" disabled={saving||!planAssignState||planAssignState.exercises.length===0} onClick={assignPlanToPatient}
                      style={{flex:1,padding:"12px",borderRadius:12,background:planAssignState?.exercises.length>0?BRAND:BORDER,color:planAssignState?.exercises.length>0?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
                      <Icon name="assign" size={15} color={planAssignState?.exercises.length>0?"#102828":DISABLED}/>
                      {saving?t.saving:planAssignState?`${planAssignState.exercises.length} Übung${planAssignState.exercises.length!==1?"en":""} zuweisen`:"Plan zuweisen"}
                    </button>
                    <button className="iBtn" title="Heimübungen drucken" onClick={()=>printExercisePlan(planAssignPatient)} style={{background:"#E8F5E9",width:44,height:44,borderRadius:12,flexShrink:0}}><Icon name="print" size={16} color="#2E7D32"/></button>
                    <button className="iBtn" title="Plan-Info per Mail senden" onClick={()=>openPlanMail(planAssignPatient)} disabled={!getUserEmail(planAssignPatient.user_id)} style={{background:getUserEmail(planAssignPatient.user_id)?"#E3F2FD":"#F5F5F5",width:44,height:44,borderRadius:12,flexShrink:0,opacity:getUserEmail(planAssignPatient.user_id)?1:0.4}}><Icon name="mail" size={16} color={getUserEmail(planAssignPatient.user_id)?"#1565C0":"#aaa"}/></button>
                  </div>

                  {/* 5. Aktuelle Heimübungen des Patienten */}
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,textTransform:"uppercase",letterSpacing:".5px",marginBottom:10}}>{t.homeExercises(exForPatient(planAssignPatient.id).length)}</div>
                  {exForPatient(planAssignPatient.id).length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:ACCENT,textAlign:"center",padding:"12px 0"}}>{t.noExercisesYet}</div>}
                  <div style={{display:"flex",flexDirection:"column",gap:8}}>
                    {exForPatient(planAssignPatient.id).map(ex=>{
                      const rc=ex.repeat_count||1;
                      const doneNow=getDoneCountThisWeek(ex.id);
                      const fullyDone=doneNow>=rc;
                      return(
                        <div key={ex.id} className="card" style={{padding:"11px 13px",display:"flex",gap:10,alignItems:"center",borderLeft:`4px solid ${fullyDone?BRAND:"#E0E0E0"}`,opacity:fullyDone?0.75:1}}>
                          {ex.image_url?<img src={ex.image_url} alt={ex.title} style={{width:38,height:38,borderRadius:8,objectFit:"contain",flexShrink:0,background:LIGHT,padding:2,cursor:"pointer"}} onClick={()=>setSelectedExercise(ex)}/>
                            :<div style={{width:38,height:38,borderRadius:8,background:fullyDone?BRAND+"20":LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:"pointer"}} onClick={()=>setSelectedExercise(ex)}><Icon name="paw" size={17} color={fullyDone?BRAND:ACCENT}/></div>}
                          <div style={{flex:1,minWidth:0,cursor:"pointer"}} onClick={()=>setSelectedExercise(ex)}>
                            <div style={{fontFamily:"'Playfair Display',serif",fontSize:13,fontWeight:600,color:fullyDone?MUTED:"#102828",textDecoration:fullyDone?"line-through":"none"}}>{exT(ex,"title")}</div>
                            <div style={{display:"flex",alignItems:"center",gap:5,marginTop:3}}>
                              {Array.from({length:rc}).map((_,i)=>(
                                <div key={i} style={{width:10,height:10,borderRadius:3,background:i<doneNow?BRAND:"#E0E0E0"}}/>
                              ))}
                              <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>{lacks("logs")?"–":doneNow}/{rc} · {ex.duration}</span>
                            </div>
                          </div>
                          <button className="iBtn" onClick={()=>{setSheetData(ex);setSheet("confirmDeleteEx");}} style={{background:"#FFE8E8"}}><Icon name="trash" size={14} color="#C0392B"/></button>
                        </div>
                      );
                    })}
                  </div>
                </>)}

                {!planAssignPatient&&<div className="card" style={{padding:24,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>Bitte zuerst einen Patienten auswählen.</div>}
              </>)}
            </div>
          )}

          {practiceTab==="education"&&(()=>{
            const isFFD=practice?.slug==="fitfundog";
            const globalSheets=eduSheets.filter(x=>x.is_global);
            const ownSheets=eduSheets.filter(x=>!x.is_global);
            const SheetRow=({sh,assignable})=>{
              const editable=canEditSheet(sh);
              const assigned=eduAssignPatient?sheetAssignedIds(eduAssignPatient.id).includes(sh.id):false;
              return(
                <div className="card" style={{padding:"12px 14px",display:"flex",gap:10,alignItems:"center"}}>
                  {sh.image_url
                    ?<img src={sh.image_url} alt={sh.title} onClick={()=>setSelectedSheet(sh)} style={{width:38,height:38,borderRadius:9,objectFit:"cover",objectPosition:focusPos(sh.image_focus),flexShrink:0,background:LIGHT,cursor:"pointer"}}/>
                    :<div onClick={()=>setSelectedSheet(sh)} style={{width:38,height:38,borderRadius:9,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,cursor:"pointer"}}><Icon name="info" size={17} color={ACCENT}/></div>}
                  <div onClick={()=>setSelectedSheet(sh)} style={{flex:1,minWidth:0,cursor:"pointer"}}>
                    <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:600,color:"#102828"}}>{sh.title}</div>
                    <div style={{display:"flex",gap:5,flexWrap:"wrap",marginTop:3}}>
                      {sh.is_global&&<span className="tag" style={{background:"#F0F0F0",color:"#888"}}>Zentral</span>}
                      {isFFD&&(sh.reviewed_at
                        ?<span className="tag" title={`Fachlich geprüft am ${new Date(sh.reviewed_at).toLocaleDateString("de-DE")}`} style={{background:"#E8F5E9",color:"#2E7D32",display:"inline-flex",alignItems:"center",gap:3}}><Icon name="check" size={11} color="#2E7D32"/>Geprüft</span>
                        :<span className="tag" style={{background:"#FFF4E5",color:"#B26A00"}}>Ungeprüft</span>)}
                    </div>
                  </div>
                  {assignable
                    ?<button className="btn" onClick={()=>toggleSheetAssignment(eduAssignPatient.id,sh.id)} style={{width:30,height:30,borderRadius:8,border:`1.5px solid ${assigned?BRAND:BORDER}`,background:assigned?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                        {assigned&&<Icon name="check" size={16} color="#102828"/>}
                      </button>
                    :<div style={{display:"flex",gap:5}}>
                        {editable&&<button className="iBtn" onClick={()=>setEditSheetData({...sh})} style={{background:BRAND+"20"}}><Icon name="edit" size={14} color={MID}/></button>}
                        {editable&&<button className="iBtn" onClick={()=>{setSheetData(sh);setSheet("confirmDeleteSheet");}} style={{background:"#FFE8E8"}}><Icon name="trash" size={14} color="#C0392B"/></button>}
                      </div>}
                </div>
              );
            };
            return(
            <div style={{padding:"16px 14px"}}>
              <div style={{display:"flex",gap:7,marginBottom:16,background:"white",borderRadius:14,padding:5,boxShadow:`0 2px 12px ${BRAND}1A`}}>
                {[["library","Bibliothek"],["assign","Zuweisen"]].map(([tb,lb])=>(
                  <button key={tb} className="btn" onClick={()=>setEduTab(tb)} style={{flex:1,padding:"10px 8px",borderRadius:10,background:eduTab===tb?BRAND:"transparent",color:eduTab===tb?"#102828":MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:12}}>{lb}</button>
                ))}
              </div>

              {eduTab==="library"&&(<>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:12}}>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK}}>Merkblätter</div>
                  <button className="btn" onClick={()=>{setNewSheet(EMPTY_SHEET);setSheet("addSheet");}} style={{background:BRAND,color:"#102828",borderRadius:10,padding:"9px 14px",fontSize:12,fontFamily:"'DM Sans',sans-serif",fontWeight:700,display:"flex",alignItems:"center",gap:5}}>
                    <Icon name="plus" size={14} color="#102828"/> Neues Merkblatt
                  </button>
                </div>
                {globalSheets.length>0&&(<>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:700,color:MUTED,margin:"6px 0 8px"}}>{isFFD?"Zentrale Merkblätter":"Zentrale Merkblätter (nur lesbar)"}</div>
                  <div style={{display:"flex",flexDirection:"column",gap:8,marginBottom:18}}>{globalSheets.map(sh=><SheetRow key={sh.id} sh={sh} assignable={false}/>)}</div>
                </>)}
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:700,color:MUTED,margin:"6px 0 8px"}}>Eigene Merkblätter</div>
                <div style={{display:"flex",flexDirection:"column",gap:8}}>
                  {ownSheets.map(sh=><SheetRow key={sh.id} sh={sh} assignable={false}/>)}
                  {ownSheets.length===0&&<div className="card" style={{padding:20,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{lacks("sheets")?t.notLoaded:"Noch keine eigenen Merkblätter."}</div>}
                </div>
              </>)}

              {eduTab==="assign"&&(<>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:DARK,marginBottom:12}}>Merkblätter zuweisen</div>
                {nextStepsPid&&eduAssignPatient?.id===nextStepsPid&&(
                  <button className="btn" onClick={()=>setSheet("nextSteps")} style={{width:"100%",display:"flex",alignItems:"center",justifyContent:"center",gap:8,marginBottom:14,padding:"12px",borderRadius:12,background:DARK,color:LIGHT,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>
                    Weiter zu den nächsten Schritten <Icon name="chevron" size={13} color={LIGHT}/>
                  </button>
                )}
                <div style={{marginBottom:14}}>
                  <SL text="Patient suchen & auswählen"/>
                  <PatientPicker patients={patients} value={eduAssignPatient} onSelect={setEduAssignPatient} filter={eduOnlyWithSheets?(p=>sheetAssignedIds(p.id).length>0):null}/>
                  <div style={{display:"flex",alignItems:"center",gap:8,marginTop:10,cursor:"pointer"}} onClick={()=>{setEduOnlyWithSheets(v=>!v);setEduAssignPatient(null);}}>
                    <div style={{width:18,height:18,borderRadius:5,border:`1.5px solid ${eduOnlyWithSheets?BRAND:BORDER}`,background:eduOnlyWithSheets?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                      {eduOnlyWithSheets&&<Icon name="check" size={11} color="white"/>}
                    </div>
                    <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:DARK}}>Nur Patienten mit Merkblatt</span>
                  </div>
                </div>
                {eduAssignPatient
                  ?(<><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginBottom:10}}>Angehakte Merkblätter sieht <b style={{color:DARK}}>{eduAssignPatient.name}</b> im Info-Bereich.</div>
                      <div style={{display:"flex",flexDirection:"column",gap:8}}>
                        {eduSheets.map(sh=><SheetRow key={sh.id} sh={sh} assignable={true}/>)}
                        {eduSheets.length===0&&<div className="card" style={{padding:20,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{lacks("sheets")?t.notLoaded:"Noch keine Merkblätter vorhanden."}</div>}
                      </div></>)
                  :<div className="card" style={{padding:24,textAlign:"center",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>Bitte zuerst einen Patienten auswählen.</div>}
              </>)}
            </div>
            );
          })()}
        </div>
      )}

      {/* ADMIN VIEW */}
      {view==="admin"&&isAdmin&&(
        <div style={{maxWidth:480,margin:"0 auto",padding:"16px 14px 80px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:DARK,marginBottom:4}}>Admin</div>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:20}}>Einstellungen & App-Verwaltung</div>
          <ARow id="praxis" adminSection={adminSection} setAdminSection={setAdminSection} title="App-Einstellungen" subtitle="Praxisname, Logo, Farbe, Kontakt" icon="practice">
            {[
              {label:"Praxisname",field:"practice_name"},
              {label:"Untertitel",field:"practice_subtitle"},
              {label:"Logo-URL (hell)",field:"logo_url"},
              {label:"Logo-URL (dunkel / Druck)",field:"logo_dark_url"},
              {label:"Website",field:"website_url"},
              {label:"Kontakt-E-Mail",field:"contact_email"},
              {label:"Telefon",field:"contact_phone"},
              {label:"Termin-Buchungslink",field:"booking_url"},
              {label:"Datenschutz-URL",field:"privacy_url"},
              {label:"Impressum-URL",field:"imprint_url"},
              {label:"App-URL",field:"app_url"},
              {label:"Therapeutin-E-Mail (Login)",field:"therapist_email"},
              {label:"Entwicklerin-E-Mail (Feedback)",field:"feedback_email_dev"},
            ].map(({label,field})=>(
              <div key={field} style={{marginBottom:10}}>
                <SL text={label}/>
                <input value={practice[field]||""} onChange={e=>setPractice(p=>({...p,[field]:e.target.value}))} style={{...inp,marginBottom:0}} placeholder={label+"..."}/>
              </div>
            ))}
            <div style={{marginBottom:14}}>
              <SL text="Primärfarbe (Hex)"/>
              <div style={{display:"flex",gap:8,alignItems:"center"}}>
                <input value={practice.color_brand||""} onChange={e=>{const v=e.target.value;setPractice(p=>({...p,color_brand:v}));if(/^#[0-9a-fA-F]{6}$/.test(v)){const c=deriveColors(v);setPractice(p=>({...p,color_brand:v,color_dark:c.dark,color_mid:c.mid}));}}} style={{...inp,marginBottom:0,flex:1}} placeholder="#5fb8b9"/>
                <div style={{position:"relative",flexShrink:0}}>
                  <div onClick={()=>document.getElementById("brandColorPicker").click()} style={{width:38,height:38,borderRadius:9,background:(practice.color_brand&&/^#[0-9a-fA-F]{6}$/.test(practice.color_brand))?practice.color_brand:BRAND,border:`1.5px solid ${BORDER}`,cursor:"pointer",boxShadow:"0 2px 8px rgba(0,0,0,0.15)"}}/>
                  <input id="brandColorPicker" type="color" value={(practice.color_brand&&/^#[0-9a-fA-F]{6}$/.test(practice.color_brand))?practice.color_brand:BRAND} onChange={e=>{const v=e.target.value;const c=deriveColors(v);setPractice(p=>({...p,color_brand:v,color_dark:c.dark,color_mid:c.mid}));}} style={{position:"absolute",opacity:0,width:1,height:1,pointerEvents:"none",top:0,left:0}}/>
                </div>
              </div>
              {(()=>{const brand=(practice.color_brand&&/^#[0-9a-fA-F]{6}$/.test(practice.color_brand))?practice.color_brand:BRAND;const c=deriveColors(brand);return(
                <div style={{marginTop:10,display:"flex",flexDirection:"column",gap:6}}>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,letterSpacing:".5px",textTransform:"uppercase"}}>Abgeleitete Palette</div>
                  <div style={{display:"flex",gap:5}}>
                    {[["Primär",brand],["Dunkel",c.dark],["Mittel",c.mid],["Hell",c.light],["Blass",c.pale],["Akzent",c.accent]].map(([label,col])=>(
                      <div key={label} style={{flex:1,display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
                        <div style={{width:"100%",height:28,borderRadius:7,background:col,border:`1px solid ${BORDER}`}}/>
                        <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:9,color:MUTED,textAlign:"center",lineHeight:1.2}}>{label}</div>
                      </div>
                    ))}
                  </div>
                </div>
              );})()}
            </div>
            <button className="btn" onClick={async()=>{
              setPracticeSaving(true);
              const c=deriveColors(practice.color_brand||BRAND);
              const saveData={...practice,color_dark:c.dark,color_mid:c.mid};
              const{admin_user_id,...fields}=saveData;
              const{error:psSaveErr}=await supabase.from("practice_settings").update(fields).eq("admin_user_id",admin_user_id);
              setPracticeSaving(false);
              if(psSaveErr){showToast("error","Einstellungen konnten nicht gespeichert werden: "+psSaveErr.message);return;}
              snap.current.practice=JSON.stringify(practice);
              applyColors(practice.color_brand||BRAND);
              difficultyColor=getDifficultyColor();
              showToast("success","Einstellungen gespeichert");
            }} disabled={practiceSaving} style={{width:"100%",padding:"12px",borderRadius:12,background:practice.color_brand||BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
              <Icon name="check" size={16} color="#102828"/>{practiceSaving?"Wird gespeichert...": "Einstellungen speichern"}
            </button>
          </ARow>
          <ARow id="news" adminSection={adminSection} setAdminSection={setAdminSection} title="Neuigkeiten" subtitle="Beiträge für alle Besitzer, mit Glocke und Push" icon="bell">
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginBottom:12}}>Beiträge sehen alle Besitzer der Praxis unter der Glocke oben rechts. Ungelesene Beiträge zeigt ein roter Punkt.</div>
            <div style={{marginBottom:10}}><SL text="Überschrift"/><input value={newsDraft.title} onChange={e=>setNewsDraft(p=>({...p,title:e.target.value}))} placeholder="z.B. Praxis vom 23.12. bis 2.1. geschlossen" style={inp}/></div>
            <div style={{marginBottom:10}}><SL text="Text"/><textarea value={newsDraft.body} onChange={e=>setNewsDraft(p=>({...p,body:e.target.value}))} rows={5} placeholder="Was sollen die Besitzer wissen?" style={{...inp,resize:"vertical",lineHeight:1.5}}/></div>
            <div onClick={()=>setNewsDraft(p=>({...p,push:!p.push}))} style={{display:"flex",alignItems:"flex-start",gap:8,cursor:"pointer",marginBottom:14}}>
              <div style={{width:18,height:18,borderRadius:5,border:`1.5px solid ${newsDraft.push?BRAND:BORDER}`,background:newsDraft.push?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}>
                {newsDraft.push&&<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
              </div>
              <div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>Push-Nachricht senden</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>An alle Besitzer, die Benachrichtigungen für Neuigkeiten aktiviert haben.</div>
              </div>
            </div>
            <button className="btn" onClick={postNews} disabled={newsPosting||!newsDraft.title.trim()||!newsDraft.body.trim()} style={{width:"100%",padding:"12px",borderRadius:12,background:newsDraft.title.trim()&&newsDraft.body.trim()?BRAND:BORDER,color:newsDraft.title.trim()&&newsDraft.body.trim()?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",gap:8,marginBottom:18}}>
              <Icon name="bell" size={16} color="#102828"/>{newsPosting?"Wird veröffentlicht...":"Veröffentlichen"}
            </button>
            <SL text="Bisherige Beiträge"/>
            {news.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED}}>{newsFailed&&!newsLoaded?t.notLoaded:"Noch keine Beiträge."}</div>}
            <div style={{display:"flex",flexDirection:"column",gap:8}}>
              {news.map(n=>(
                <div key={n.id} style={{background:LIGHT,borderRadius:10,padding:"10px 12px",display:"flex",gap:10,alignItems:"flex-start"}}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828"}}>{n.title}</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:2}}>
                      {new Date(n.created_at).toLocaleDateString("de-DE")} · {n.push?(n.push_sent_count!=null?`Push an ${n.push_sent_count} Gerät${n.push_sent_count===1?"":"e"}`:"Push"):"ohne Push"}
                    </div>
                  </div>
                  <button className="iBtn" onClick={()=>{if(window.confirm(`Beitrag "${n.title}" löschen?`))deleteNews(n.id);}} style={{background:"#FFE8E8"}}><Icon name="trash" size={14} color="#C0392B"/></button>
                </div>
              ))}
            </div>
          </ARow>
          <ARow id="mail" adminSection={adminSection} setAdminSection={setAdminSection} title="Plan-Mail Vorlage" subtitle="E-Mail nach Planzuweisung" icon="mail">
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginBottom:14}}>
              Platzhalter: <code style={{background:LIGHT,borderRadius:4,padding:"1px 5px",fontSize:11,color:DARK}}>{"{{patient}}"}</code>, <code style={{background:LIGHT,borderRadius:4,padding:"1px 5px",fontSize:11,color:DARK}}>{"{{besitzer}}"}</code>, <code style={{background:LIGHT,borderRadius:4,padding:"1px 5px",fontSize:11,color:DARK}}>{"{{email}}"}</code>
            </div>
            <div style={{display:"flex",gap:6,marginBottom:8}}>
              {MAIL_LANGS.map(([l,label])=>(
                <button key={l} className="mode-btn" onClick={()=>setMailTplLang(l)} style={{borderColor:mailTplLang===l?BRAND:BORDER,background:mailTplLang===l?BRAND:"white",color:mailTplLang===l?"#102828":MUTED,minHeight:40}}>{label}</button>
              ))}
            </div>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginBottom:12}}>
              {mailTplLang==="de"
                ?"Diese Vorlage gilt für alle Tiere mit Sprache Deutsch – und als Ersatz, solange eine andere Sprache noch leer ist."
                :"Gilt für Tiere, bei denen diese Sprache hinterlegt ist. Bleibt die Vorlage leer, wird die deutsche verwendet. Die Platzhalter bleiben in jeder Sprache gleich."}
              {" "}Jede Sprache wird einzeln gespeichert.
            </div>
            {lacks("mail")?<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:"#A8401A",textAlign:"center",padding:"14px 0"}}>{t.notLoaded}</div>:<>
            <div style={{marginBottom:10}}>
              <SL text="Betreff"/>
              <input value={mailTemplates[mailTplLang].subject} onChange={e=>setMailTemplates(p=>({...p,[mailTplLang]:{...p[mailTplLang],subject:e.target.value}}))} style={{...inp,marginBottom:0}} placeholder="Betreff..."/>
            </div>
            <div style={{marginBottom:14}}>
              <SL text="Mailtext"/>
              <textarea value={mailTemplates[mailTplLang].body} onChange={e=>setMailTemplates(p=>({...p,[mailTplLang]:{...p[mailTplLang],body:e.target.value}}))} rows={8} style={{...inp,resize:"vertical"}} placeholder="Mailtext..."/>
            </div>
            <button className="btn" onClick={saveMailTemplate} disabled={mailTemplateSaving} style={{width:"100%",padding:"12px",borderRadius:12,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
              <Icon name="check" size={16} color="#102828"/>{mailTemplateSaving?"Wird gespeichert...": "Vorlage speichern"}
            </button>
            </>}
          </ARow>
          <ARow id="legal" adminSection={adminSection} setAdminSection={setAdminSection} title="Rechtliches & Feedback" subtitle="Links, Datenschutz, Feedback" icon="info">
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              <a href={practice.privacy_url||"#"} target="_blank" style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:BRAND,textDecoration:"none",display:"flex",alignItems:"center",gap:8,padding:"12px 14px",background:LIGHT,borderRadius:10}}>
                <Icon name="info" size={15} color={BRAND}/>Datenschutzerklärung
              </a>
              <a href={practice.imprint_url||"#"} target="_blank" style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:BRAND,textDecoration:"none",display:"flex",alignItems:"center",gap:8,padding:"12px 14px",background:LIGHT,borderRadius:10}}>
                <Icon name="info" size={15} color={BRAND}/>Impressum
              </a>
              <button className="btn" onClick={()=>{setAppFeedbackText("");setShowAppFeedback(true);}} style={{width:"100%",padding:"12px",borderRadius:12,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14,display:"flex",alignItems:"center",justifyContent:"center",gap:8}}>
                <Icon name="mail" size={16} color="#102828"/>Feedback an Entwicklerin
              </button>
            </div>
          </ARow>
          <div style={{textAlign:"center",padding:"8px 0 4px",fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,opacity:.65,letterSpacing:".3px"}}>Made with Love in Berlin · v{APP_VERSION}</div>
        </div>
      )}

      {/* INFO VIEW */}
      {view==="info"&&(
        <div style={{maxWidth:480,margin:"0 auto",padding:"16px 14px 80px"}}>
          <div style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,marginBottom:4}}>{t.tipsTitle}</div>
          <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:14}}>{t.tipsSub}</div>
          <div style={{display:"flex",gap:5,marginBottom:16,background:"white",borderRadius:14,padding:5,boxShadow:`0 2px 12px ${BRAND}1A`}}>
            {[["tips","tip",t.tabTips],["pause","rest",t.tabPause],...(myEduSheets.length>0?[["knowledge","info",t.tabKnowledge]]:[]),["verlauf","chart",t.tabVerlauf]].map(([tab,ic,label])=>(
              <button key={tab} className="btn" onClick={()=>setInfoTab(tab)} style={{flex:"1 1 0",minWidth:0,padding:"8px 2px",borderRadius:10,background:infoTab===tab?BRAND:"transparent",color:infoTab===tab?"#102828":MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:12,display:"flex",flexDirection:"column",alignItems:"center",justifyContent:"center",gap:4}}>
                <Icon name={ic} size={18} color={infoTab===tab?"#102828":MUTED}/><span style={{whiteSpace:"nowrap",overflow:"hidden",textOverflow:"ellipsis",maxWidth:"100%"}}>{label}</span>
              </button>
            ))}
          </div>
          <div style={{display:"flex",flexDirection:"column",gap:11}}>
            {infoTab==="tips"&&TIPS[lang].map((tip,i)=><InfoCard key={i} {...tip}/>)}
            {infoTab==="pause"&&[{icon:"rest",title:t.pauseHero,text:t.pauseHeroText},...PAUSE[lang]].map((sec,i)=><InfoCard key={i} {...sec}/>)}
            {infoTab==="knowledge"&&ownerPatient&&<div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,color:DARK,marginBottom:12}}>{t.knowledgeHeading(ownerPatient.name)}</div>}
            {infoTab==="knowledge"&&myEduSheets.map(sh=>(
              <div key={sh.id} className="card" onClick={()=>setSelectedSheet(sh)} style={{padding:"14px 16px",display:"flex",gap:12,alignItems:"center",cursor:"pointer"}}>
                {sh.image_url
                  ?<img src={sh.image_url} alt={exT(sh,"title")} style={{width:46,height:46,borderRadius:10,objectFit:"cover",objectPosition:focusPos(sh.image_focus),flexShrink:0,background:LIGHT}}/>
                  :<div style={{width:46,height:46,borderRadius:10,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="info" size={20} color={BRAND}/></div>}
                <div style={{flex:1,minWidth:0}}>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:15,fontWeight:700,color:DARK,marginBottom:2}}>{exT(sh,"title")}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{exT(sh,"content")}</div>
                </div>
                <Icon name="chevron" size={16} color={ACCENT}/>
              </div>
            ))}
            {infoTab==="verlauf"&&ownerPatient&&(noHist||ownerExs.length===0)&&(
              <div className="card" style={{padding:26,textAlign:"center",color:MUTED}}>
                <div style={{display:"flex",justifyContent:"center",marginBottom:8}}><Icon name="chart" size={30} color={ACCENT}/></div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13}}>{noHist?t.notLoaded:t.noExercises}</div>
              </div>
            )}
            {infoTab==="verlauf"&&ownerPatient&&!noHist&&ownerExs.length>0&&(<>
              <div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,color:DARK,marginBottom:2}}>{t.verlaufHeading(ownerPatient.name)}</div>
              <div className="card" style={{padding:"14px 16px",marginBottom:10}}>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,lineHeight:1.55,color:MID}}>
                  {verlaufAvgPct!==null?t.verlaufSummary(verlaufAvgPct):t.verlaufNoData}
                </div>
              </div>
              <div className="card" style={{padding:"14px 16px",marginBottom:10}}>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:10.5,fontWeight:700,letterSpacing:".05em",textTransform:"uppercase",color:MUTED,marginBottom:10}}>{t.verlaufWeeksLabel}</div>
                <div style={{display:"flex",alignItems:"flex-end",gap:6,height:64,marginBottom:2}}>
                  {verlaufWeeks.map(w=>{
                    const active=w.mondayStr===verlaufActiveMonday;
                    const h=w.pct!==null?Math.max(5,Math.round(w.pct/100*64)):4;
                    return(
                      <button key={w.mondayStr} className="btn" onClick={()=>setVerlaufSelectedWeek(w.mondayStr)} style={{flex:1,display:"flex",flexDirection:"column",justifyContent:"flex-end",alignItems:"center",height:"100%",background:"transparent",padding:0}}>
                        <div style={{width:"100%",maxWidth:24,height:h,borderRadius:7,background:w.pct===null?BORDER:(active?DARK:BRAND),opacity:w.pct===null?0.5:1,boxShadow:active?`0 0 0 2px ${BRAND}55`:"none",transition:"height .3s ease"}}/>
                      </button>
                    );
                  })}
                </div>
                <div style={{display:"flex",gap:6,marginBottom:10}}>
                  {verlaufWeeks.map(w=>(
                    <div key={w.mondayStr} style={{flex:1,textAlign:"center",fontFamily:"'DM Sans',sans-serif",fontSize:8.5,color:MUTED,lineHeight:1.2}}>{w.isCurrentWeek?t.thisWeekShort:""}</div>
                  ))}
                </div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:10.5,color:MUTED,display:"flex",alignItems:"center",gap:4}}>
                  <Icon name="chevron" size={10} color={MUTED}/>{t.tapWeekHint}
                </div>
              </div>
              <div className="card" style={{padding:"14px 16px"}}>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:10.5,fontWeight:700,letterSpacing:".05em",textTransform:"uppercase",color:MUTED,marginBottom:8}}>
                  {verlaufActiveMonday===getMondayStr(new Date())?t.weekDetailCurrent:t.weekDetailFor(parseLocalDate(verlaufActiveMonday).toLocaleDateString(lang==="de"?"de-DE":lang==="es"?"es-ES":"en-US",{day:"2-digit",month:"2-digit"}))}
                </div>
                <div style={{display:"flex",flexDirection:"column"}}>
                  {verlaufWeekDetail.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,padding:"4px 0"}}>{t.noExercises}</div>}
                  {verlaufWeekDetail.map(({ex,done,target,status},idx)=>(
                    <div key={ex.id} style={{display:"flex",alignItems:"center",gap:8,padding:"7px 0",borderTop:idx===0?"none":`1px solid ${LIGHT}`}}>
                      <div style={{width:22,height:22,borderRadius:99,flexShrink:0,display:"flex",alignItems:"center",justifyContent:"center",background:status==="done"?"#E8F5E9":status==="partial"?"#FBF3E1":LIGHT}}>
                        {status==="done"
                          ?<Icon name="check" size={12} color="#2E7D32"/>
                          :<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke={status==="partial"?"#B98A1E":MUTED} strokeWidth="3" strokeLinecap="round"><line x1="6" y1="12" x2="18" y2="12"/></svg>}
                      </div>
                      <div style={{flex:1,fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:"#102828",minWidth:0,overflow:"hidden",textOverflow:"ellipsis",whiteSpace:"nowrap"}}>{exT(ex,"title")}</div>
                      <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,flexShrink:0}}>{done} / {target}</div>
                    </div>
                  ))}
                </div>
              </div>
            </>)}
          </div>
        </div>
      )}

      {/* EXERCISE DETAIL */}
      {selectedExercise&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={exT(selectedExercise,"title")} onClose={()=>setSelectedExercise(null)}/>
            <div style={{display:"flex",gap:6,marginBottom:14,flexWrap:"wrap"}}>
              {(selectedExercise.categories||[]).map(c=><span key={c} className="tag" style={{background:BRAND+"20",color:BRAND}}>{tCat(c)}</span>)}
              {(selectedExercise.target_regions||[]).map(r=><span key={r} className="tag" style={{background:MID+"20",color:MID}}>{tReg(r)}</span>)}
              <span className="tag" style={{background:(difficultyColor[selectedExercise.difficulty]||BRAND)+"20",color:difficultyColor[selectedExercise.difficulty]||BRAND}}>{tDiff(selectedExercise.difficulty)}</span>
            </div>
            {selectedExercise.image_url
              ?<div style={{width:"100%",borderRadius:14,overflow:"hidden",marginBottom:16,background:LIGHT}}><img src={selectedExercise.image_url} alt={exT(selectedExercise,"title")} style={{width:"100%",height:"auto",maxHeight:260,objectFit:"contain",display:"block"}}/></div>
              :<div style={{background:LIGHT,borderRadius:14,height:110,display:"flex",alignItems:"center",justifyContent:"center",marginBottom:16}}><Icon name="paw" size={48} color={ACCENT}/></div>}
            {isDirectVideo(selectedExercise.video_url)&&(
              <div style={{width:"100%",borderRadius:14,overflow:"hidden",marginBottom:16,background:"#102828"}}>
                <video src={selectedExercise.video_url} controls playsInline preload="metadata" autoPlay muted loop style={{width:"100%",height:300,display:"block"}}/>
              </div>
            )}
            <div style={{display:"flex",gap:9,marginBottom:16}}>
              <div style={{flex:1,background:PALE,borderRadius:10,padding:"12px",textAlign:"center"}}>
                <div style={{display:"flex",justifyContent:"center",marginBottom:3}}><Icon name="clock" size={18} color={BRAND}/></div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:"#102828"}}>{selectedExercise.duration}</div>
              </div>
              {selectedExercise.video_url&&!isDirectVideo(selectedExercise.video_url)&&(
                <a href={selectedExercise.video_url} target="_blank" rel="noreferrer" style={{flex:1,background:BRAND+"12",borderRadius:10,padding:"12px",textAlign:"center",textDecoration:"none",display:"flex",flexDirection:"column",alignItems:"center",gap:3,border:`1.5px solid ${BRAND}30`}}>
                  <Icon name="play" size={18} color={MID}/>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:MID}}>{t.watchVideo}</div>
                </a>
              )}
            </div>
            {exT(selectedExercise,"description")&&<div style={{marginBottom:16}}><div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,marginBottom:6,color:"#102828"}}>{t.description}</div><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:DARK,lineHeight:1.7}}>{exT(selectedExercise,"description")}</div></div>}
            {(exT(selectedExercise,"instructions")||[]).length>0&&(
              <div style={{marginBottom:20}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,marginBottom:10,color:"#102828"}}>{t.step}</div>
                <div style={{display:"flex",flexDirection:"column",gap:8}}>
                  {(exT(selectedExercise,"instructions")||[]).map((step,i)=>(
                    <div key={i} style={{display:"flex",gap:10,alignItems:"flex-start"}}>
                      <div style={{width:22,height:22,borderRadius:"50%",background:BRAND,color:"#102828",display:"flex",alignItems:"center",justifyContent:"center",fontSize:11,fontFamily:"'DM Sans',sans-serif",fontWeight:700,flexShrink:0}}>{i+1}</div>
                      <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:DARK,lineHeight:1.6,paddingTop:2,textAlign:"left"}}>{step}</div>
                    </div>
                  ))}
                </div>
              </div>
            )}
            {view==="owner"&&exPhase(selectedExercise)!=="active"&&(
              <div style={{background:LIGHT,borderRadius:12,padding:"13px 14px",textAlign:"center",fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:MUTED}}>
                {exPhase(selectedExercise)==="upcoming"?t.phaseFrom(fmtShortDate(selectedExercise.active_from)):t.phaseEnded}
              </div>
            )}
            {view==="owner"&&exPhase(selectedExercise)==="active"&&(()=>{
              const rc=selectedExercise.repeat_count||1;
              const doneNow=getDoneCountThisWeek(selectedExercise.id);
              const fullyDone=doneNow>=rc;
              return(
                <div>
                  <div style={{display:"flex",flexWrap:"wrap",alignItems:"center",gap:8,margin:"0 -18px 12px",justifyContent:"center"}}>
                    {Array.from({length:rc}).map((_,i)=>{
                      const checked=i<doneNow;
                      return(
                        <button key={i} className="repeat-box" onClick={()=>toggleRepeat(selectedExercise.id,rc,checked?"remove":"add")}
                          style={{borderColor:checked?BRAND:BORDER,background:checked?BRAND:"white",width:44,height:44,borderRadius:12,opacity:lacks("logs")?0.45:1}}>
                          {checked&&<Icon name="check" size={20} color="white"/>}
                        </button>
                      );
                    })}
                  </div>
                  <button className="btn" onClick={()=>toggleRepeat(selectedExercise.id,rc,fullyDone?"reset":"add",{close:doneNow+1>=rc})} style={{width:"100%",padding:"14px",borderRadius:12,background:fullyDone?LIGHT:BRAND,color:fullyDone?MUTED:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                    {lacks("logs")?t.markDone:fullyDone?t.markUndone:t.markDone+(rc>1?` (${doneNow}/${rc})`:"")}
                  </button>
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* SHEET: ASSIGN EXERCISE */}
      {sheet==="addExercise"&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.assignBtn} onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:10}}>
              <div><SL text={t.step1}/>
                <CustomSelect value={selectedPatient?.id||""} onChange={e=>setSelectedPatient(patients.find(p=>p.id===e.target.value)||null)}>
                  <option value="">{t.selectPatient}</option>
                  {patients.map(p=><option key={p.id} value={p.id}>{patLabel(p)}</option>)}
                </CustomSelect>
              </div>
              <div>
                <SL text={t.step2}/>
                <div style={{display:"flex",gap:8,marginBottom:8}}>
                  <FilterDropdown label={t.filterCategory} icon="filter" options={CATEGORIES} selected={assignFilterCats} onChange={setAssignFilterCats} color={BRAND}/>
                  <FilterDropdown label={t.filterRegion} icon="target" options={TARGET_REGIONS} selected={assignFilterRegions} onChange={setAssignFilterRegions} color={MID}/>
                </div>
                <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:300,overflowY:"auto",border:`1px solid ${LIGHT}`,borderRadius:11,padding:5}}>
                  {filteredTemplates.map(tmpl=>(
                    <div key={tmpl.id} className={"tmpl-row"+(selectedTemplate?.id===tmpl.id?" sel":"")} onClick={()=>setSelectedTemplate(selectedTemplate?.id===tmpl.id?null:tmpl)}>
                      {tmpl.image_url?<img src={tmpl.image_url} alt={tmpl.title} style={{width:32,height:32,borderRadius:6,objectFit:"contain",flexShrink:0,background:LIGHT,padding:2}}/>
                        :<div style={{width:32,height:32,borderRadius:6,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="paw" size={14} color={ACCENT}/></div>}
                      <div style={{flex:1,fontFamily:"'Playfair Display',serif",fontSize:13,fontWeight:600,color:"#102828"}}>{tmpl.title}</div>
                      {selectedTemplate?.id===tmpl.id&&<Icon name="check" size={15} color={BRAND}/>}
                    </div>
                  ))}
                  {filteredTemplates.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:ACCENT,textAlign:"center",padding:"12px 0"}}>{lacks("templates")?t.notLoaded:t.noCategoryEx}</div>}
                </div>
              </div>
              <div style={{display:"flex",gap:8,alignItems:"flex-end"}}>
                <div style={{flex:1,minWidth:0}}><SL text={t.step3}/><input value={duration} onChange={e=>setDuration(e.target.value)} placeholder={t.freqPh} style={{...inp,height:46,boxSizing:"border-box"}}/></div>
                <div style={{flexShrink:0}}>
                  <SL text={t.step4}/>
                  <div style={{display:"flex",alignItems:"center",gap:6,height:46}}>
                    <button className="btn" onClick={()=>setRepeatCount(Math.max(1,repeatCount-1))} style={{width:32,height:32,borderRadius:8,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,fontWeight:700,color:DARK}}>−</button>
                    <span style={{fontFamily:"'Playfair Display',serif",fontSize:20,fontWeight:700,color:DARK,minWidth:28,textAlign:"center"}}>{repeatCount}x</span>
                    <button className="btn" onClick={()=>setRepeatCount(Math.min(7,repeatCount+1))} style={{width:32,height:32,borderRadius:8,background:BRAND,display:"flex",alignItems:"center",justifyContent:"center",fontSize:18,fontWeight:700,color:"#102828"}}>+</button>
                  </div>
                </div>
              </div>
              <div>
                <SL text="Aktive Phase (optional)"/>
                <div style={{display:"flex",gap:8}}>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4,minHeight:18}}>
                      <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>von</span>
                      {assignFrom&&<button className="btn" onClick={()=>setAssignFrom("")} style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,padding:"0 4px",lineHeight:1}}>× löschen</button>}
                    </div>
                    <input type="date" value={assignFrom} onChange={e=>setAssignFrom(e.target.value)} style={dateInp}/>
                  </div>
                  <div style={{flex:1,minWidth:0}}>
                    <div style={{display:"flex",alignItems:"center",justifyContent:"space-between",marginBottom:4,minHeight:18}}>
                      <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>bis</span>
                      {assignUntil&&<button className="btn" onClick={()=>setAssignUntil("")} style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,padding:"0 4px",lineHeight:1}}>× löschen</button>}
                    </div>
                    <input type="date" value={assignUntil} onChange={e=>setAssignUntil(e.target.value)} style={dateInp}/>
                  </div>
                </div>
              </div>
              <Missing items={[!selectedPatient&&"Patient",!selectedTemplate&&"Übung",!duration&&"Dauer"]}/>
              <button className="btn" onClick={addExercise} disabled={saving} style={{width:"100%",padding:"14px",borderRadius:12,background:selectedTemplate&&selectedPatient&&duration?BRAND:BORDER,color:selectedTemplate&&selectedPatient&&duration?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:t.assignBtn}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: ADD PATIENT */}
      {sheet==="addPatient"&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Neuer Patient" onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              {[["Name des Hundes *","name","Bello"],["Rasse","breed","Labrador Retriever"]].map(([label,key,ph])=>(
                <div key={key}><SL text={label}/><input value={newPatient[key]||""} onChange={e=>setNewPatient(p=>({...p,[key]:e.target.value}))} placeholder={ph} style={inp}/></div>
              ))}
              <BirthDateField inp={inp} SL={SL} value={newPatient.birth_date} onChange={v=>setNewPatient(p=>({...p,birth_date:v}))}/>
              <div><SL text="Besitzer"/><input value={newPatient.owner||""} onChange={e=>setNewPatient(p=>({...p,owner:e.target.value}))} placeholder="Familie Müller" style={inp}/></div>
              <div><SL text="Diagnose"/><textarea value={newPatient.condition||""} onChange={e=>setNewPatient(p=>({...p,condition:e.target.value}))} rows={3} placeholder="z.B. Hüftdysplasie" style={{...inp,resize:"vertical"}}/></div>
              <OwnerLangField value={newPatient.owner_lang} onChange={l=>setNewPatient(p=>({...p,owner_lang:l}))}/>
              <div><SL text="Emoji"/><input value={newPatient.avatar||""} onChange={e=>setNewPatient(p=>({...p,avatar:e.target.value}))} placeholder="🐕" style={{...inp,width:60,textAlign:"center"}}/></div>
              <div onClick={()=>setNewPatient(p=>({...p,survey_type:p.survey_type?null:"mobility"}))} style={{display:"inline-flex",alignItems:"flex-start",gap:8,cursor:"pointer"}}>
                <div style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${newPatient.survey_type?BRAND:BORDER}`,background:newPatient.survey_type?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}>
                  {newPatient.survey_type&&<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                </div>
                <div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>Mobilitäts-Check aktivieren</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>Besitzer wird alle 4 Wochen um 13 kurze Fragen gebeten (Score 0–52)</div>
                </div>
              </div>
              <div style={{background:LIGHT,borderRadius:12,padding:"14px"}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,color:DARK,marginBottom:12}}>Login-Konto</div>
                <div style={{display:"flex",gap:6,marginBottom:12}}>
                  {[["new","Neu"],["existing","Bestehend"],["none","Kein Login"]].map(([mode,label])=>(
                    <button key={mode} className="mode-btn" onClick={()=>setNewAccountMode(mode)} style={{borderColor:newAccountMode===mode?BRAND:BORDER,background:newAccountMode===mode?BRAND:"white",color:newAccountMode===mode?"#102828":MUTED}}>{label}</button>
                  ))}
                </div>
                {newAccountMode==="new"&&(<>
                  <div style={{marginBottom:10}}><SL text="Email"/><input value={newPatient.ownerEmail||""} onChange={e=>setNewPatient(p=>({...p,ownerEmail:e.target.value}))} placeholder="besitzer@email.de" type="email" style={inp}/></div>
                  <div><SL text="Passwort"/><input value={newPatient.ownerPassword||""} onChange={e=>setNewPatient(p=>({...p,ownerPassword:e.target.value}))} placeholder="Mind. 6 Zeichen" type="text" style={inp}/></div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:8}}>Tipp: Email als initiales Passwort verwenden</div>
                </>)}
                {newAccountMode==="existing"&&(<>
                  <SearchInput value={userSearch} onChange={setUserSearch} placeholder="User suchen..."/>
                  <CustomSelect value={selectedExistingUserId} onChange={e=>setSelectedExistingUserId(e.target.value)}>
                    <option value="">{lacks("emails")?t.notLoaded:"User auswählen..."}</option>
                    {filteredUsers.map(u=><option key={u.id} value={u.id}>{u.email}</option>)}
                  </CustomSelect>
                </>)}
                {newAccountMode==="none"&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED}}>Dieser Patient bekommt keinen App-Zugang.</div>}
              </div>
              <Missing items={newPatientMissing}/>
              <button className="btn" onClick={addPatient} disabled={saving||newPatientMissing.length>0} style={{width:"100%",padding:"14px",borderRadius:12,background:newPatientMissing.length?BORDER:BRAND,color:newPatientMissing.length?DISABLED:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:"Patient anlegen"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: EDIT PATIENT */}
      {sheet==="editPatient"&&editPatientData&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Patient bearbeiten" onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              {[["Name *","name"],["Rasse","breed"]].map(([label,key])=>(
                <div key={key}><SL text={label}/><input value={editPatientData[key]||""} onChange={e=>setEditPatientData(p=>({...p,[key]:e.target.value}))} style={inp}/></div>
              ))}
              <BirthDateField inp={inp} SL={SL} value={editPatientData.birth_date} legacyAge={editPatientData.age} onChange={v=>setEditPatientData(p=>({...p,birth_date:v||null}))}/>
              <div><SL text="Besitzer"/><input value={editPatientData.owner||""} onChange={e=>setEditPatientData(p=>({...p,owner:e.target.value}))} style={inp}/></div>
              <div><SL text="Diagnose"/><textarea value={editPatientData.condition||""} onChange={e=>setEditPatientData(p=>({...p,condition:e.target.value}))} rows={4} style={{...inp,resize:"vertical",lineHeight:1.5}}/></div>
              <OwnerLangField value={editPatientData.owner_lang} onChange={l=>setEditPatientData(p=>({...p,owner_lang:l}))}/>
              <div><SL text="Emoji"/><input value={editPatientData.avatar||""} onChange={e=>setEditPatientData(p=>({...p,avatar:e.target.value}))} style={{...inp,width:60,textAlign:"center"}}/></div>
              <div onClick={()=>setEditPatientData(p=>({...p,survey_type:p.survey_type?null:"mobility"}))} style={{display:"inline-flex",alignItems:"flex-start",gap:8,cursor:"pointer"}}>
                <div style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${editPatientData.survey_type?BRAND:BORDER}`,background:editPatientData.survey_type?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}>
                  {editPatientData.survey_type&&<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                </div>
                <div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>Mobilitäts-Check aktivieren</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>Besitzer wird alle 4 Wochen um 13 kurze Fragen gebeten (Score 0–52)</div>
                </div>
              </div>
              <div onClick={()=>setEditPatientData(p=>({...p,edu_not_needed:!p.edu_not_needed}))} style={{display:"inline-flex",alignItems:"flex-start",gap:8,cursor:"pointer"}}>
                <div style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${editPatientData.edu_not_needed?BRAND:BORDER}`,background:editPatientData.edu_not_needed?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}>
                  {editPatientData.edu_not_needed&&<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                </div>
                <div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>Kein Merkblatt erforderlich</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>Blendet den Hinweis „Kein Merkblatt“ auf der Patientenkarte aus</div>
                </div>
              </div>
              <div style={{background:LIGHT,borderRadius:12,padding:"14px"}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,color:DARK,marginBottom:10}}>Login-Konto</div>
                {editPatientData.user_id&&getUserEmail(editPatientData.user_id)&&(
                  <div style={{display:"flex",alignItems:"center",gap:8,marginBottom:10,background:"white",borderRadius:10,padding:"10px 12px"}}>
                    <Icon name="mail" size={16} color={BRAND}/>
                    <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:"#102828",flex:1}}>{getUserEmail(editPatientData.user_id)}</span>
                  </div>
                )}
                {editPatientData.user_id&&getUserEmail(editPatientData.user_id)&&!resetEmailSent&&(
                  <button className="btn" onClick={()=>sendPasswordReset(getUserEmail(editPatientData.user_id))} style={{background:"white",border:`1.5px solid ${BRAND}`,borderRadius:9,padding:"8px 12px",fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:BRAND,display:"flex",alignItems:"center",gap:6,marginBottom:10}}>
                    <Icon name="mail" size={13} color={BRAND}/>Passwort-Reset Email senden
                  </button>
                )}
                {resetEmailSent&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:"#2E7D32",background:"#E8F5E9",borderRadius:8,padding:"8px 12px",marginBottom:10}}>Passwort-Reset Email gesendet.</div>}
                <div style={{display:"flex",gap:6,marginBottom:12}}>
                  {[["existing","Bestehend"],["new","Neu anlegen"],["none","Kein Login"]].map(([mode,label])=>(
                    <button key={mode} className="mode-btn" onClick={()=>setEditAccountMode(mode)} style={{borderColor:editAccountMode===mode?BRAND:BORDER,background:editAccountMode===mode?BRAND:"white",color:editAccountMode===mode?"#102828":MUTED}}>{label}</button>
                  ))}
                </div>
                {editAccountMode==="existing"&&(<>
                  <SearchInput value={userSearch} onChange={setUserSearch} placeholder="User suchen..."/>
                  <CustomSelect value={editPatientData._newUserId!==undefined?(editPatientData._newUserId||""):(editPatientData.user_id||"")} onChange={e=>setEditPatientData(p=>({...p,_newUserId:e.target.value||null}))}>
                    <option value="">Kein Login</option>
                    {filteredUsers.map(u=><option key={u.id} value={u.id}>{u.email}</option>)}
                  </CustomSelect>
                </>)}
                {editAccountMode==="new"&&(<>
                  <div style={{marginBottom:10}}><SL text="Email"/><input value={editPatientData.ownerEmail||""} onChange={e=>setEditPatientData(p=>({...p,ownerEmail:e.target.value}))} placeholder="besitzer@email.de" type="email" style={inp}/></div>
                  <div><SL text="Passwort"/><input value={editPatientData.ownerPassword||""} onChange={e=>setEditPatientData(p=>({...p,ownerPassword:e.target.value}))} placeholder="Mind. 6 Zeichen" type="text" style={inp}/></div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:8}}>Tipp: Email als initiales Passwort verwenden</div>
                </>)}
                {editAccountMode==="none"&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED}}>Kein App-Zugang für diesen Patienten.</div>}
              </div>
              <Missing items={editPatientMissing}/>
              <button className="btn" onClick={updatePatient} disabled={saving||editPatientMissing.length>0} style={{width:"100%",padding:"14px",borderRadius:12,background:editPatientMissing.length?BORDER:BRAND,color:editPatientMissing.length?DISABLED:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:"Änderungen speichern"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: ADD TEMPLATE */}
      {sheet==="addTemplate"&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Neue Übung erstellen" onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              <div><SL text="Titel *"/><input value={newTemplate.title} onChange={e=>setNewTemplate(p=>({...p,title:e.target.value}))} placeholder="z.B. Cavaletti-Stangen" style={inp}/></div>
              <div><SL text="Kategorie"/><MultiSelect options={CATEGORIES} selected={newTemplate.categories} onChange={v=>setNewTemplate(p=>({...p,categories:v}))} color={BRAND}/></div>
              <div><SL text="Zielregion"/><MultiSelect options={TARGET_REGIONS} selected={newTemplate.target_regions} onChange={v=>setNewTemplate(p=>({...p,target_regions:v}))} color={MID}/></div>
              <div><SL text="Schwierigkeit"/>
                <CustomSelect value={newTemplate.difficulty} onChange={e=>setNewTemplate(p=>({...p,difficulty:e.target.value}))}>
                  {["Leicht","Mittel","Schwer"].map(d=><option key={d}>{d}</option>)}
                </CustomSelect>
              </div>
              <div><SL text="Beschreibung"/><textarea value={newTemplate.description} onChange={e=>setNewTemplate(p=>({...p,description:e.target.value}))} rows={4} placeholder="Kurze Erklärung..." style={{...inp,resize:"vertical"}}/></div>
              <div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:7}}>
                  <SL text="Schritte"/>
                  <button className="btn" onClick={()=>setNewTemplate(p=>({...p,instructions:[...p.instructions,""]}))} style={{display:"flex",alignItems:"center",gap:4,padding:"4px 10px",borderRadius:8,background:BRAND+"20",fontSize:12,fontWeight:700,fontFamily:"'DM Sans',sans-serif",color:MID}}>
                    <Icon name="plus" size={12} color={MID}/>Schritt
                  </button>
                </div>
                {newTemplate.instructions.map((s,i)=>(
                  <div key={i} style={{display:"flex",gap:6,marginBottom:6,alignItems:"flex-start"}}>
                    <div style={{width:22,height:22,borderRadius:"50%",background:BRAND,color:"white",fontSize:11,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontFamily:"'DM Sans',sans-serif",marginTop:8}}>{i+1}</div>
                    <textarea value={s} onChange={e=>setNewTemplate(p=>({...p,instructions:p.instructions.map((x,j)=>j===i?e.target.value:x)}))} placeholder={`Schritt ${i+1}...`} rows={2} style={{...inp,flex:1,marginBottom:0,resize:"vertical"}}/>
                    {newTemplate.instructions.length>1&&<button className="btn" onClick={()=>setNewTemplate(p=>({...p,instructions:p.instructions.filter((_,j)=>j!==i)}))} style={{width:28,height:28,borderRadius:7,background:"#FFE8E8",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:8}}><Icon name="close" size={12} color="#C0392B"/></button>}
                  </div>
                ))}
              </div>
              <div><SL text="Bild"/><input value={newTemplate.image_url} onChange={e=>setNewTemplate(p=>({...p,image_url:e.target.value}))} placeholder="https://... oder hochladen" style={inp}/>
                <ImageUploadField id="imgUpNew" value={newTemplate.image_url} uploading={imageUploading} onUpload={f=>uploadImage(f,(u)=>setNewTemplate(p=>({...p,image_url:u})))}/></div>
              <div><SL text="Video (optional)"/><input value={newTemplate.video_url} onChange={e=>setNewTemplate(p=>({...p,video_url:e.target.value}))} placeholder="https://youtube.com/... oder hochladen" style={inp}/>
                <VideoUploadField id="vidUpNew" value={newTemplate.video_url} uploading={videoUploading}
                  onUpload={f=>uploadExerciseVideo(f,(u)=>setNewTemplate(p=>({...p,video_url:u})))}
                  onRemove={()=>removeExerciseVideo((u)=>setNewTemplate(p=>({...p,video_url:u})))}/></div>
              {/* Starter-Checkbox – nur FFD */}
              {practice.slug==="fitfundog"&&(
                <label style={{display:"flex",alignItems:"flex-start",gap:10,background:newTemplate.is_starter?"#E8F5E9":"#F8F8F8",border:`1.5px solid ${newTemplate.is_starter?"#4CAF50":BORDER}`,borderRadius:12,padding:"12px 14px",cursor:"pointer"}}>
                  <input type="checkbox" checked={!!newTemplate.is_starter} onChange={e=>setNewTemplate(p=>({...p,is_starter:e.target.checked}))} style={{width:18,height:18,marginTop:1,flexShrink:0,accentColor:"#4CAF50",cursor:"pointer"}}/>
                  <div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828"}}>Starter-Übung (Vorlage für andere Praxen)</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:3}}>Diese Übung wird sofort auch in allen anderen Praxen als Vorlage angelegt.</div>
                  </div>
                </label>
              )}
              <Missing items={[!newTemplate.title&&"Titel"]}/>
              <button className="btn" onClick={addTemplate} disabled={saving||!newTemplate.title} style={{width:"100%",padding:"14px",borderRadius:12,background:newTemplate.title?BRAND:BORDER,color:newTemplate.title?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:"Übung speichern"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: EDIT TEMPLATE */}
      {sheet==="editTemplate"&&editTemplateData&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Übung bearbeiten" onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              <div><SL text="Titel *"/><input value={editTemplateData.title} onChange={e=>setEditTemplateData(p=>({...p,title:e.target.value}))} style={inp}/></div>
              <div><SL text="Kategorie"/><MultiSelect options={CATEGORIES} selected={editTemplateData.categories||[]} onChange={v=>setEditTemplateData(p=>({...p,categories:v}))} color={BRAND}/></div>
              <div><SL text="Zielregion"/><MultiSelect options={TARGET_REGIONS} selected={editTemplateData.target_regions||[]} onChange={v=>setEditTemplateData(p=>({...p,target_regions:v}))} color={MID}/></div>
              <div><SL text="Schwierigkeit"/>
                <CustomSelect value={editTemplateData.difficulty} onChange={e=>setEditTemplateData(p=>({...p,difficulty:e.target.value}))}>
                  {["Leicht","Mittel","Schwer"].map(d=><option key={d}>{d}</option>)}
                </CustomSelect>
              </div>
              <div><SL text="Beschreibung"/><textarea value={editTemplateData.description||""} onChange={e=>setEditTemplateData(p=>({...p,description:e.target.value}))} rows={4} style={{...inp,resize:"vertical"}}/></div>
              <div>
                <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:7}}>
                  <SL text="Schritte"/>
                  <button className="btn" onClick={()=>setEditTemplateData(p=>({...p,instructions:[...(p.instructions||[]),""]}))}
                    style={{display:"flex",alignItems:"center",gap:4,padding:"4px 10px",borderRadius:8,background:BRAND+"20",fontSize:12,fontWeight:700,fontFamily:"'DM Sans',sans-serif",color:MID}}>
                    <Icon name="plus" size={12} color={MID}/>Schritt
                  </button>
                </div>
                {(editTemplateData.instructions&&editTemplateData.instructions.length>0?editTemplateData.instructions:[""]).map((s,i)=>(
                  <div key={i} style={{display:"flex",gap:6,marginBottom:6,alignItems:"flex-start"}}>
                    <div style={{width:22,height:22,borderRadius:"50%",background:BRAND,color:"white",fontSize:11,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,fontFamily:"'DM Sans',sans-serif",marginTop:8}}>{i+1}</div>
                    <textarea value={s} onChange={e=>setEditTemplateData(p=>({...p,instructions:(p.instructions||[]).map((x,j)=>j===i?e.target.value:x)}))} placeholder={`Schritt ${i+1}...`} rows={2} style={{...inp,flex:1,marginBottom:0,resize:"vertical"}}/>
                    {(editTemplateData.instructions||[]).length>1&&<button className="btn" onClick={()=>setEditTemplateData(p=>({...p,instructions:(p.instructions||[]).filter((_,j)=>j!==i)}))} style={{width:28,height:28,borderRadius:7,background:"#FFE8E8",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:8}}><Icon name="close" size={12} color="#C0392B"/></button>}
                  </div>
                ))}
              </div>
              <div><SL text="Bild"/><input value={editTemplateData.image_url||""} onChange={e=>setEditTemplateData(p=>({...p,image_url:e.target.value}))} placeholder="https://... oder hochladen" style={inp}/>
                <ImageUploadField id="imgUpEdit" value={editTemplateData.image_url||""} uploading={imageUploading} onUpload={f=>uploadImage(f,(u)=>setEditTemplateData(p=>({...p,image_url:u})))}/></div>
              <div><SL text="Video"/><input value={editTemplateData.video_url||""} onChange={e=>setEditTemplateData(p=>({...p,video_url:e.target.value}))} placeholder="https://youtube.com/... oder hochladen" style={inp}/>
                <VideoUploadField id="vidUpEdit" value={editTemplateData.video_url||""} uploading={videoUploading}
                  onUpload={f=>uploadExerciseVideo(f,(u)=>setEditTemplateData(p=>({...p,video_url:u})))}
                  onRemove={()=>removeExerciseVideo((u)=>setEditTemplateData(p=>({...p,video_url:u})))}/></div>
              {/* Starter-Checkbox – nur FFD */}
              {practice.slug==="fitfundog"&&(
                <label style={{display:"flex",alignItems:"flex-start",gap:10,background:editTemplateData.is_starter?"#E8F5E9":"#F8F8F8",border:`1.5px solid ${editTemplateData.is_starter?"#4CAF50":BORDER}`,borderRadius:12,padding:"12px 14px",cursor:"pointer"}}>
                  <input type="checkbox" checked={!!editTemplateData.is_starter} onChange={e=>setEditTemplateData(p=>({...p,is_starter:e.target.checked}))} style={{width:18,height:18,marginTop:1,flexShrink:0,accentColor:"#4CAF50",cursor:"pointer"}}/>
                  <div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828"}}>Starter-Übung (Vorlage für andere Praxen)</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:3}}>Diese Übung steht anderen Praxen als Vorlage zur Verfügung und kann auf sie übertragen werden.</div>
                  </div>
                </label>
              )}
              {/* Propagation checkbox */}
              <label style={{display:"flex",alignItems:"flex-start",gap:10,background:propagateTemplateUpdate?"#FFF8E1":"#F8F8F8",border:`1.5px solid ${propagateTemplateUpdate?"#FFB300":BORDER}`,borderRadius:12,padding:"12px 14px",cursor:"pointer"}}>
                <input type="checkbox" checked={propagateTemplateUpdate} onChange={e=>setPropagateTemplateUpdate(e.target.checked)} style={{width:18,height:18,marginTop:1,flexShrink:0,accentColor:BRAND,cursor:"pointer"}}/>
                <div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828"}}>Änderungen auf bestehende Patienten-Übungen übertragen</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:3}}>Alle Übungen, die auf dieser Vorlage basieren, werden ebenfalls aktualisiert (Titel, Beschreibung, Schritte, Bild, Video). Dauer und Häufigkeit bleiben unverändert.</div>
                </div>
              </label>
              {editTemplateData.is_starter&&practice.slug==="fitfundog"&&(
                <label style={{display:"flex",alignItems:"flex-start",gap:10,background:propagateStarterUpdate?"#FFF3E0":"#F8F8F8",border:`1.5px solid ${propagateStarterUpdate?"#FF9800":BORDER}`,borderRadius:12,padding:"12px 14px",cursor:"pointer"}}>
                  <input type="checkbox" checked={propagateStarterUpdate} onChange={e=>setPropagateStarterUpdate(e.target.checked)} style={{width:18,height:18,marginTop:1,flexShrink:0,accentColor:MID,cursor:"pointer"}}/>
                  <div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828"}}>Auch Startübungen anderer Praxen aktualisieren</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginTop:3}}>Die gleichnamige Vorlage wird in allen anderen Praxen ebenfalls aktualisiert — inklusive bereits zugewiesener Patientenübungen.</div>
                  </div>
                </label>
              )}
              <Missing items={[!editTemplateData.title&&"Titel"]}/>
              <button className="btn" onClick={updateTemplate} disabled={saving||!editTemplateData.title} style={{width:"100%",padding:"14px",borderRadius:12,background:editTemplateData.title?BRAND:BORDER,color:editTemplateData.title?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:"Änderungen speichern"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: ÜBUNG ANSEHEN */}
      {viewTemplateData&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()} style={{maxHeight:"85vh",overflowY:"auto"}}>
            <SheetHeader title={viewTemplateData.title} onClose={()=>{setViewTemplateData(null);requestAnimationFrame(()=>window.scrollTo(0,templateListScrollRef.current));}}/>
            <div style={{display:"flex",gap:6,flexWrap:"wrap",marginBottom:14}}>
              {(viewTemplateData.categories||[]).map(c=><span key={c} className="tag" style={{background:BRAND+"18",color:BRAND}}>{c}</span>)}
              {(viewTemplateData.target_regions||[]).map(r=><span key={r} className="tag" style={{background:MID+"18",color:MID}}>{r}</span>)}
              {viewTemplateData.difficulty&&<span className="tag" style={{background:(difficultyColor[viewTemplateData.difficulty]||BRAND)+"18",color:difficultyColor[viewTemplateData.difficulty]||BRAND}}>{viewTemplateData.difficulty}</span>}
              {viewTemplateData.is_starter&&<span className="tag" style={{background:"#F0F0F0",color:"#888"}}>Vorlage</span>}
            </div>
            {viewTemplateData.image_url&&(
              <div style={{borderRadius:14,overflow:"hidden",background:LIGHT,marginBottom:16}}>
                <img src={viewTemplateData.image_url} alt={viewTemplateData.title} style={{width:"100%",objectFit:"contain",display:"block"}}/>
              </div>
            )}
            {viewTemplateData.video_url&&(isDirectVideo(viewTemplateData.video_url)
              ?<video src={viewTemplateData.video_url} controls playsInline preload="metadata" muted style={{width:"100%",borderRadius:12,background:"#102828",height:260,display:"block",marginBottom:14}}/>
              :<a href={viewTemplateData.video_url} target="_blank" style={{display:"flex",alignItems:"center",gap:8,marginBottom:14,fontFamily:"'DM Sans',sans-serif",fontSize:13,color:BRAND,textDecoration:"none"}}><Icon name="play" size={16} color={BRAND}/>Video ansehen</a>)}
            {viewTemplateData.description&&(
              <div style={{marginBottom:16}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:700,color:"#102828",marginBottom:6}}>Beschreibung</div>
                <p style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:MUTED,lineHeight:1.6,margin:0}}>{viewTemplateData.description}</p>
              </div>
            )}
            {(viewTemplateData.instructions||[]).filter(Boolean).length>0&&(
              <div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:700,color:MUTED,textTransform:"uppercase",letterSpacing:".7px",marginBottom:10}}>Schritt für Schritt</div>
                {viewTemplateData.instructions.filter(Boolean).map((step,i)=>(
                  <div key={i} style={{display:"flex",gap:10,marginBottom:10,alignItems:"flex-start"}}>
                    <div style={{width:24,height:24,borderRadius:"50%",background:BRAND,color:"#102828",display:"flex",alignItems:"center",justifyContent:"center",fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:700,flexShrink:0}}>{i+1}</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:"#102828",lineHeight:1.5,paddingTop:2,textAlign:"left"}}>{step}</div>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>
      )}

      {/* CONFIRM SHEETS */}
      {sheet==="confirmDeleteEx"&&sheetData&&(<div className="overlay"><div className="sheet" onClick={e=>e.stopPropagation()}><div style={{display:"flex",justifyContent:"center",marginBottom:12}}><Icon name="trash" size={40} color="#C0392B"/></div><div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,marginBottom:8,textAlign:"center",color:"#102828"}}>Übung entfernen?</div><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:MUTED,marginBottom:22,textAlign:"center"}}><strong>{sheetData.title}</strong> wird dauerhaft entfernt.</div><div style={{display:"flex",gap:9}}><button className="btn" onClick={closeSheet} style={{flex:1,padding:"14px",borderRadius:12,background:LIGHT,color:MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{t.cancel}</button><button className="btn" onClick={()=>deleteExercise(sheetData.id)} style={{flex:1,padding:"14px",borderRadius:12,background:"#C0392B",color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{deleting?"...":t.remove}</button></div></div></div>)}
      {sheet==="confirmDeletePt"&&sheetData&&(<div className="overlay"><div className="sheet" onClick={e=>e.stopPropagation()}><div style={{display:"flex",justifyContent:"center",marginBottom:12}}><Icon name="trash" size={40} color="#C0392B"/></div><div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,marginBottom:8,textAlign:"center",color:"#102828"}}>Patient löschen?</div><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:MUTED,marginBottom:22,textAlign:"center"}}><strong>{sheetData.name}</strong> und alle Übungen werden dauerhaft gelöscht.</div><div style={{display:"flex",gap:9}}><button className="btn" onClick={closeSheet} style={{flex:1,padding:"14px",borderRadius:12,background:LIGHT,color:MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{t.cancel}</button><button className="btn" onClick={()=>deletePatient(sheetData.id)} style={{flex:1,padding:"14px",borderRadius:12,background:"#C0392B",color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{deleting?"...":t.delete}</button></div></div></div>)}
      {sheet==="confirmDeleteTmpl"&&sheetData&&(<div className="overlay"><div className="sheet" onClick={e=>e.stopPropagation()}><div style={{display:"flex",justifyContent:"center",marginBottom:12}}><Icon name="trash" size={40} color="#C0392B"/></div><div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,marginBottom:8,textAlign:"center",color:"#102828"}}>Übungsvorlage löschen?</div><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:MUTED,marginBottom:22,textAlign:"center"}}><strong>{sheetData.title}</strong> wird aus der Bibliothek gelöscht. Bereits zugewiesene Übungen bleiben erhalten.{(()=>{const n=new Set(planTemplateExercises.filter(pe=>pe.exercise_template_id===sheetData.id).map(pe=>pe.plan_template_id)).size;return n>0?` Sie wird außerdem aus ${n} ${n===1?"Behandlungsplan":"Behandlungsplänen"} entfernt.`:"";})()}</div><div style={{display:"flex",gap:9}}><button className="btn" onClick={closeSheet} style={{flex:1,padding:"14px",borderRadius:12,background:LIGHT,color:MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{t.cancel}</button><button className="btn" onClick={()=>deleteTemplate(sheetData.id)} style={{flex:1,padding:"14px",borderRadius:12,background:"#C0392B",color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{deleting?"...":t.delete}</button></div></div></div>)}
      {sheet==="confirmDeletePlan"&&sheetData&&(<div className="overlay"><div className="sheet" onClick={e=>e.stopPropagation()}><div style={{display:"flex",justifyContent:"center",marginBottom:12}}><Icon name="trash" size={40} color="#C0392B"/></div><div style={{fontFamily:"'Playfair Display',serif",fontSize:19,fontWeight:700,marginBottom:8,textAlign:"center",color:"#102828"}}>Plan löschen?</div><div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:MUTED,marginBottom:22,textAlign:"center"}}><strong>{sheetData.title}</strong> wird dauerhaft gelöscht. Bereits zugewiesene Patienten-Übungen bleiben erhalten.</div><div style={{display:"flex",gap:9}}><button className="btn" onClick={closeSheet} style={{flex:1,padding:"14px",borderRadius:12,background:LIGHT,color:MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{t.cancel}</button><button className="btn" onClick={()=>deletePlanTemplate(sheetData.id)} style={{flex:1,padding:"14px",borderRadius:12,background:"#C0392B",color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700}}>{deleting?"...":t.delete}</button></div></div></div>)}

      {/* SHEET: ADD PLAN */}
      {(sheet==="addPlan"||sheet==="editPlan")&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={sheet==="addPlan"?"Neuer Behandlungsplan":"Plan bearbeiten"} onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              <div><SL text="Name des Plans *"/><input value={sheet==="addPlan"?newPlan.title:editPlanData?.title||""} onChange={e=>sheet==="addPlan"?setNewPlan(p=>({...p,title:e.target.value})):setEditPlanData(p=>({...p,title:e.target.value}))} placeholder="z.B. Hüft-Reha Phase 1" style={inp}/></div>
              <div><SL text="Notiz (optional)"/><textarea value={sheet==="addPlan"?newPlan.note:editPlanData?.note||""} onChange={e=>sheet==="addPlan"?setNewPlan(p=>({...p,note:e.target.value})):setEditPlanData(p=>({...p,note:e.target.value}))} rows={2} placeholder="z.B. Für Hunde nach OP, Woche 1–4" style={{...inp,resize:"vertical"}}/></div>

              {/* Exercise list in plan */}
              <div>
                <SL text="Übungen im Plan"/>
                {planExerciseDraft.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:ACCENT,textAlign:"center",padding:"8px 0"}}>Noch keine Übungen hinzugefügt.</div>}
                <div style={{display:"flex",flexDirection:"column",gap:5,marginBottom:8}}>
                  {planExerciseDraft.map((ex,idx)=>{
                    const tmpl=templates.find(t=>t.id===ex.exercise_template_id);
                    return(
                      <div key={idx} style={{background:LIGHT,borderRadius:10,padding:"8px 10px"}}>
                        <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:"#102828",marginBottom:6}}>{tmpl?.title||"Unbekannte Übung"}</div>
                        <div style={{display:"flex",alignItems:"center",gap:6}}>
                          <input value={ex.default_duration} onChange={e=>setPlanExerciseDraft(prev=>prev.map((x,i)=>i===idx?{...x,default_duration:e.target.value}:x))} placeholder="Dauer..." style={{...inp,fontSize:16,padding:"4px 8px",flex:1}}/>
                          <div style={{display:"flex",alignItems:"center",gap:3,flexShrink:0}}>
                            <button className="btn" onClick={()=>setPlanExerciseDraft(prev=>prev.map((x,i)=>i===idx?{...x,default_repeat_count:Math.max(1,(x.default_repeat_count||1)-1)}:x))} style={{width:22,height:22,borderRadius:5,background:"white",border:`1px solid ${BORDER}`,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700,color:DARK}}>−</button>
                            <span style={{fontFamily:"'Playfair Display',serif",fontSize:13,fontWeight:700,color:DARK,minWidth:20,textAlign:"center"}}>{ex.default_repeat_count||1}x</span>
                            <button className="btn" onClick={()=>setPlanExerciseDraft(prev=>prev.map((x,i)=>i===idx?{...x,default_repeat_count:Math.min(7,(x.default_repeat_count||1)+1)}:x))} style={{width:22,height:22,borderRadius:5,background:BRAND,display:"flex",alignItems:"center",justifyContent:"center",fontSize:14,fontWeight:700,color:"#102828"}}>+</button>
                          </div>
                          <button className="btn" onClick={()=>setPlanExerciseDraft(prev=>prev.filter((_,i)=>i!==idx))} style={{width:22,height:22,borderRadius:5,background:"#FFE8E8",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                            <Icon name="trash" size={11} color="#C0392B"/>
                          </button>
                        </div>
                        <div style={{display:"flex",alignItems:"center",gap:6,marginTop:6}}>
                          <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,flexShrink:0}}>Phase: Woche</span>
                          <input type="number" min="1" max="52" value={ex.start_week||""} onChange={e=>setPlanExerciseDraft(prev=>prev.map((x,i)=>i===idx?{...x,start_week:e.target.value?parseInt(e.target.value):""}:x))} placeholder="von" style={{...inp,fontSize:16,padding:"4px 8px",width:62}}/>
                          <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>bis</span>
                          <input type="number" min="1" max="52" value={ex.end_week||""} onChange={e=>setPlanExerciseDraft(prev=>prev.map((x,i)=>i===idx?{...x,end_week:e.target.value?parseInt(e.target.value):""}:x))} placeholder="bis" style={{...inp,fontSize:16,padding:"4px 8px",width:62}}/>
                          <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:10.5,color:MUTED}}>(leer = immer)</span>
                        </div>
                      </div>
                    );
                  })}
                </div>

                {/* Add exercise to plan */}
                <div style={{background:PALE,borderRadius:10,padding:"10px",border:`1.5px dashed ${BRAND}50`}}>
                  <SL text="Übung hinzufügen"/>
                  <div style={{display:"flex",flexDirection:"column",gap:4,maxHeight:200,overflowY:"auto",border:`1px solid ${LIGHT}`,borderRadius:9,padding:4,background:"white"}}>
                    {templates.map(tmpl=>(
                      <div key={tmpl.id} className={"tmpl-row"+(selectedPlanTemplate?.id===tmpl.id?" sel":"")} onClick={()=>setSelectedPlanTemplate(selectedPlanTemplate?.id===tmpl.id?null:tmpl)}>
                        {tmpl.image_url?<img src={tmpl.image_url} alt={tmpl.title} style={{width:26,height:26,borderRadius:5,objectFit:"contain",flexShrink:0,background:LIGHT,padding:1}}/>
                          :<div style={{width:26,height:26,borderRadius:5,background:LIGHT,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}><Icon name="paw" size={12} color={ACCENT}/></div>}
                        <div style={{flex:1,fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,color:"#102828"}}>{tmpl.title}</div>
                        {selectedPlanTemplate?.id===tmpl.id&&<Icon name="check" size={13} color={BRAND}/>}
                      </div>
                    ))}
                    {templates.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:ACCENT,textAlign:"center",padding:"10px 0"}}>{lacks("templates")?t.notLoaded:"Keine Übungsvorlagen vorhanden."}</div>}
                  </div>
                  <button className="btn" disabled={!selectedPlanTemplate} onClick={()=>{
                    if(!selectedPlanTemplate)return;
                    setPlanExerciseDraft(prev=>[...prev,{exercise_template_id:selectedPlanTemplate.id,default_duration:"",default_repeat_count:1,sort_order:prev.length}]);
                    setSelectedPlanTemplate(null);
                  }} style={{marginTop:8,width:"100%",padding:"9px",borderRadius:9,background:selectedPlanTemplate?BRAND:BORDER,color:selectedPlanTemplate?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:700,display:"flex",alignItems:"center",justifyContent:"center",gap:6}}>
                    <Icon name="plus" size={13} color={selectedPlanTemplate?"#102828":BORDER}/> Zum Plan hinzufügen
                  </button>
                </div>
              </div>

              <Missing items={[!(sheet==="addPlan"?newPlan.title:editPlanData?.title)&&"Name des Plans"]}/>
              <button className="btn" disabled={saving||(sheet==="addPlan"?!newPlan.title:!editPlanData?.title)} onClick={sheet==="addPlan"?addPlanTemplate:updatePlanTemplate}
                style={{width:"100%",padding:"14px",borderRadius:12,background:(sheet==="addPlan"?newPlan.title:editPlanData?.title)?BRAND:BORDER,color:(sheet==="addPlan"?newPlan.title:editPlanData?.title)?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:sheet==="addPlan"?"Plan speichern":"Änderungen speichern"}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: PLAN ZUGEWIESEN – MAIL SENDEN */}
      {/* SHEET: MERKBLATT ANLEGEN / BEARBEITEN (Admin, seit 069) */}
      {(sheet==="addSheet"||sheet==="editSheet"||editSheetData)&&(()=>{
        const isEdit=!!editSheetData;
        const d=isEdit?editSheetData:newSheet;
        const setD=isEdit?(fn)=>setEditSheetData(p=>({...p,...fn(p)})):(fn)=>setNewSheet(p=>({...p,...fn(p)}));
        const valid=d.title.trim()&&d.content.trim();
        const isFFD=practice?.slug==="fitfundog";
        return(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={isEdit?"Merkblatt bearbeiten":"Neues Merkblatt"} onClose={closeSheet}/>
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              <div><SL text="Titel"/><input value={d.title} onChange={e=>setD(()=>({title:e.target.value}))} placeholder="z.B. Arthrose beim Hund" style={inp}/></div>
              <div>
                <SL text="Das Wichtigste in 3 Punkten"/>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginBottom:6,marginTop:-2}}>Erscheint oben hervorgehoben. Die kurzen Kern-Handlungen, die der Besitzer auf jeden Fall behalten soll.</div>
                <div style={{display:"flex",flexDirection:"column",gap:6}}>
                  {[0,1,2].map(i=>(
                    <textarea key={i} value={d.key_points?.[i]||""} onChange={e=>setD(p=>{const kp=[...(p.key_points||["","",""])];kp[i]=e.target.value;return{key_points:kp};})} placeholder={`Kernpunkt ${i+1}`} rows={2} style={{...inp,resize:"vertical"}}/>
                  ))}
                </div>
              </div>
              <div><SL text="Ausführlicher Text"/><textarea value={d.content} onChange={e=>setD(()=>({content:e.target.value}))} rows={9} placeholder="Erkläre die Erkrankung, warum die Übungen helfen, worauf im Alltag zu achten ist..." style={{...inp,resize:"vertical",lineHeight:1.55}}/></div>
              <div><SL text="Bild (optional)"/><input value={d.image_url||""} onChange={e=>setD(()=>({image_url:e.target.value,image_focus:null}))} placeholder="https://... oder hochladen" style={inp}/>
                <ImageUploadField id="imgUpSheet" value={d.image_url||""} uploading={imageUploading} onUpload={f=>uploadImage(f,(u)=>setD(()=>({image_url:u,image_focus:null})))}/>
                {d.image_url?.trim()&&<ImageFocusPicker url={d.image_url.trim()} value={d.image_focus} onChange={v=>setD(()=>({image_focus:v}))}/>}</div>
              {isFFD&&(
                <div onClick={()=>setD(p=>({is_global:!p.is_global}))} style={{display:"inline-flex",alignItems:"flex-start",gap:8,cursor:"pointer"}}>
                  <div style={{width:16,height:16,borderRadius:4,border:`1.5px solid ${d.is_global?BRAND:BORDER}`,background:d.is_global?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}>
                    {d.is_global&&<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                  </div>
                  <div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>Zentrales Merkblatt</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>Für alle Praxen sichtbar und zuweisbar. Nur ihr könnt es bearbeiten.</div>
                  </div>
                </div>
              )}
              {isFFD&&(
                <div onClick={()=>{setSheetReviewPrompt(false);setD(p=>({reviewed_at:p.reviewed_at?null:new Date().toISOString()}));}} style={{display:"flex",alignItems:"flex-start",gap:8,cursor:"pointer",background:d.reviewed_at?"#E8F5E9":LIGHT,borderRadius:10,padding:"10px 12px"}}>
                  <div style={{width:18,height:18,borderRadius:5,border:`1.5px solid ${d.reviewed_at?"#2E7D32":BORDER}`,background:d.reviewed_at?"#2E7D32":"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}>
                    {d.reviewed_at&&<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="white" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                  </div>
                  <div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828"}}>Fachlich geprüft</div>
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>{d.reviewed_at?`Geprüft am ${new Date(d.reviewed_at).toLocaleDateString("de-DE")}. `:""}Nur intern bei Fit Fun Dog sichtbar.</div>
                  </div>
                </div>
              )}
              {isEdit&&(d.title_en||d.title_es)&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>Übersetzungen (EN/ES) sind hinterlegt und bleiben beim Speichern erhalten.</div>}
              <Missing items={[!d.title.trim()&&"Titel",!d.content.trim()&&"Ausführlicher Text"]}/>
              {isEdit&&sheetReviewPrompt&&(
                <div style={{background:"#FFF4E5",borderRadius:12,padding:"12px 14px"}}>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#102828",marginBottom:4}}>Inhalt wurde geändert</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginBottom:10}}>Dieses Merkblatt war fachlich geprüft. Soll die Prüfung zurückgesetzt werden?</div>
                  <div style={{display:"flex",gap:8}}>
                    <button className="btn" onClick={()=>updateSheet(true)} disabled={saving} style={{flex:1,padding:"10px",borderRadius:10,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>Zurücksetzen</button>
                    <button className="btn" onClick={()=>updateSheet(false)} disabled={saving} style={{flex:1,padding:"10px",borderRadius:10,background:"white",border:`1.5px solid ${BORDER}`,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>Haken behalten</button>
                  </div>
                </div>
              )}
              {!(isEdit&&sheetReviewPrompt)&&<button className="btn" onClick={isEdit?()=>updateSheet():addSheet} disabled={saving||!valid} style={{width:"100%",padding:"14px",borderRadius:12,background:valid?BRAND:BORDER,color:valid?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
                {saving?t.saving:(isEdit?"Speichern":"Anlegen")}
              </button>}
            </div>
          </div>
        </div>
        );
      })()}

      {/* SHEET: NÄCHSTE SCHRITTE NACH NEUANLAGE (seit 108) */}
      {sheet==="nextSteps"&&nextStepsPid&&(()=>{
        const np=patients.find(x=>x.id===nextStepsPid);
        if(!np)return null;
        const steps=[
          {key:"befund",label:"Befund anlegen",done:befundPatientIds.has(np.id),go:()=>{closeSheet();setBefundPatient(np);window.scrollTo(0,0);}},
          {key:"edu",label:"Merkblatt zuweisen",done:sheetAssignedIds(np.id).length>0||!!np.edu_not_needed,skipped:!!np.edu_not_needed&&sheetAssignedIds(np.id).length===0,go:()=>{closeSheet();setEduOnlyWithSheets(false);setEduAssignPatient(np);setEduTab("assign");setPracticeTab("education");window.scrollTo(0,0);}},
        ];
        const allDone=steps.every(x=>x.done);
        const finish=()=>{closeSheet();setNextStepsPid(null);};
        return(
          <div className="overlay">
            <div className="sheet" onClick={e=>e.stopPropagation()}>
              <SheetHeader title={`Nächste Schritte für ${np.name||"den Patienten"}`} onClose={finish}/>
              <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:14}}>{allDone?"Alles erledigt.":"Was noch fehlt, ist unten offen. Nach jedem Schritt kommst du hierher zurück."}</div>
              <div style={{display:"flex",flexDirection:"column",gap:10,marginBottom:18}}>
                {steps.map(st=>(<div key={st.key}>
                  <button className="btn" onClick={st.go} style={{display:"flex",alignItems:"center",gap:12,width:"100%",textAlign:"left",padding:"14px",borderRadius:12,border:`1.5px solid ${st.done?BORDER:BRAND}`,background:st.done?LIGHT:"white",minHeight:52}}>
                    <div style={{width:22,height:22,borderRadius:"50%",border:`1.5px solid ${st.done?BRAND:BORDER}`,background:st.done?BRAND:"white",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                      {st.done&&<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="#102828" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round"><polyline points="20 6 9 17 4 12"/></svg>}
                    </div>
                    <div style={{flex:1,fontFamily:"'DM Sans',sans-serif",fontSize:14,fontWeight:700,color:st.done?MUTED:"#102828"}}>{st.label}{st.done&&<span style={{fontWeight:400}}>{st.skipped?" · nicht erforderlich":" · erledigt"}</span>}</div>
                    <Icon name="chevron" size={13} color={ACCENT}/>
                  </button>
                  {st.key==="edu"&&!st.done&&(
                    <button className="btn" onClick={()=>setEduNotNeeded(np.id,true)} style={{display:"block",margin:"6px 0 0 auto",padding:"6px 4px",background:"none",color:MUTED,fontFamily:"'DM Sans',sans-serif",fontSize:12,fontWeight:600,textDecoration:"underline"}}>Kein Merkblatt erforderlich</button>
                  )}
                </div>))}
              </div>
              <button className="btn" onClick={finish} style={{width:"100%",padding:"13px",borderRadius:11,background:allDone?BRAND:LIGHT,color:allDone?"#102828":DARK,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>{allDone?"Fertig":"Später"}</button>
            </div>
          </div>
        );
      })()}

      {/* SHEET: MERKBLATT LÖSCHEN BESTÄTIGEN (seit 069) */}
      {sheet==="confirmDeleteSheet"&&sheetData&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Merkblatt löschen?" onClose={closeSheet}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:DARK,lineHeight:1.6,marginBottom:18}}>
              „{sheetData.title}" wird endgültig gelöscht und bei allen zugewiesenen Patienten entfernt.
            </div>
            <div style={{display:"flex",gap:10}}>
              <button className="btn" onClick={closeSheet} style={{flex:1,padding:"13px",borderRadius:11,background:LIGHT,color:DARK,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>Abbrechen</button>
              <button className="btn" onClick={()=>{const id=sheetData.id;closeSheet();deleteSheet(id);}} style={{flex:1,padding:"13px",borderRadius:11,background:"#C0392B",color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>Löschen</button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: MERKBLATT-DETAIL (Owner, seit 069) */}
      {/* SHEET: NEUIGKEITEN (Besitzer, seit 096) */}
      {newsOpen&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.newsTitle} onClose={closeNews}/>
            {isAdmin&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginBottom:12}}>So sehen die Besitzer die Beiträge. Mit dem Stift korrigierst du einen Beitrag, ohne dass eine neue Push-Nachricht verschickt wird.</div>}
            {news.length===0&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:MUTED,textAlign:"center",padding:"20px 0"}}>{newsFailed&&!newsLoaded?t.notLoaded:t.newsEmpty}</div>}
            <div style={{display:"flex",flexDirection:"column",gap:12}}>
              {news.map(n=>newsEdit?.id===n.id?(
                <div key={n.id} className="card" style={{padding:"14px 16px",display:"flex",flexDirection:"column",gap:10}}>
                  <div><SL text="Überschrift"/><input value={newsEdit.title} onChange={e=>setNewsEdit(p=>({...p,title:e.target.value}))} style={inp}/></div>
                  <div><SL text="Text"/><textarea value={newsEdit.body} onChange={e=>setNewsEdit(p=>({...p,body:e.target.value}))} rows={7} style={{...inp,resize:"vertical",lineHeight:1.5}}/></div>
                  <div style={{display:"flex",gap:8}}>
                    <button className="btn" onClick={saveNewsEdit} disabled={newsPosting||!newsEdit.title.trim()||!newsEdit.body.trim()} style={{flex:1,padding:"11px",borderRadius:10,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>{newsPosting?"Wird gespeichert...":"Speichern"}</button>
                    <button className="btn" onClick={()=>setNewsEdit(null)} style={{flex:1,padding:"11px",borderRadius:10,background:"white",border:`1.5px solid ${BORDER}`,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:13}}>Abbrechen</button>
                  </div>
                </div>
              ):(
                <div key={n.id} className="card" style={{padding:"14px 16px",position:"relative"}}>
                  {isAdmin&&<button className="iBtn" aria-label="Beitrag bearbeiten" onClick={()=>setNewsEdit({id:n.id,title:n.title,body:n.body})} style={{position:"absolute",top:10,right:10,background:BRAND+"20"}}><Icon name="edit" size={14} color={MID}/></button>}
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginBottom:4}}>{new Date(n.created_at).toLocaleDateString(lang==="en"?"en-GB":lang==="es"?"es-ES":"de-DE",{day:"numeric",month:"long",year:"numeric"})}</div>
                  <div style={{fontFamily:"'Playfair Display',serif",fontSize:16,fontWeight:700,color:DARK,marginBottom:6,paddingRight:isAdmin?36:0}}>{n.title}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:"#102828",lineHeight:1.6,whiteSpace:"pre-wrap"}}>{n.body}</div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {selectedSheet&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={exT(selectedSheet,"title")} onClose={()=>setSelectedSheet(null)}/>
            {selectedSheet.image_url&&<div style={{width:"100%",borderRadius:14,overflow:"hidden",marginBottom:16,background:LIGHT}}><img src={selectedSheet.image_url} alt={exT(selectedSheet,"title")} style={{width:"100%",height:"auto",maxHeight:240,objectFit:"cover",objectPosition:focusPos(selectedSheet.image_focus),display:"block"}}/></div>}
            {(()=>{const kp=exT(selectedSheet,"key_points")||[];return kp.length>0?(
              <div style={{background:LIGHT,borderRadius:14,padding:"14px 16px",marginBottom:16}}>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,color:DARK,marginBottom:10}}>{t.keyPointsTitle}</div>
                <div style={{display:"flex",flexDirection:"column",gap:9}}>
                  {kp.map((point,i)=>(
                    <div key={i} style={{display:"flex",gap:10,alignItems:"flex-start"}}>
                      <div style={{width:20,height:20,borderRadius:"50%",background:BRAND,display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0,marginTop:1}}><Icon name="check" size={12} color="#102828"/></div>
                      <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13.5,fontWeight:600,color:"#102828",lineHeight:1.45}}>{point}</div>
                    </div>
                  ))}
                </div>
              </div>
            ):null;})()}
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:DARK,lineHeight:1.7,whiteSpace:"pre-wrap"}}>{exT(selectedSheet,"content")}</div>
          </div>
        </div>
      )}

      {/* SHEET: MOBILITAETS-CHECK (Owner, seit 066) */}
      {surveySheet&&ownerPatient&&(()=>{
        const qs=SURVEY_QUESTIONS[lang]||SURVEY_QUESTIONS.de;
        const scale=SURVEY_SCALE[lang]||SURVEY_SCALE.de;
        const answered=Object.keys(surveyAnswers).length;
        const complete=answered>=qs.length;
        const lastSurvey=surveys.find(sv=>sv.patient_id===ownerPatient.id);
        return(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.surveyTitle} onClose={()=>setSurveySheet(false)}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12.5,color:MUTED,marginBottom:14}}>{lastSurvey?t.surveyPrevIntro(new Date(lastSurvey.created_at).toLocaleDateString(locale,{day:"2-digit",month:"2-digit",year:"numeric"})):t.surveyIntro}</div>
            <div style={{display:"flex",flexDirection:"column",gap:16}}>
              {qs.map((q,i)=>{
                const prevVal=lastSurvey?.answers?.[i];
                return(
                <div key={i}>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:"#102828",marginBottom:prevVal!=null?3:7}}>{i+1}. {q}</div>
                  {prevVal!=null&&(
                    <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,fontWeight:600,color:MID,marginBottom:7}}>{t.surveyPrevAnswer(prevVal,scale[prevVal])}</div>
                  )}
                  <div style={{display:"flex",gap:5}}>
                    {scale.map((lab,v)=>{
                      const isSel=surveyAnswers[i]===v;
                      const isPrev=prevVal===v;
                      return(
                      <button key={v} className="btn" onClick={()=>setSurveyAnswers(a=>({...a,[i]:v}))}
                        style={{flex:1,padding:"7px 2px",borderRadius:9,border:`1.5px solid ${isSel?BRAND:(isPrev?MID:BORDER)}`,background:isSel?BRAND:(isPrev?MID+"2E":"white"),fontFamily:"'DM Sans',sans-serif",lineHeight:1.25,textAlign:"center",position:"relative"}}>
                        {isPrev&&!isSel&&(
                          <div style={{position:"absolute",top:-7,left:"50%",transform:"translateX(-50%)",width:14,height:14,borderRadius:"50%",background:MID,display:"flex",alignItems:"center",justifyContent:"center"}}>
                            <Icon name="clock" size={8} color="white"/>
                          </div>
                        )}
                        <div style={{fontSize:13,fontWeight:700,color:isSel?"#102828":DARK}}>{v}</div>
                        <div style={{fontSize:9,fontWeight:500,color:isSel?"#102828":(isPrev?MID:MUTED)}}>{lab}</div>
                      </button>
                      );
                    })}
                  </div>
                </div>
                );
              })}
            </div>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,textAlign:"center",margin:"14px 0 10px"}}>{t.surveyProgress(answered,qs.length)}</div>
            <button className="btn" onClick={()=>submitSurvey()} disabled={saving||!complete}
              style={{width:"100%",padding:"14px",borderRadius:12,background:complete?BRAND:BORDER,color:complete?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
              {saving?t.saving:t.surveySubmit}
            </button>
          </div>
        </div>
        );
      })()}

      {planAssignDone&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Plan erfolgreich zugewiesen" onClose={()=>{setPlanAssignDone(null);closeSheet();}}/>
            <div style={{background:"#E8F5E9",borderRadius:12,padding:"14px 16px",marginBottom:18,display:"flex",alignItems:"center",gap:12}}>
              <div style={{width:36,height:36,borderRadius:10,background:"#2E7D32"+"18",display:"flex",alignItems:"center",justifyContent:"center",flexShrink:0}}>
                <Icon name="check" size={20} color="#2E7D32"/>
              </div>
              <div>
                <div style={{fontFamily:"'Playfair Display',serif",fontSize:14,fontWeight:700,color:"#2E7D32"}}>Zugewiesen!</div>
                <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:12,color:MUTED,marginTop:2}}>{planAssignDone.plan.title} → {planAssignDone.patient.name}</div>
              </div>
            </div>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:DARK,marginBottom:18}}>
              Möchtest du {planAssignDone.patient.owner} per Mail informieren, dass der neue Plan verfügbar ist?
            </div>
            {lacks("emails")||lacks("mail")?(
              <div style={{background:"#F6E6E2",borderRadius:10,padding:"12px 14px",marginBottom:14,fontFamily:"'DM Sans',sans-serif",fontSize:13,color:"#A8401A"}}>Email-Adresse oder Mail-Vorlage: {t.notLoaded}</div>
            ):getUserEmail(planAssignDone.patient.user_id)?(
              <>
                <div style={{background:PALE,borderRadius:10,padding:"10px 14px",marginBottom:14,border:`1.5px solid ${LIGHT}`}}>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED,marginBottom:3}}>Mail wird gesendet an · Vorlage: {MAIL_LANGS.find(([l])=>l===mailLangFor(planAssignDone.patient))[1]}</div>
                  <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,color:DARK}}>{getUserEmail(planAssignDone.patient.user_id)}</div>
                </div>
                <a href={mailtoFor(planAssignDone.patient)}
                  onClick={()=>setTimeout(()=>{setPlanAssignDone(null);closeSheet();},500)}
                  style={{display:"flex",alignItems:"center",justifyContent:"center",gap:8,width:"100%",padding:"14px",borderRadius:12,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15,textDecoration:"none",boxSizing:"border-box",marginBottom:10}}>
                  <Icon name="mail" size={17} color="#102828"/> Mail öffnen
                </a>
              </>
            ):(
              <div style={{background:"#FFF3E0",borderRadius:10,padding:"12px 14px",marginBottom:14,fontFamily:"'DM Sans',sans-serif",fontSize:13,color:"#E65100"}}>Diesem Patienten ist kein Mail-Account zugeordnet.</div>
            )}
            <button className="btn" onClick={()=>{setPlanAssignDone(null);closeSheet();}}
              style={{width:"100%",padding:"13px",borderRadius:12,background:LIGHT,color:MUTED,fontFamily:"'DM Sans',sans-serif",fontWeight:600,fontSize:14}}>
              Überspringen
            </button>
          </div>
        </div>
      )}

      {/* SHEET: VIEW FEEDBACK (Therapist) */}
      {viewFeedbackEx&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title="Feedback vom Besitzer" onClose={()=>setViewFeedbackEx(null)}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:16}}>{viewFeedbackEx.title}</div>
            {(()=>{
              const exFeedbacks=feedbacks.filter(f=>f.exercise_id===viewFeedbackEx.id);
              if(exFeedbacks.length===0)return <div style={{textAlign:"center",padding:"24px 0",color:ACCENT,fontFamily:"'DM Sans',sans-serif",fontSize:14}}>{lacks("feedback")?t.notLoaded:"Noch kein Feedback vorhanden."}</div>;
              return(
                <div style={{display:"flex",flexDirection:"column",gap:10}}>
                  {exFeedbacks.map((fb,i)=>(
                    <div key={fb.id} style={{background:PALE,borderRadius:12,padding:"14px 16px",borderLeft:`4px solid ${PAIN_COLORS[fb.pain_level]}`}}>
                      <div style={{display:"flex",justifyContent:"space-between",alignItems:"center",marginBottom:fb.comment?8:0}}>
                        <div style={{display:"flex",alignItems:"center",gap:8}}>
                          <span style={{fontFamily:"'Playfair Display',serif",fontSize:22,fontWeight:700,color:PAIN_COLORS[fb.pain_level]}}>{fb.pain_level}</span>
                          <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:PAIN_COLORS[fb.pain_level]}}>{t.painLabels[fb.pain_level]}</span>
                        </div>
                        <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:11,color:MUTED}}>{new Date(fb.created_at).toLocaleDateString("de-DE",{day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit"})}</span>
                      </div>
                      {fb.comment&&<div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:DARK,lineHeight:1.6}}>„{fb.comment}"</div>}
                    </div>
                  ))}
                </div>
              );
            })()}
          </div>
        </div>
      )}

      {/* SHEET: FEEDBACK */}
      {feedbackSheet&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.reportSymptom} onClose={closeFeedback}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:16}}>{exT(feedbackSheet,"title")}</div>
            <div style={{marginBottom:18}}>
              <SL text={t.painLevel}/>
              <div style={{display:"flex",gap:8,marginTop:4}}>
                {[1,2,3,4,5].map(n=>(
                  <button key={n} className="btn" onClick={()=>setFeedbackPain(n)} style={{flex:1,padding:"12px 0",borderRadius:10,border:`2px solid ${feedbackPain===n?PAIN_COLORS[n]:BORDER}`,background:feedbackPain===n?PAIN_COLORS[n]+"18":"white",display:"flex",flexDirection:"column",alignItems:"center",gap:3}}>
                    <span style={{fontFamily:"'Playfair Display',serif",fontSize:18,fontWeight:700,color:feedbackPain===n?PAIN_COLORS[n]:DARK}}>{n}</span>
                    <span style={{fontFamily:"'DM Sans',sans-serif",fontSize:9,fontWeight:600,color:feedbackPain===n?PAIN_COLORS[n]:MUTED,textAlign:"center",lineHeight:1.2}}>{t.painLabels[n]}</span>
                  </button>
                ))}
              </div>
            </div>
            <div style={{marginBottom:18}}>
              <SL text={t.commentOptional}/>
              <textarea value={feedbackComment} onChange={e=>setFeedbackComment(e.target.value)} rows={3} placeholder={t.feedbackPlaceholder} style={{...inp,resize:"vertical"}}/>
            </div>
            <button className="btn" onClick={()=>saveFeedback()} disabled={saving||feedbackPain===0} style={{width:"100%",padding:"14px",borderRadius:12,background:feedbackPain>0?BRAND:BORDER,color:feedbackPain>0?"#102828":DISABLED,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
              {saving?t.saving:t.saveFinding}
            </button>
          </div>
        </div>
      )}

      {/* SHEET: APP FEEDBACK */}
      {historyPatient&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={`Verlauf – ${historyPatient.name}`} onClose={closeHistory}/>
            <PatientHistory
              patExs={exercises.filter(e=>e.patient_id===historyPatient.id)}
              data={historyData}
              loading={historyLoading}
            />
          </div>
        </div>
      )}
      {showAppFeedback&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.feedbackTitle} onClose={()=>setShowAppFeedback(false)}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:MUTED,marginBottom:14}}>
              {t.fbIntro}
            </div>
            <textarea value={appFeedbackText} onChange={e=>setAppFeedbackText(e.target.value)} rows={5}
              placeholder={t.fbPlaceholder} style={{...inp,resize:"vertical",marginBottom:14}}/>
            <a href={isAdmin?`mailto:${practice.feedback_email_dev}?subject=${practice.practice_name} App-Feedback&body=${encodeURIComponent(appFeedbackText)}`:`mailto:${practice.contact_email}?subject=${practice.practice_name} Feedback&body=${encodeURIComponent(appFeedbackText)}`}
              onClick={()=>setTimeout(()=>setShowAppFeedback(false),500)}
              style={{display:"block",width:"100%",padding:"14px",borderRadius:12,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15,textAlign:"center",textDecoration:"none",boxSizing:"border-box"}}>
              {t.fbSend}
            </a>
          </div>
        </div>
      )}

      {/* SHEET: ABMELDEN BESTÄTIGEN (seit 087) */}
      {confirmLogout&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.logoutTitle} onClose={()=>setConfirmLogout(false)}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:DARK,lineHeight:1.6,marginBottom:18}}>{t.logoutText}</div>
            {draftIds.length>0&&<div style={{background:"#F6E6E2",color:"#A8401A",borderRadius:12,padding:"12px 14px",marginBottom:18,fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:600,lineHeight:1.5}}>Nicht gespeicherte Befundung bei: {draftIds.map(id=>patients.find(p=>p.id===id)?.name||"unbekanntem Tier").join(", ")}. Beim Abmelden werden diese Eingaben von diesem Gerät gelöscht.</div>}
            <div style={{display:"flex",gap:10}}>
              <button className="btn" onClick={()=>setConfirmLogout(false)} style={{flex:1,padding:"13px",borderRadius:11,background:LIGHT,color:DARK,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>{t.cancel}</button>
              <button className="btn" onClick={()=>{setConfirmLogout(false);handleLogout();}} style={{flex:1,padding:"13px",borderRadius:11,background:DARK,color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>{t.logoutConfirm}</button>
            </div>
          </div>
        </div>
      )}

      {/* SHEET: DELETE ACCOUNT */}
      {showDeleteAccount&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.deleteAccount} onClose={()=>setShowDeleteAccount(false)}/>
            <div style={{background:"#FFF0F0",borderRadius:12,padding:"14px 16px",marginBottom:16}}>
              <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,fontWeight:700,color:"#C0392B",marginBottom:6}}>{t.delWarnTitle}</div>
              <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:13,color:"#5D4037",lineHeight:1.6}}>
                {t.delWarnText}
              </div>
            </div>
            <div style={{marginBottom:16}}>
              <SL text={t.delConfirmLabel(t.delWord)}/>
              <input value={deleteConfirmText} onChange={e=>setDeleteConfirmText(e.target.value)}
                placeholder={t.delWord} autoCapitalize="characters" style={inp}/>
            </div>
            <button className="btn" onClick={deleteAccount} disabled={deleteConfirmText.trim().toUpperCase()!==t.delWord||saving}
              style={{width:"100%",padding:"14px",borderRadius:12,background:deleteConfirmText.trim().toUpperCase()===t.delWord?"#C0392B":"#FFD0D0",color:"white",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:15}}>
              {saving?t.delBusy:t.delButton}
            </button>
          </div>
        </div>
      )}

      {/* RÜCKFRAGE DER ADMIN-VORSCHAU (seit 110) – muss das letzte Fenster bleiben, es liegt über Rückmeldung und Check-up */}
      {previewAsk&&(
        <div className="overlay">
          <div className="sheet" onClick={e=>e.stopPropagation()}>
            <SheetHeader title={t.previewTitle(previewName)} onClose={()=>setPreviewAsk(null)}/>
            <div style={{fontFamily:"'DM Sans',sans-serif",fontSize:14,color:DARK,lineHeight:1.6,marginBottom:18}}>{(previewAsk.kind==="tick"?t.previewTick:previewAsk.kind==="feedback"?t.previewFeedback:t.previewSurvey)(previewName)}</div>
            <div style={{display:"flex",gap:10}}>
              <button className="btn" onClick={()=>setPreviewAsk(null)} style={{flex:1,padding:"13px",borderRadius:11,background:LIGHT,color:DARK,fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>{t.cancel}</button>
              <button className="btn" onClick={confirmPreview} style={{flex:1,padding:"13px",borderRadius:11,background:BRAND,color:"#102828",fontFamily:"'DM Sans',sans-serif",fontWeight:700,fontSize:14}}>{t.previewYes}</button>
            </div>
          </div>
        </div>
      )}

    </div>
  );
}

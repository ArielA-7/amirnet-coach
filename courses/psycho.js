/* Psychometric course: calendar plan, timed chapters, quick drills and a review of wrong answers.
   Loaded on demand. Progress lives in ctx.st (synced with the rest of the app); a running chapter stays on the device. */
(function(){
"use strict";
var C, root, RUN_KEY, run = null, tick = null, view = {m:null, day:null, res:null}, uidNow = null;
var MON = ["ינואר","פברואר","מרץ","אפריל","מאי","יוני","יולי","אוגוסט","ספטמבר","אוקטובר","נובמבר","דצמבר"];
var DEF_EXAM = "2027-04-18";
function pad(n){ return ("0"+n).slice(-2); }
function dstr(d){ return d.getFullYear()+"-"+pad(d.getMonth()+1)+"-"+pad(d.getDate()); }
function add(s, n){ var p = s.split("-"); return dstr(new Date(+p[0], p[1]-1, +p[2]+n)); }
function diff(a, b){ var p = a.split("-"), q = b.split("-"); return Math.round((Date.UTC(q[0],q[1]-1,q[2])-Date.UTC(p[0],p[1]-1,p[2]))/864e5); }
function mmss(s){ s = Math.max(0, Math.round(s)); return Math.floor(s/60)+":"+pad(s%60); }
function btn(t, a, cls, st){ return '<button class="btn '+(cls||'')+'" '+a+' style="width:100%; justify-content:center; min-height:50px; margin-top:10px; '+(st||'')+'">'+t+'</button>'; }
function ltr(x){ return '<bdi dir="ltr">'+x+'</bdi>'; }
function bar(p){ return '<div style="height:6px; background:var(--paper-sunk); border-radius:4px; overflow:hidden; margin-top:8px"><div style="height:100%; width:'+p+'%; background:'+(p>=100?'var(--good)':'var(--accent)')+'"></div></div>'; }
function mocks(){ return (C.mocks && C.mocks.chapters) || []; }
function mock(id){ return mocks().filter(function(m){ return m.id===id; })[0]; }
function runs(){ return C.st.runs || (C.st.runs = {}); }

/* ---------- plan: from the first study day to the exam, inside the daily study hours ---------- */
function tmin(x){ var p = (x||"0:0").split(":"); return +p[0]*60 + +p[1]; }
function hhmm(n){ n = (n+1440)%1440; return pad(Math.floor(n/60))+":"+pad(n%60); }
function budget(p){ return p.from && p.to ? Math.max(30, tmin(p.to)-tmin(p.from)) : 90; }
function sum(a){ return a.reduce(function(n, y){ return n+(y.k==="f" ? 0 : y.min); }, 0); }
function allItems(){
  var T = {q:[], v:[], s:[], w:[]}; C.course.lessons.forEach(function(l){ (T[l.track]||T.s).push({k:"l", id:l.id, min:l.minutes||25, tr:l.track||"s"}); });
  var out = T.s.splice(0, 3), A = T.q, B = T.v, side = T.s.concat(T.w), n = Math.max(A.length, B.length), step = Math.max(2, Math.floor((A.length+B.length)/Math.max(1, side.length))), c = 0, i = 0, j = 0;
  while(i<A.length || j<B.length){ /* keep maths and verbal moving together */
    if(i<A.length && (j>=B.length || i/A.length<=j/B.length)) out.push(A[i++]); else out.push(B[j++]);
    if(++c%step===0 && side.length) out.push(side.shift());
  }
  return out.concat(side);
}
function plan(){
  var st = C.st, p = st.plan; if(!p || !p.start || !p.exam) return null;
  var key = [p.start, p.exam, p.from, p.to, (p.skip||[]).length, C.course.lessons.length, mocks().length].join("|"); if(plan.k===key && plan.u===C.uid) return plan.v;
  var skip = {}; (p.skip||[]).forEach(function(x){ skip[x] = 1; });
  var N = Math.max(1, diff(p.start, p.exam)), days = []; for(var i=0;i<N;i++) days.push({d:add(p.start, i), it:[]});
  var L = allItems().filter(function(x){ return !skip[x.id]; }), M = mocks().slice().sort(function(a,b){ return a.level-b.level || a.id.slice(1)-b.id.slice(1) || (a.kind<b.kind?1:-1); }).filter(function(m){ return !skip[m.id]; });
  var last = Math.max(1, N-1), B = budget(p), base = (B>=45 ? 15 : 0)+(B>=75 ? 15 : 0), room = Math.max(25, B-base), need = 0, acc = 1e9, rest = {};
  L.forEach(function(x){ if(acc+x.min>room){ need++; acc = 0; } acc += x.min; });
  if(N>21) need = Math.ceil(need*7/6);
  var max = Math.max(1, Math.round(last*0.85)), learnEnd = Math.min(max, Math.max(need, Math.round(last*0.5))); plan.tight = need>max ? Math.ceil((sum(L)/Math.max(1, max*6/7)+base)/5)*5 : 0;
  var ld = days.slice(0, learnEnd).filter(function(x, i){ if(N>21 && i%7===6){ rest[x.d] = 1; return false; } return true; }); /* each 7th day is for mistakes and catching up */
  L.forEach(function(x, i){ ld[Math.min(ld.length-1, Math.floor(i*ld.length/L.length))].it.push(x); });
  var from = Math.round(last*0.25), span = Math.max(1, Math.round(last*0.9)-from);
  M.forEach(function(m, i){ days[Math.min(N-1, from+Math.floor(i*span/M.length))].it.push({k:"m", id:m.id, min:m.minutes+10, tr:m.kind}); });
  var fulls = 0; for(var e = N-4; e>learnEnd && fulls<6; e -= 6){ if(!days[e].it.length || days[e].it.every(function(y){ return y.k==="m"; })) days[e].it.unshift({k:"f", id:"full-"+(++fulls), min:150, tr:"s"}); }
  days.forEach(function(x, i){
    if(i===N-1 && N>3){ x.it = x.it.filter(function(y){ return y.k==="l" || y.k==="m"; }).concat([{k:"z", id:"rest-last", min:0, tr:"s"}]); return; }
    if(x.it.some(function(y){ return y.k==="f"; })){ x.it.push({k:"r", id:"rev-"+x.d, min:20, tr:"s"}); return; }
    var a = i%2 ? "v" : "q", b = a==="q" ? "v" : "q", fit = function(y, force){ if(force || sum(x.it)+y.min<=B) x.it.push(y); };
    fit({k:"h", id:"heb-"+x.d, d:x.d, min:15, tr:"v"});
    if(rest[x.d] || !x.it.some(function(y){ return y.k==="l" || y.k==="m"; })) fit({k:"r", id:"rev-"+x.d, min:20, tr:"s"}, true);
    if(i>=6) fit({k:"d", id:"dr-"+x.d, min:15, tr:a});
    if(i>=learnEnd || rest[x.d]){ fit({k:"d", id:"dr2-"+x.d, min:15, tr:b}); fit({k:"d", id:"dr3-"+x.d, min:15, tr:a}); }
    if(i>=6 && !x.it.some(function(y){ return y.k==="r"; })) fit({k:"r", id:"rev-"+x.d, min:20, tr:"s"});
  });
  plan.k = key; plan.u = C.uid; return (plan.v = days);
}
function isDone(x){ var st = C.st; return x.k==="l" ? !!st.done[x.id] : x.k==="m" ? !!(runs()[x.id]||[]).length : x.k==="h" ? C.hebDone(x.d)>0 : !!(st.marks||{})[x.id]; }
function dayOf(dt){ return (plan()||[]).filter(function(x){ return x.d===dt; })[0]; }
function overdue(){ var t = C.today(); return (plan()||[]).filter(function(x){ return x.d<t; }).reduce(function(a, x){ return a.concat(x.it.filter(function(y){ return (y.k==="l"||y.k==="m") && !isDone(y); })); }, []); }
function itemName(x){
  if(x.k==="l"){ var l = C.course.byId[x.id]; return {i:{q:"🔢",v:"📖",s:"🧭",w:"✍️"}[x.tr]||"📘", t:l?l.title:x.id, s:l?l._mod.title:""}; }
  if(x.k==="m"){ var m = mock(x.id); return {i:"⏱️", t:m?m.title:x.id, s:"פרק שלם · 20 דקות על השעון"}; }
  if(x.k==="h") return {i:"🔤", t:"סבב מילים בעברית", s:"לאנלוגיות ולהבנת הנקרא"};
  if(x.k==="d") return {i:"⚡", t:"10 שאלות ב-10 דקות", s:x.tr==="q" ? "כמותי, מהשיעורים שסיימת" : "מילולי, מהשיעורים שסיימת"};
  if(x.k==="f") return {i:"🎓", t:"בחינה מלאה של מאל״ו", s:"כל הפרקים ברצף, כולל כתיבה"};
  if(x.k==="z") return {i:"😌", t:"יום רגוע לפני המבחן", s:"בלי חומר חדש. לישון טוב"};
  return {i:"🔁", t:"חזרה על טעויות", s:wrongList().length ? wrongList().length+" שאלות מחכות" : "תרגול מהיר אם אין טעויות"};
}

/* ---------- calendar ---------- */
function home(){
  if(!C.st.plan) return setup();
  if(view.day) return dayView(view.day);
  var p = C.st.plan, t = C.today(), days = plan(), m0 = days[0].d.slice(0,7), m1 = p.exam.slice(0,7), m = view.m || t.slice(0,7); if(m<m0) m = m0; if(m>m1) m = m1; view.m = m;
  var y = +m.slice(0,4), k = +m.slice(5,7), lead = new Date(y,k-1,1).getDay(), len = new Date(y,k,0).getDate(), map = {}, cells = "", i; days.forEach(function(x){ map[x.d] = x; });
  for(i=0;i<lead;i++) cells += "<span></span>";
  for(i=1;i<=len;i++){
    var dt = m+"-"+pad(i), x = map[dt], now = dt===t?" today":"";
    if(dt===p.exam){ cells += '<div class="cal-d off exam'+now+'"><span class="cal-r"><b>🎯</b></span><small>המבחן</small></div>'; continue; }
    if(!x){ cells += '<div class="cal-d off'+now+'"><span class="cal-r"><b>'+i+'</b></span><small></small></div>'; continue; }
    var n = x.it.length, d = x.it.filter(isDone).length, must = x.it.filter(function(q){ return q.k==="l" || q.k==="m"; }).length;
    cells += '<button class="cal-d '+(d===n?"full":dt<t&&must?"late":d?"part":"")+now+'" data-d="'+dt+'" aria-label="'+i+' ב'+MON[k-1]+', '+d+' מתוך '+n+' הושלמו"><span class="cal-r" style="--p:'+Math.round(100*d/n)+'%"><b>'+(d===n?"✓":i)+'</b></span><small>'+ltr(d+"/"+n)+'</small></button>';
  }
  var L = C.course.lessons.length, ok = C.course.lessons.filter(function(l){ return C.st.done[l.id]; }).length, od = overdue(), left = Math.max(0, diff(t, p.exam)), w = wrongList().length;
  return '<div class="card"><div style="display:flex; justify-content:space-between; gap:8px; align-items:center"><b>בדרך ל-750</b><span class="pill accent">'+(left===0?"היום המבחן":ltr(left)+' ימים למבחן')+'</span></div><div class="hint" style="margin-top:6px">'+ltr(ok+"/"+L)+' שיעורים · '+ltr(mocks().filter(function(q){ return (runs()[q.id]||[]).length; }).length+"/"+mocks().length)+' פרקים בזמן'+(p.from?' · כל יום '+ltr(p.from+"–"+p.to):'')+'</div>'+bar(Math.round(100*ok/Math.max(1,L)))+
    btn("היום", 'data-d="'+(map[t]?t:days[0].d)+'"', "primary")+(w?btn("🔁 "+w+" שאלות לתיקון", 'data-go="review"', ""):"")+'</div>'+
    (od.length ? '<div class="card" style="margin-top:12px"><b>'+(od.length===1?"משימה אחת נשארה":od.length+" משימות נשארו")+' מימים קודמים</b><div class="hint" style="margin-top:4px">אפשר להשלים, או לפזר מחדש את מה שנשאר עד המבחן.</div>'+btn("לפזר מחדש מהיום", 'data-go="replan"', "")+'</div>' : "")+
    (plan.tight ? '<div class="card" style="margin-top:12px; line-height:1.6"><b>השעות קצרות מדי</b><br>כדי להספיק את כל השיעורים עד המבחן צריך בערך '+plan.tight+' דקות ביום.</div>' : "")+
    '<div class="card cal" style="margin-top:12px"><div class="cal-top"><button class="cal-nav" data-mv="-1" aria-label="החודש הקודם" '+(m<=m0?"disabled":"")+'>›</button><h2>'+MON[k-1]+' '+y+'</h2><button class="cal-nav" data-mv="1" aria-label="החודש הבא" '+(m>=m1?"disabled":"")+'>‹</button></div><div class="cal-g cal-h">'+["א","ב","ג","ד","ה","ו","ש"].map(function(z){ return "<span>"+z+"</span>"; }).join("")+'</div><div class="cal-g">'+cells+'</div><div class="cal-key"><span><i class="full"></i>הושלם</span><span><i class="part"></i>בתהליך</span><span><i class="late"></i>לא הושלם</span></div></div>'+
    btn("📚 כל השיעורים", 'data-go="list"', "")+btn("⚡ כל הטיפים", 'data-go="tips"', "")+btn("⏰ לשנות תאריכים או שעות", 'data-go="setup"', "ghost sm");
}
function setup(){
  var t = C.today(), p = C.st.plan||{}, e = p.exam || (DEF_EXAM>add(t,7) ? DEF_EXAM : add(t,120)), st = p.start && p.start>t ? p.start : t;
  var F = function(id, l, ty, v, x){ return '<div class="field" style="flex:1; min-width:130px"><label for="'+id+'">'+l+'</label><input type="'+ty+'" id="'+id+'" value="'+v+'" '+(x||'')+'></div>'; };
  return '<div class="card"><h2 style="margin:0 0 6px">מאפס עד 750</h2><p style="line-height:1.7">בוחרים מתי מתחילים, מתי המבחן ובאילו שעות לומדים, והלו״ז נבנה לפי זה: קודם הבסיס, אחר כך השטיקים, ואז פרקים על השעון ובחינות מלאות.</p>'+
    '<div style="display:flex; gap:12px; flex-wrap:wrap">'+F("ps-start", "מתחילים ללמוד", "date", st, 'min="'+t+'"')+F("ps-exam", "מסיימים: יום המבחן", "date", e, 'min="'+add(t,7)+'"')+'</div><div class="hint" style="line-height:1.6">המועד הקרוב לפי מאל״ו: 18–19 באפריל 2027. ההרשמה נסגרת ב-10 בפברואר 2027.</div>'+
    '<div style="display:flex; gap:12px; flex-wrap:wrap; margin-top:14px">'+F("ps-from", "בכל יום, משעה", "time", p.from||"18:00")+F("ps-to", "עד שעה", "time", p.to||"20:00")+'</div><div class="hint" id="ps-len" style="line-height:1.6"></div>'+
    btn(C.st.plan?"לעדכן את הלו״ז":"לבנות לי לו״ז", 'data-go="build"', "primary")+(C.st.plan?btn("ביטול", 'data-go="home"', "ghost"):"")+'</div>';
}
function dayView(dt){
  var x = dayOf(dt), t = C.today(); if(!x){ view.day = null; return home(); }
  var days = plan(), i = days.indexOf(x), n = x.it.length, d = x.it.filter(isDone).length, min = x.it.reduce(function(a,q){ return a+q.min; }, 0), clock = tmin(C.st.plan.from), R = 46, P = 2*Math.PI*R;
  return '<button class="btn sm" data-go="home" style="margin-bottom:12px">📅 לכל החודש</button><div class="card"><div class="cal-top"><button class="cal-nav" data-d="'+(i?days[i-1].d:"")+'" aria-label="היום הקודם" '+(i?"":"disabled")+'>›</button><div style="text-align:center"><h2>'+(dt===t?"היום · ":"")+(+dt.slice(8))+' ב'+MON[+dt.slice(5,7)-1]+'</h2><div class="hint">יום '+(i+1)+' מתוך '+days.length+(min?' · כ-'+min+' דקות':'')+'</div></div><button class="cal-nav" data-d="'+(i<days.length-1?days[i+1].d:"")+'" aria-label="היום הבא" '+(i<days.length-1?"":"disabled")+'>‹</button></div>'+
    '<svg viewBox="0 0 120 120" width="130" style="display:block; margin:8px auto" role="img" aria-label="'+d+' מתוך '+n+' הושלמו"><circle cx="60" cy="60" r="'+R+'" fill="none" stroke="var(--line)" stroke-width="9"/><circle cx="60" cy="60" r="'+R+'" fill="none" stroke="var('+(d===n?"--good":"--accent")+')" stroke-width="9" stroke-linecap="round" stroke-dasharray="'+(P*d/n)+' '+P+'" transform="rotate(-90 60 60)"/><text x="60" y="68" text-anchor="middle" font-size="24" font-weight="700" fill="currentColor" direction="ltr">'+d+'/'+n+'</text></svg>'+
    x.it.map(function(q, j){ var a = itemName(q), ok = isDone(q), T = ""; if(C.st.plan.from && q.min){ T = ltr(hhmm(clock)+"–"+hhmm(clock+q.min))+" · "; clock += q.min; } return '<button class="btn" data-it="'+j+'" style="width:100%; text-align:right; justify-content:flex-start; gap:12px; min-height:58px; margin-top:10px; white-space:normal"><span style="font-size:22px">'+a.i+'</span><span style="flex:1"><b style="display:block">'+C.esc(a.t)+'</b><span class="hint" style="font-size:13px">'+T+C.esc(a.s)+'</span></span><span style="color:var(--good); font-size:20px">'+(ok?"✓":"")+'</span></button>'; }).join("")+'</div>';
}

/* ---------- wrong answers, from lessons and chapters ---------- */
function wrongList(){
  var o = [], st = C.st, fx = st.fixed || {};
  C.course.lessons.forEach(function(l){ var e = st.ex[l.id]; if(!e) return; (l.ex||[]).forEach(function(q, i){ if(q.t==="mcq" && e[i] && typeof e[i].sel==="number" && e[i].sel!==q.a && !fx["l:"+l.id+":"+i]) o.push("l:"+l.id+":"+i); }); });
  mocks().forEach(function(m){ var r = (runs()[m.id]||[]).slice(-1)[0]; if(r) (r.bad||[]).forEach(function(i){ if(!fx["m:"+m.id+":"+i]) o.push("m:"+m.id+":"+i); }); });
  return o;
}
function getQ(ref){
  var p = ref.split(":"); if(p[0]==="l"){ var l = C.course.byId[p[1]], e = l && l.ex[+p[2]]; return e ? {q:e.q, opts:e.opts, a:e.a, why:e.why, type:l._mod.title, tr:l.track} : null; }
  var m = mock(p[1]), x = m && m.q[+p[2]]; return x ? {q:x.q, opts:x.opts, a:x.a, why:x.why, type:x.type, sec:x.sec, block:x.b && m.blocks ? m.blocks[x.b] : "", bid:x.b, tr:m.kind} : null;
}

/* ---------- a chapter, drill or review ---------- */
function saveRun(){ try{ if(run) localStorage.setItem(RUN_KEY, JSON.stringify(run)); else localStorage.removeItem(RUN_KEY); }catch(e){} }
function begin(kind, id, title, refs, secs){ run = {kind:kind, id:id, title:title, refs:refs, i:0, ans:{}, flag:{}, t:{}, at:Date.now(), seen:Date.now(), end:secs?Date.now()+secs*1000:0}; view.res = null; saveRun(); draw(true); }
function mark(){ var n = Date.now(); run.t[run.i] = (run.t[run.i]||0)+Math.min(1200, (n-run.seen)/1000); run.seen = n; }
function shuffle(a){ a = a.slice(); for(var i=a.length-1;i>0;i--){ var j = Math.floor(Math.random()*(i+1)), x = a[i]; a[i] = a[j]; a[j] = x; } return a; }
function drill(tr, mk){
  var pool = []; C.course.lessons.forEach(function(l){ if(l.track===tr && C.st.done[l.id]) l.ex.forEach(function(q, i){ if(q.t==="mcq") pool.push("l:"+l.id+":"+i); }); });
  if(pool.length<10){ C.toast("התרגול המהיר נפתח אחרי שמסיימים 2–3 שיעורים בתחום הזה"); return; }
  begin("drill", "drill-"+tr, tr==="q"?"תרגול מהיר: כמותי":"תרגול מהיר: מילולי", shuffle(pool).slice(0,10), 600); if(mk){ run.mark = mk; saveRun(); }
}
function finish(){
  if(!run) return; mark(); var r = run, ok = 0, bad = [], by = {}, tot = 0;
  r.refs.forEach(function(ref, i){ var q = getQ(ref); if(!q) return; var g = r.ans[i]===q.a; tot++; if(g) ok++; else bad.push(i); var b = by[q.type] = by[q.type] || {n:0, ok:0, s:0}; b.n++; if(g) b.ok++; b.s += Math.round(r.t[i]||0); });
  var sec = Math.min(Math.round((Date.now()-r.at)/1000), r.end ? Math.round((r.end-r.at)/1000) : 1e6), fx = C.st.fixed = C.st.fixed || {};
  if(r.kind==="mock"){ (runs()[r.id] = runs()[r.id] || []).push({d:C.today(), ok:ok, n:tot, sec:sec, bad:bad}); bad.forEach(function(i){ delete fx["m:"+r.id+":"+i]; }); }
  else r.refs.forEach(function(ref, i){ var q = getQ(ref); if(!q) return; if(r.ans[i]===q.a){ if(r.kind==="review") fx[ref] = C.today(); } else { delete fx[ref]; if(ref[0]==="l" && r.ans[i]!==undefined){ var p = ref.split(":"); (C.st.ex[p[1]] = C.st.ex[p[1]] || {})[p[2]] = {sel:r.ans[i]}; } } });
  if(r.mark){ (C.st.marks = C.st.marks || {})[r.mark] = C.today(); }
  view.res = {title:r.title, kind:r.kind, id:r.id, ok:ok, n:tot, sec:sec, by:by, refs:r.refs, ans:r.ans, t:r.t, bad:bad}; run = null; saveRun(); C.save(); draw(true);
}
function runView(){
  var q = getQ(run.refs[run.i]), n = run.refs.length, an = Object.keys(run.ans).length, rev = run.kind==="review", shown = rev && run.ans[run.i]!==undefined;
  if(!q) return '<div class="card"><p>השאלה הזאת כבר לא קיימת.</p>'+btn("לסיים", 'data-go="finish"', "primary")+'</div>';
  return '<div class="ps-top"><button class="btn ghost sm" data-go="quit">✕ יציאה</button><b>'+ltr((run.i+1)+"/"+n)+'</b>'+(run.end?'<span class="pill" id="ps-clock" role="timer">'+mmss((run.end-Date.now())/1000)+'</span>':'<span></span>')+'</div>'+
    (q.block ? '<details class="card lesson" id="ps-block" open style="margin-bottom:10px"><summary style="cursor:pointer; font-weight:600">'+(run.refs[run.i][0]==="m" && q.tr==="v"?"הקטע":"הנתונים")+'</summary><div class="ps-blk">'+C.clean(q.block)+'</div></details>' : "")+
    '<div class="card"><div class="kicker">'+C.esc(q.type||"")+'</div><div class="lesson ex-q" style="margin-bottom:12px">'+C.clean(q.q)+'</div>'+q.opts.map(function(o, k){ var s = run.ans[run.i]===k; return '<button class="opt he'+(shown?(k===q.a?' correct':s?' wrong':''):(s?' ps-sel':''))+'" data-o="'+k+'" '+(shown?'disabled':'')+' aria-pressed="'+s+'">'+C.clean(o)+'</button>'; }).join("")+(shown?'<div class="explain lesson">'+(run.ans[run.i]===q.a?"✓ נכון! ":"✗ לא מדויק. ")+C.clean(q.why)+'</div>':'')+
    '<div style="display:flex; gap:8px; margin-top:12px"><button class="btn" data-go="prev" '+(run.i?"":"disabled")+' style="flex:1; justify-content:center">הקודמת</button>'+(rev?'':'<button class="btn" data-go="flag" aria-pressed="'+!!run.flag[run.i]+'" style="justify-content:center">'+(run.flag[run.i]?"🚩 מסומנת":"🏳️ לחזור")+'</button>')+(run.i<n-1?'<button class="btn primary" data-go="next" style="flex:1; justify-content:center">הבאה</button>':'<button class="btn primary" data-go="finish" style="flex:1; justify-content:center">לסיים</button>')+'</div></div>'+
    '<div class="ps-nav">'+run.refs.map(function(_, i){ return '<button data-q="'+i+'" aria-label="שאלה '+(i+1)+(run.ans[i]!==undefined?', נענתה':'')+'" class="'+(i===run.i?"cur ":"")+(run.ans[i]!==undefined?"ans ":"")+(run.flag[i]?"flag":"")+'">'+(i+1)+'</button>'; }).join("")+'</div><div class="hint" style="text-align:center; margin-top:8px">נענו '+ltr(an+"/"+n)+(rev?'':' · אין קנס על ניחוש, אז לא משאירים ריק')+'</div>'+(run.i<n-1?btn("לסיים ולבדוק", 'data-go="finish"', "ghost sm"):"");
}
function resView(){
  var r = view.res, empty = r.refs.length-Object.keys(r.ans).length, slow = r.refs.map(function(_, i){ return {i:i, s:r.t[i]||0}; }).sort(function(a,b){ return b.s-a.s; })[0];
  return '<div class="card" style="text-align:center"><div class="kicker">'+C.esc(r.title)+'</div><div style="font-size:46px; font-weight:700">'+ltr(r.ok+"/"+r.n)+'</div><div>'+Math.round(100*r.ok/Math.max(1,r.n))+'% נכון · '+ltr(mmss(r.sec))+' דקות</div>'+(empty?'<div class="hint" style="margin-top:8px">'+(empty===1?"שאלה אחת נשארה ריקה":empty+" שאלות נשארו ריקות")+'. במבחן תמיד מנחשים.</div>':'')+'</div>'+
    '<div class="card" style="margin-top:12px"><b>לפי סוג שאלה</b>'+Object.keys(r.by).map(function(k){ var b = r.by[k]; return '<div class="day-row"><div class="day-info"><div class="t">'+C.esc(k)+'</div><div class="m">'+Math.round(b.s/b.n)+' שניות לשאלה</div></div><span class="pill '+(b.ok===b.n?"good":b.ok/b.n>=0.6?"flat":"warn")+'">'+ltr(b.ok+"/"+b.n)+'</span></div>'; }).join("")+(slow&&slow.s>90?'<div class="hint" style="margin-top:10px; line-height:1.6">שאלה '+(slow.i+1)+' לקחה '+mmss(slow.s)+' דקות. כזאת עדיף לסמן ולחזור אליה בסוף.</div>':'')+'</div>'+
    (r.kind!=="review"?r.bad.map(function(i){ var q = getQ(r.refs[i]), a = r.ans[i]; return '<details class="card" style="margin-top:10px"><summary style="cursor:pointer"><b>שאלה '+(i+1)+'</b> · '+(a===undefined?"לא נענתה":"טעות")+' · '+C.esc(q.type||"")+'</summary>'+(q.block?'<details class="lesson"><summary>הקטע או הנתונים</summary>'+C.clean(q.block)+'</details>':'')+'<div class="lesson ex-q" style="margin-top:10px">'+C.clean(q.q)+'</div>'+q.opts.map(function(o, k){ return '<div class="opt he'+(k===q.a?" correct":k===a?" wrong":"")+'">'+C.clean(o)+'</div>'; }).join("")+'<div class="explain lesson">'+C.clean(q.why)+'</div></details>'; }).join(""):"")+
    btn("סיימתי", 'data-go="home"', "primary")+(wrongList().length?btn("🔁 לתקן את הטעויות", 'data-go="review"', ""):"");
}
/* every tip and card of the course on one page */
function tipsView(){
  return '<button class="btn sm" data-go="home" style="margin-bottom:12px">📅 ללו״ז</button><div class="card"><h2 style="margin:0 0 6px">⚡ כל הטיפים</h2><p style="line-height:1.7; margin:0">הטיפים והכרטיסים מכל השיעורים, לחזרה מהירה לפני תרגול או לפני המבחן.</p></div>'+
    C.course.modules.map(function(m){ var L = m.lessons.filter(function(l){ return l.plus; }); return L.length ? '<div class="section-title" style="margin:18px 0 8px">'+C.esc(m.title)+'</div>'+L.map(function(l){ return '<details class="card lesson" style="margin-bottom:8px"><summary style="cursor:pointer; min-height:32px"><b>'+C.esc(l.title)+'</b></summary><ul>'+l.plus.card.map(function(c){ return '<li>'+C.clean(c)+'</li>'; }).join("")+'</ul>'+l.plus.win.map(function(w){ return '<div class="tip"><b>'+C.clean(w.t)+'</b><br>'+C.clean(w.h)+'</div>'; }).join("")+'<button class="btn sm" data-ol="'+C.esc(l.id)+'">לשיעור ←</button></details>'; }).join("") : ""; }).join("");
}
function timedView(){
  var L = {1:"בסיס",2:"ביניים",3:"רמת 750"};
  return '<div class="card"><h2 style="margin:0 0 6px">פרקים על השעון</h2><p style="line-height:1.7; margin:0">20 דקות, בלי מחשבון, כמו בבחינה. השעון ממשיך גם אם יוצאים מהאפליקציה.</p><div style="display:flex; gap:8px">'+btn("⚡ 10 ב-10 כמותי", 'data-drill="q"', "", "flex:1")+btn("⚡ 10 ב-10 מילולי", 'data-drill="v"', "", "flex:1")+'</div></div>'+
    [["v","📖 מילולי"],["q","🔢 כמותי"]].map(function(K){ return '<div class="section-title" style="margin:18px 0 8px">'+K[1]+'</div>'+mocks().filter(function(m){ return m.kind===K[0]; }).map(function(m){ var r = runs()[m.id]||[], b = r.length ? r[r.length-1] : null; return '<button class="btn" data-m="'+m.id+'" style="width:100%; justify-content:space-between; text-align:right; min-height:56px; margin-bottom:8px"><span><b style="display:block">'+C.esc(m.title)+'</b><span class="hint" style="font-size:13px">'+L[m.level]+' · '+m.q.length+' שאלות</span></span><span>'+(b?ltr(b.ok+"/"+b.n):"‹")+'</span></button>'; }).join(""); }).join("")+
    '<div class="card" style="margin-top:14px; line-height:1.7"><b>🎓 בחינות אמיתיות</b><br>מאל״ו מפרסם בחינות קודמות בחינם. מדפיסים, שעון של 20 דקות לפרק, ומדלגים על האנגלית בבחינות הישנות.<br><a href="https://www.nite.org.il/practice-tests/" target="_blank" rel="noopener">לבחינות באתר מאל״ו</a></div>';
}
function review(mk){ var w = wrongList(); if(!w.length){ C.toast("אין טעויות לתקן כרגע"); if(mk){ (C.st.marks = C.st.marks||{})[mk] = C.today(); C.save(); draw(); } return; } begin("review", "review", "תיקון טעויות", shuffle(w).slice(0,15), 0); if(mk){ run.mark = mk; saveRun(); } }
function draw(top){
  clearInterval(tick); if(!root || !root.isConnected) return;
  if(run && run.end && Date.now()>=run.end) return finish();
  root.innerHTML = '<div class="ps">'+(run ? runView() : view.res ? resView() : view.setup ? setup() : view.tips ? tipsView() : C.tab==="timed" ? timedView() : home())+'</div>';
  C.wide(root); wire(); if(top) window.scrollTo(0,0);
  if(run && run.end){ var ck = function(){ if(!root.isConnected){ clearInterval(tick); return; } var s = (run.end-Date.now())/1000, el = root.querySelector("#ps-clock"); if(s<=0){ C.toast("נגמר הזמן"); finish(); return; } if(el){ el.textContent = mmss(s); el.className = "pill "+(s<60?"warn":"accent"); } }; ck(); tick = setInterval(ck, 500); }
}
function wire(){
  var ln = root.querySelector("#ps-len"); if(ln){ var up = function(){ var m = tmin(root.querySelector("#ps-to").value)-tmin(root.querySelector("#ps-from").value); ln.textContent = m<30 ? "שעת הסיום צריכה להיות לפחות חצי שעה אחרי ההתחלה" : m+" דקות ביום. ביום של בחינה מלאה צריך בערך שלוש שעות"; }; ["#ps-from","#ps-to"].forEach(function(q){ root.querySelector(q).oninput = up; }); up(); }
  var on = function(s, f){ root.querySelectorAll(s).forEach(function(b){ b.onclick=function(){ f(b); }; }); };
  on("[data-d]", function(b){ var d = b.getAttribute("data-d"); if(d){ view.day = d; view.m = d.slice(0,7); draw(true); } });
  on("[data-mv]", function(b){ var p = view.m.split("-"), d = new Date(+p[0], +p[1]-1+ +b.getAttribute("data-mv"), 1); view.m = dstr(d).slice(0,7); draw(); });
  on("[data-ol]", function(b){ C.openLesson(b.getAttribute("data-ol")); });
  on("[data-m]", function(b){ startMock(b.getAttribute("data-m")); });
  on("[data-drill]", function(b){ drill(b.getAttribute("data-drill")); });
  on("[data-it]", function(b){ var x = dayOf(view.day).it[+b.getAttribute("data-it")]; if(x.k==="l") return C.openLesson(x.id); if(x.k==="m") return startMock(x.id); if(x.k==="r") return review(x.id); if(x.k==="d") return drill(x.tr, x.id); if(x.k==="h") return C.openWords();
    var mk = C.st.marks = C.st.marks || {}; if(x.k==="f" && !mk[x.id]) window.open("https://www.nite.org.il/practice-tests/", "_blank", "noopener"); if(mk[x.id]) delete mk[x.id]; else if(x.k!=="f" || confirm("לסמן את הבחינה המלאה כהושלמה?")) mk[x.id] = C.today(); C.save(); draw(); });
  on("[data-o]", function(b){ run.ans[run.i] = +b.getAttribute("data-o"); mark(); saveRun(); keep(); });
  on("[data-q]", function(b){ mark(); run.i = +b.getAttribute("data-q"); saveRun(); draw(true); });
  on("[data-go]", function(b){ var g = b.getAttribute("data-go");
    if(g==="next"||g==="prev"){ mark(); run.i += g==="next"?1:-1; saveRun(); draw(true); }
    else if(g==="flag"){ if(run.flag[run.i]) delete run.flag[run.i]; else run.flag[run.i] = 1; saveRun(); keep(); }
    else if(g==="finish"){ var e = run.refs.length-Object.keys(run.ans).length; if(run.kind==="review" || !e || confirm((e===1?"שאלה אחת עוד ריקה":e+" שאלות עוד ריקות")+". לסיים?")) finish(); }
    else if(g==="quit"){ if(confirm("לצאת? הפרק הזה לא יישמר.")){ run = null; saveRun(); draw(true); } }
    else if(g==="tips"){ view.tips = true; draw(true); }
    else if(g==="home"){ view.tips = false; view.day = view.res && view.day ? view.day : null; view.res = null; view.setup = false; draw(true); }
    else if(g==="list") C.showList();
    else if(g==="review") review();
    else if(g==="setup"){ view.setup = true; draw(true); }
    else if(g==="build"){ var v = root.querySelector("#ps-exam").value; var a = root.querySelector("#ps-start").value || C.today(), f = root.querySelector("#ps-from").value, z = root.querySelector("#ps-to").value; if(a<C.today()) a = C.today();
      if(!v || v<add(a,7)){ C.toast("צריך לפחות שבוע בין ההתחלה למבחן"); return; } if(!f || !z || tmin(z)-tmin(f)<30){ C.toast("צריך לפחות חצי שעה ביום, ושעת הסיום אחרי שעת ההתחלה"); return; } rebuild(v, a, f, z); }
    else if(g==="replan") rebuild(C.st.plan.exam); });
}
function keep(){ var y = window.scrollY, d = root.querySelector("#ps-block"), o = d && d.open, bl = root.querySelector(".ps-blk"), s = bl ? bl.scrollTop : 0; draw(); d = root.querySelector("#ps-block"); if(d){ d.open = o; root.querySelector(".ps-blk").scrollTop = s; } window.scrollTo(0, y); }
function rebuild(exam, start, from, to){ var o = C.st.plan || {}; var sk = C.course.lessons.filter(function(l){ return C.st.done[l.id]; }).map(function(l){ return l.id; }).concat(mocks().filter(function(m){ return (runs()[m.id]||[]).length; }).map(function(m){ return m.id; })); C.st.plan = {start:start || (o.start>C.today() ? o.start : C.today()), exam:exam, from:from||o.from||"18:00", to:to||o.to||"20:00", skip:sk}; view.setup = false; view.day = null; view.m = null; C.save(); draw(true); }
function startMock(id){ var m = mock(id); if(!m) return; if(!confirm(m.title+": "+m.q.length+" שאלות ב-"+m.minutes+" דקות. להתחיל?")) return; begin("mock", id, m.title, m.q.map(function(_, i){ return "m:"+id+":"+i; }), m.minutes*60); }
var CSS = '.ps input[type=time]{width:100%;min-height:44px;padding:8px 12px;border-radius:10px;border:1px solid var(--line);background:var(--paper-raised);color:inherit;font:inherit}.ps-top{display:flex;justify-content:space-between;align-items:center;gap:10px;position:sticky;top:0;z-index:5;background:var(--paper);padding:8px 0}.ps-sel{outline:2px solid var(--accent)!important;outline-offset:-2px;font-weight:600}.ps-nav{display:grid;grid-template-columns:repeat(auto-fill,minmax(40px,1fr));gap:6px;margin-top:14px}.ps-nav button{min-height:40px;border-radius:8px;border:1px solid var(--line);background:transparent;color:inherit;font:inherit}.ps-nav .ans{background:var(--paper-sunk);font-weight:700}.ps-nav .cur{outline:2px solid var(--accent)}.ps-nav .flag{border-color:var(--warn);border-width:2px}.ps-blk{max-height:46vh;overflow:auto;margin-top:8px}';
window.HWPsy = {
  plan:function(){ var d = plan(); return {days:d, tight:plan.tight}; }, /* for checks */
  mount:function(el, ctx){ C = ctx; root = el; if(uidNow!==ctx.uid){ uidNow = ctx.uid; RUN_KEY = ctx.uid+"_psyrun"; view = {m:null, day:null, res:null}; try{ run = JSON.parse(localStorage.getItem(RUN_KEY)||"null"); }catch(e){ run = null; } }
    if(!document.getElementById("ps-css")){ var s = document.createElement("style"); s.id = "ps-css"; s.textContent = CSS; document.head.appendChild(s); } draw(); },
  running:function(uid){ if(uidNow===uid) return !!run; try{ return !!localStorage.getItem(uid+"_psyrun"); }catch(e){ return false; } },
  reset:function(){ view = {m:null, day:null, res:null}; }
};
})();

/* ---------------- animated explanations inside psychometric lessons ----------------
   <div class="hwvid" data-t="title" data-c='["caption 1",...]'><svg>…<g data-s="2-4">…</g></svg></div>
   works offline: the "video" is a drawing that builds itself step by step, with captions and optional voice */
(function(){
var pos = {}, live = null, VOICE = "hw_vid_voice";
var CSS = '.hwvid{margin:18px 0;border:1px solid var(--line);border-radius:16px;overflow:hidden;background:var(--paper-raised)}.hwvid .hv-t{display:flex;gap:8px;align-items:center;justify-content:space-between;padding:10px 14px;font-weight:700}.hwvid svg{display:block;width:100%;max-width:560px;height:auto;margin:0 auto}.hwvid .hv-s{cursor:pointer;position:relative}.hwvid [data-s]{opacity:0;transition:opacity .5s}.hwvid [data-s].on{opacity:1}.hwvid [data-move]{transition:transform .9s ease-in-out}.hwvid .draw{stroke-dasharray:1;stroke-dashoffset:1}.hwvid .on.draw,.hwvid .on .draw{stroke-dashoffset:0;transition:stroke-dashoffset 1s ease-out}.hwvid .hv-c{min-height:5.1em;padding:10px 14px 4px;line-height:1.7}.hwvid .hv-b{display:flex;gap:8px;padding:6px 12px 12px;align-items:center}.hwvid .hv-b button{min-width:44px;min-height:44px;border-radius:12px;border:1px solid var(--line);background:transparent;color:inherit;font:inherit;cursor:pointer}.hwvid .hv-b .hv-play{flex:1;background:var(--accent,#D9A24A);color:#1b1b1b;border:0;font-weight:700}.hwvid .hv-p{display:flex;gap:4px;padding:0 14px}.hwvid .hv-p i{flex:1;height:4px;border-radius:2px;background:var(--line)}.hwvid .hv-p i.on{background:var(--accent,#D9A24A)}.hwvid .hv-big{position:absolute;inset:0;display:flex;align-items:center;justify-content:center;pointer-events:none}.hwvid .hv-big b{width:64px;height:64px;border-radius:50%;background:rgba(0,0,0,.6);color:#fff;font-size:26px;display:flex;align-items:center;justify-content:center}.hwpic{margin:16px 0;text-align:center}.hwpic svg{display:block;width:100%;max-width:520px;height:auto;margin:0 auto}.hwpic .cap{opacity:.8;font-size:.92em;margin-top:6px;line-height:1.6}@media (prefers-reduced-motion:reduce){.hwvid *{transition:none!important}}';
function heb(){ try{ return speechSynthesis.getVoices().filter(function(v){ return /^(he|iw)/i.test(v.lang); })[0]; }catch(e){ return null; } }
function want(){ try{ return localStorage.getItem(VOICE)==="1"; }catch(e){ return false; } }
function stop(){ if(!live) return; clearTimeout(live.t); try{ speechSynthesis.cancel(); }catch(e){} var l = live; live = null; l.paint(); }
function inRange(r, n){ return r.split(",").some(function(x){ var p = x.split("-"); return p.length<2 ? +p[0]===n : n>=+p[0] && (p[1]==="" || n<=+p[1]); }); }
function setup(box, key){
  if(box.querySelector(".hv-b")) return;
  var caps = JSON.parse(box.getAttribute("data-c")), svg = box.querySelector("svg"), N = caps.length, me = {}; var at = pos[key]||0;
  var mk = function(c, h){ var d = document.createElement("div"); d.className = c; d.innerHTML = h||""; return d; };
  var t = mk("hv-t", "<span></span>"), s = mk("hv-s"), p = mk("hv-p", caps.map(function(){ return "<i></i>"; }).join("")), c = mk("hv-c"), b = mk("hv-b", '<button data-a="prev" aria-label="הקודם">→</button><button class="hv-play" data-a="play"></button><button data-a="next" aria-label="הבא">←</button><button data-a="voice"></button>');
  t.firstChild.textContent = "🎬 "+box.getAttribute("data-t"); c.setAttribute("aria-live", "polite");
  box.insertBefore(t, svg); box.insertBefore(s, svg); s.appendChild(svg); var big = mk("hv-big", "<b>▶</b>"); s.appendChild(big); box.appendChild(p); box.appendChild(c); box.appendChild(b);
  svg.querySelectorAll(".draw").forEach(function(x){ x.setAttribute("pathLength", "1"); });
  me.paint = function(){
    var n = at+1, on = live===me; pos[key] = at;
    svg.querySelectorAll("[data-s]").forEach(function(g){ g.classList.toggle("on", inRange(g.getAttribute("data-s"), n)); });
    svg.querySelectorAll("[data-move]").forEach(function(g){ var v = "0,0"; g.getAttribute("data-move").split(";").forEach(function(x){ var q = x.split(":"); if(+q[0]<=n) v = q[1]; }); v = v.split(","); g.style.transform = "translate("+v[0]+"px,"+v[1]+"px)"; });
    p.querySelectorAll("i").forEach(function(x, i){ x.className = i<=at ? "on" : ""; });
    c.innerHTML = caps[at].c || caps[at]; big.style.display = on || at ? "none" : "flex";
    b.querySelector(".hv-play").textContent = on ? "⏸ עצור" : at===N-1 ? "↻ שוב" : at ? "▶ המשך" : "▶ נגן";
    var v = b.querySelector("[data-a=voice]"); v.textContent = want() ? "🔊" : "🔇"; v.setAttribute("aria-label", want() ? "לכבות קריינות" : "להפעיל קריינות"); v.style.display = heb() ? "" : "none";
  };
  function step(){
    me.paint(); if(live!==me) return; var txt = caps[at].say || c.textContent, ms = Math.max(2600, txt.length*75), go = function(){ clearTimeout(me.t); if(live!==me) return; if(!document.contains(box)){ live = null; return; } if(at>=N-1){ live = null; me.paint(); return; } at++; step(); };
    if(want() && heb()){ var u = new SpeechSynthesisUtterance(txt); u.voice = heb(); u.lang = "he-IL"; u.rate = .95; u.onend = function(){ if(live===me){ clearTimeout(me.t); me.t = setTimeout(go, 500); } }; speechSynthesis.cancel(); speechSynthesis.speak(u); me.t = setTimeout(go, ms*2.5+3000); }
    else me.t = setTimeout(go, ms);
  }
  function act(a){
    if(a==="voice"){ try{ localStorage.setItem(VOICE, want() ? "0" : "1"); }catch(e){} if(live===me){ clearTimeout(me.t); try{ speechSynthesis.cancel(); }catch(e){} step(); } else me.paint(); return; }
    if(a==="play"){ if(live===me) return stop(); stop(); if(at===N-1) at = 0; live = me; step(); return; }
    stop(); at = Math.max(0, Math.min(N-1, at+(a==="next"?1:-1))); me.paint();
  }
  b.onclick = function(e){ var x = e.target.closest("button"); if(x) act(x.getAttribute("data-a")); }; s.onclick = function(){ act("play"); };
  me.paint();
}
window.HWVis = {stop:stop, mount:function(root, key){
  if(!document.getElementById("hv-css")){ var s = document.createElement("style"); s.id = "hv-css"; s.textContent = CSS; document.head.appendChild(s); }
  stop(); root.querySelectorAll(".hwvid").forEach(function(b, i){ try{ setup(b, key+"|"+i); }catch(e){} });
}};
try{ speechSynthesis.getVoices(); }catch(e){}
})();

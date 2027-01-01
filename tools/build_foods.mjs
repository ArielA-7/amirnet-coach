/* Builds data/foods.json, the food table behind "הוסף מאכל" in the nutrition tab.

   node tools/build_foods.mjs <dir> [out]
     <dir> keeps the raw downloads. Whatever is missing there is downloaded first; delete a file to refresh it.

   Sources
     0  Ministry of Health, the national nutrition database (data.gov.il, open licence)
     1  Open Food Facts (openfoodfacts.org, ODbL): products sold in Israel or labelled in Hebrew

   Values are per 100 g and are copied as published, only rounded to one decimal. Rows that cannot be right are dropped, never repaired. */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import vm from 'vm';

const dir = process.argv[2], out = process.argv[3] || 'data/foods.json';
if(!dir){ console.error('usage: node tools/build_foods.mjs <dir> [out]'); process.exit(1); }
fs.mkdirSync(dir, {recursive:true}); fs.mkdirSync(path.dirname(out), {recursive:true});
const file = n => path.join(dir, n), read = n => JSON.parse(fs.readFileSync(file(n), 'utf8'));
/* the search's own way to compare words, straight from the page */
const page = fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8'), W = vm.createContext({});
vm.runInContext(page.slice(page.indexOf('/*FOOD_WORDS*/'), page.indexOf('/*END_FOOD_WORDS*/')), W);
const words = s => Array.from(W.foodWords(s));
const UA = {'user-agent':'NutritionApp/1.0'};

/* ---- downloads ---- */
async function getJson(url){
  for(let a = 0; ; a++){
    try{ const r = await fetch(url, {headers:UA, signal:AbortSignal.timeout(60000)}); if(!r.ok) throw new Error(r.status+' '+url); return await r.json(); }
    catch(e){ if(a===2) throw e; await new Promise(r => setTimeout(r, 2000)); }
  }
}
async function gov(name, id){
  if(fs.existsSync(file(name))) return;
  const j = await getJson('https://data.gov.il/api/3/action/datastore_search?limit=32000&resource_id='+id);
  if(j.result.records.length!==j.result.total) throw new Error(name+' is not complete');
  fs.writeFileSync(file(name), JSON.stringify(j));
}
async function off(name, q){
  if(fs.existsSync(file(name))) return;
  const url = p => 'https://search.openfoodfacts.org/search?page_size=100&page='+p+'&fields=code,product_name,product_name_he,brands,nutriments,serving_quantity,unique_scans_n,lang&q='+encodeURIComponent(q);
  const first = await getJson(url(1)), all = first.hits.slice(); let p = 2;
  await Promise.all([0,1].map(async () => { while(p<=first.page_count) all.push(...(await getJson(url(p++))).hits); }));
  fs.writeFileSync(file(name), JSON.stringify(all));
}
await Promise.all([
  gov('foods.json', 'c3cb0630-0650-46c1-a068-82d575c094b2'),
  gov('units.json', '98fb46fe-e8de-4067-94d2-b0a8ea4269da'),
  gov('unitw.json', '755d28c0-75f7-40e1-9c8c-ecdd106f9b2d'),
  off('off.json', 'countries:"en:israel"'),
  off('off_he.json', 'lang:he')
]);

/* ---- checks and cleaning ---- */
const num = v => v===null || v===undefined || v==='' || !isFinite(+v) ? null : +v;
const r1 = x => Math.round(x*10)/10;
const tidy = s => String(s||'').replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&#0?39;/g,"'").replace(/&[lg]t;|[<>]/g,' ')
  .replace(/[\u0591-\u05C7\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,'').replace(/[׳`´‘’]/g,"'").replace(/[״“”„]/g,'"').replace(/''/g,'"')
  .replace(/\s+/g,' ').replace(/\s+([,.;%)])/g,'$1').replace(/,(?=[^\s\d])/g,', ').replace(/(,\s*)+/g,', ').replace(/^[\s,.\-–|·:*]+|[\s,\-–|·:*]+$/g,'').trim();
const SUGAR_FREE = /ללא (תוספת )?סוכר|ללא סוכרים|בלי סוכר|מסטיק|סוכרי|דיאט|זירו|ממתיק|סטיביה|אריתריטול|קסיליטול|מלטיטול|לעיסה|חלבון|פרוטאין|sugar[- ]?free|no sugar|zero|gum|orbit|mentos|xylitol|eryth?ritol|stevia|sweetener|protein|keto|diet/i;
const ALCOHOL = /בירה|יין|וודקה|ערק|ויסקי|ליקר|ג'ין|רום|קוקטייל|שמפני|ברנדי|טקילה|סיידר|beer|wine|vodka|whisk|liqueur|lager|ale\b|cider|gin\b|rum\b|tequila|brandy|aperol|campari/i;
const MAYBE_ZERO = /מים|סודה|זירו|דיאט|תה|חליטה|קפה|מלח|ממתיק|סוכרלוז|סטיביה|אריתריטול|water|soda|zero|diet|tea|coffee|salt|sweetener|stevia|eryth?ritol|ללא (תוספת )?סוכר|סוכרזית|חומץ|vinegar/i;
/* Energy has to agree with the macros. Fibre gives 2 kcal/g and some labels count it inside the carbohydrates, sugar alcohols give 0-2.4, alcohol 7. */
function wrong(k, p, c, f, fib, alc, pol, name, official){
  if([k,p,c,f].some(x => x===null)) return 'missing macros';
  if(k<0 || p<0 || c<0 || f<0 || k>902 || p>100 || c>100.5 || f>100.5 || p+c+f>103) return 'impossible values';
  if(k===0 && p+c+f<0.5) return MAYBE_ZERO.test(name) ? '' : 'all zero';
  fib = fib || 0; alc = alc || 0;
  const hi = 4*p+4*c+9*f+2*fib+7*alc + (ALCOHOL.test(name) && !alc ? 280 : 0);
  const lo = 4*p+4*c+9*f - 2*Math.min(fib, c) - 4*(pol || (SUGAR_FREE.test(name) ? c : 0));
  const tol = official ? Math.max(25, k*0.2) : Math.max(15, k*0.12); /* the official table uses food-specific factors */
  return k>hi+tol || k<lo-tol ? 'energy does not match the macros' : '';
}

/* one spelling per brand, so a product is found by either name */
const BRANDS = {
  "GO יופלה":["go by yoplait","go yoplait"], "GO תנובה":["go by tnuva","go tnuva"], "GO":["גו"], "תנובה":["tnuva"], "שטראוס":["strauss","shtrauss","shtraos"], "אסם":["osem","אוסם"], "עלית":["elite"], "תלמה":["telma"], "טרה":["tara"], "גד":["gad","מחלבות גד"], "יטבתה":["yotvata","yutvata","yotveta"],
  "שופרסל":["shufersal"], "רמי לוי":["rami levi","rami levy","רמי לוי שיווק השקמה"], "יוחננוף":["yohananof"], "ויקטורי":["victory"], "זוגלובק":["zoglowek","zoglobek"], "טירת צבי":["tirat zvi","tirat tzvi"],
  "יחיעם":["yehiam","yechiam"], "עוף טוב":["of tov","off tov"], "מאמא עוף":["mama of","mama off"], "סנפרוסט":["sunfrost"], "טבעול":["tivall","tivol"], "סוגת":["sugat"], "אחלה":["achla"], "צבר":["sabra","tzabar"],
  "נסטלה":["nestle","nestlé"], "דנונה":["danone","danona"], "יופלה":["yoplait"], "מולר":["muller","müller"], "מילקה":["milka"], "יכין":["yachin"], "פריגת":["prigat"], "פריניב":["priniv"], "פריניר":["prinir"], "ספרינג":["spring"],
  "קוקה קולה":["coca cola","coca-cola"], "פפסי":["pepsi"], "פאנטה":["fanta"], "ספרייט":["sprite"], "שוופס":["schweppes"], "רד בול":["red bull"], "פרינגלס":["pringles"], "היינץ":["heinz"], "הלמנס":["hellmanns","hellmann s","hellmann's"],
  "קנור":["knorr"], "ברמן":["berman"], "אנג'ל":["angel","אנגל"], "אחוה":["achva","ahva"], "יד מרדכי":["yad mordechai"], "סטארקיסט":["starkist"], "פילטונה":["filtuna"], "ויליפוד":["willifood","willi food"], "מאסטר שף":["master chef"],
  "פלדמן":["feldman"], "כרמית":["carmit"], "ויליגר":["williger"], "לוטוס":["lotus"], "פררו":["ferrero"], "נוטלה":["nutella"], "קינדר":["kinder"], "אוראו":["oreo"], "קלוגס":["kelloggs","kellogg s","kellogg's"], "פיראוס":["pyraeus","piraeus"],
  "משק צוריאל":["zuriel","tzuriel"], "תומר":["tomer"], "טעמן":["taaman","ta'aman"], "שקדיה":["shkedia"], "תבואות":["tvuot"], "בן אנד ג'ריס":["ben jerry s","ben & jerry's","ben and jerry's"], "מגנום":["magnum"], "נביעות":["neviot"],
  "אלפרו":["alpro"], "פיטנס":["fitness"], "נייצ'ר ואלי":["nature valley"], "מקס ברנר":["max brenner"], "קיבוץ עינת":["kibbutz einat","kibutz einat","עינת"], "מיי פרוטאין":["myprotein","my protein"], "פיליפס":["philips"], "בונדואל":["bonduelle"]
};
const bkey = s => tidy(s).toLowerCase().replace(/[-_.]/g,' ').replace(/['"]/g,'').replace(/\s+/g,' ').trim();
const canon = {}; Object.keys(BRANDS).forEach(h => [h].concat(BRANDS[h]).forEach(x => { canon[bkey(x)] = h; }));
function brandOf(list){
  const all = (list||[]).flatMap(b => String(b).replace(/^[a-z]{2}:/i,'').split(',')).map(b => { const s = tidy(b); return / /.test(s) ? s : s.replace(/-+/g,' ').trim(); }).filter(b => b.length>1 && b.length<30);
  for(const b of all) if(canon[bkey(b)]) return canon[bkey(b)];
  return all.find(b => /[א-ת]/.test(b)) || all.find(b => /[A-Z]/.test(b)) || all[0] || '';
}
const key = s => bkey(s).replace(/[^\p{L}\p{N}%. ]/gu,' ').split(' ').filter(Boolean).sort().join(' ');

/* ---- rows ---- */
const drop = {0:{}, 1:{}}, examples = {}, count = (s, why, name) => { drop[s][why] = (drop[s][why]||0)+1; (examples[s+' '+why] = examples[s+' '+why]||[]).push(name); };
const rows = [], seen = new Map(), total = {0:0, 1:0};

/* Ministry of Health */
const unitName = {}; read('units.json').result.records.forEach(u => { unitName[u.smlmida] = tidy(u.shmmida).replace('ריבוע/ קוביה','קוביה').replace('עיגול/כדור','כדור').replace('פס/מקל','מקל').replace('אריזה/שקית קטנה','שקית קטנה'); });
/* the first unit is what a bare count means, so whole items and portions come before spoons and cups */
const UNIT_ORDER = ["100","103","500","502","600","1219","1224","1226","800","802","1204","1207","1206","1205","1104","905","906","903","200","300","400","102","104","801","803","501","503","900","901","902","1100","1101","1102","1103","106","107","202","204","209","205","206","207","208","302","301","402","401","308","602","603","604","1203","1201","1202","1208","1211","1212","1215","1217","1230","1229","1231","1004","1005","1006","908"];
const weights = {}; read('unitw.json').result.records.forEach(w => { const g = num(w.mishkal); if(g>0 && UNIT_ORDER.includes(w.mida)) (weights[w.mmitzrach] = weights[w.mmitzrach]||{})[w.mida] = r1(g); });
function unitsOf(code){
  const w = weights[code]; if(!w) return [];
  const have = UNIT_ORDER.filter(u => w[u]);
  return have.slice(0,9).map(u => [unitName[u], w[u]]);
}
for(const x of read('foods.json').result.records){
  total[0]++;
  const raw = tidy(x.shmmitzrach);
  if(!raw){ count(0,'no name',''); continue; }
  if(/FFQ/i.test(raw)){ count(0,'questionnaire (FFQ) row',raw); continue; }
  const k = num(x.food_energy), p = num(x.protein), c = num(x.carbohydrates), f = num(x.total_fat);
  const why = wrong(k, p, c, f, num(x.total_dietary_fiber), num(x.alcohol), num(x.sugar_alcohols), raw, true);
  if(why){ count(0,why,raw+' '+[k,p,c,f].join('/')); continue; }
  const name = tidy(raw.replace(/,?\s*לפנ(?![א-ת])( ל[א-ת]+( ה[א-ת]+)?)?/g,'')) || raw; /* "not further specified" */
  const id = key(name), old = seen.get(id);
  const en = tidy(x.english_name).toLowerCase();
  const row = {n:name, b:'', k:r1(k), p:r1(p), c:r1(c), f:r1(f), s:0, u:unitsOf(x.Code), en:en && /^[\x20-\x7e]+$/.test(en) ? en.replace(/,? ?(nfs|ns as to [a-z ]+)/g,'') : ''};
  if(old){ count(0,'duplicate',name); if(!old.u.length) old.u = row.u; continue; }
  seen.set(id, row); rows.push(row);
}

/* Open Food Facts: the most scanned copy of a product wins */
const codes = new Set(), products = read('off.json').concat(read('off_he.json')).filter(p => !codes.has(p.code) && codes.add(p.code)).sort((a,b) => (b.unique_scans_n||0)-(a.unique_scans_n||0));
const PACK = /[\s,(]*(?:\d+\s*[xX*×]\s*)?\d+(?:\.\d+)?\s*(?:גרם|גר'?|ג'|ק"ג|קג|מ"ל|מל|ליטר|kg|gr?|grams?|ml|cl|l|oz)\.?\)?(?![\p{L}\p{N}%])/giu;
for(const x of products){
  total[1]++;
  const raw = tidy(x.product_name_he) || tidy(x.product_name);
  if(!raw || !/\p{L}{2}/u.test(raw)){ count(1,'no name',''); continue; }
  const n = x.nutriments || {}, k = num(n['energy-kcal_100g']), p = num(n.proteins_100g), c = num(n.carbohydrates_100g), f = num(n.fat_100g);
  const why = wrong(k, p, c, f, num(n.fiber_100g), num(n.alcohol_100g) ? num(n.alcohol_100g)*0.79 : 0, 0, raw);
  if(why){ count(1,why,raw+' '+[k,p,c,f].join('/')); continue; }
  let name = tidy(raw.replace(PACK,' ')); if(!/\p{L}{2}/u.test(name)) name = raw;
  if(name.length>80) name = tidy(name.slice(0,80).replace(/\s\S*$/,''));
  let brand = brandOf(x.brands);
  if(/^(מאדן|מעדן|madan)$/i.test(brand)){ name += ' (מעדן)'; brand = ''; } /* the kind of food was typed as the brand */
  const made = brand;
  if(brand && name.toLowerCase().includes(brand.toLowerCase())) brand = '';
  if(!/[\u0590-\u05FFA-Za-z]{2}/.test(name)){ count(1,'name in another script',name); continue; }
  const id = key(name+' '+brand);
  if(seen.has(id)){ count(1,'duplicate',name); continue; }
  const sq = num(x.serving_quantity), row = {n:name, b:brand, k:r1(k), p:r1(p), c:r1(c), f:r1(f), s:1, u:sq>=3 && sq<=420 && sq!==100 ? [['מנה', r1(sq)]] : [], en:'', made, pop:Math.min(9, x.unique_scans_n||0)};
  seen.set(id, row); rows.push(row);
}

/* the same product entered twice: same values, no two different brands, and one name says nothing the other does not */
const NOISE = new Set(words('בטעם עם של גרם אריזה מוצר ב ו the with of flavor flavour טעם'));
const bucket = {}, gone = new Set();
rows.filter(r => r.s===1).forEach(r => { r.set = new Set(words(r.n+' '+r.b).filter(w => !NOISE.has(w) && !/^\d+%?$/.test(w))); r.bw = new Set(words(r.b)); (bucket[[r.p,r.c,r.f].join('/')] = bucket[[r.p,r.c,r.f].join('/')]||[]).push(r); });
const less = (a, b) => [...a.set].every(w => b.set.has(w) || a.bw.has(w));
Object.values(bucket).forEach(l => l.forEach((a, i) => l.slice(i+1).forEach(b => {
  if(gone.has(a) || gone.has(b) || Math.abs(a.k-b.k)>3 || (a.made && b.made && a.made!==b.made) || a.p+a.c+a.f<1) return;
  const ab = less(a, b), ba = less(b, a); if(!ab && !ba) return;
  const q = r => (/[א-ת]/.test(r.n) ? 2 : 0)+(r.b ? 1 : 0), dropIt = ab && ba ? (q(a)<q(b) ? a : b) : ab ? a : b, keep = dropIt===a ? b : a;
  if(dropIt.set.size-[...dropIt.bw].filter(w => dropIt.set.has(w)).length<1) return;
  if(!keep.u.length) keep.u = dropIt.u; if(!keep.made) keep.b = dropIt.b; keep.pop = Math.max(keep.pop, dropIt.pop);
  gone.add(dropIt); count(1,'same product entered twice',dropIt.n+' · '+dropIt.b+'  ==>  '+keep.n+' · '+keep.b);
})));
for(let i = rows.length-1; i>=0; i--) if(gone.has(rows[i])) rows.splice(i, 1);

/* ---- compact file: [name, brand, kcal, protein, carbs, fat, source, units, english, scans]; unit list = [unit index, grams, …]; trailing empties are cut ---- */
const units = [], brands = [''], ix = (list, v) => { let i = list.indexOf(v); if(i<0) i = list.push(v)-1; return i; };
const packed = rows.map(r => {
  const a = [r.n, ix(brands, r.b), r.k, r.p, r.c, r.f, r.s, r.u.flatMap(u => [ix(units, u[0]), u[1]]), r.en, r.pop||0];
  while(a.length>7 && (!a[a.length-1] || a[a.length-1].length===0)) a.pop();
  return a;
});
const alias = {}; Object.keys(BRANDS).forEach(h => { alias[h] = BRANDS[h].map(x => bkey(x)); });
const json = '{"v":1,"date":"'+new Date().toISOString().slice(0,10)+'","sources":["משרד הבריאות","Open Food Facts (ODbL)"],"units":'+JSON.stringify(units)+',"brands":'+JSON.stringify(brands)+',"alias":'+JSON.stringify(alias)+',"rows":[\n'+packed.map(r => JSON.stringify(r)).join(',\n')+'\n]}\n';
fs.writeFileSync(out, json);
fs.writeFileSync(file('dropped.json'), JSON.stringify(examples, null, 1));
[0,1].forEach(s => console.log(s ? 'Open Food Facts' : 'Ministry of Health', 'read', total[s], 'kept', rows.filter(r => r.s===s).length, 'dropped', JSON.stringify(drop[s])));
console.log('rows', rows.length, '| with units', rows.filter(r => r.u.length).length, '| raw', Buffer.byteLength(json), 'gzip', zlib.gzipSync(json).length);

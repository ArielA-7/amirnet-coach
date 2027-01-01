/* Builds data/foods.json, the food table behind "הוסף מאכל" in the nutrition tab.

   node tools/build_foods.mjs <dir> [out]
     <dir> keeps the raw downloads. Whatever is missing there is downloaded first; delete a file to refresh it.

   Sources
     0  Ministry of Health, the national nutrition database (data.gov.il, open licence)
     1  Open Food Facts (openfoodfacts.org, ODbL): products sold in Israel or labelled in Hebrew, from its official bulk export
        (not from its search service, whose robots.txt asks programs to stay away)
     Optional: <dir>/prices.json, {barcode: [name, maker]}, from the price files the supermarket chains publish by law. It tells which
        products are sold here and gives a Hebrew name to those that have none
     Optional: <dir>/he_names.json, {barcode: Hebrew name}, the product_name_he field of the official JSONL export (the CSV leaves it out)
     3  Optional: <dir>/open.json, official tables of other countries: USDA (CC0), Anses Ciqual (CC BY 4.0), CoFID (OGL 3.0), CNF (OGL Canada)
     2  Open Food Facts: the most scanned products of the rest of the world, for imported brands. They rank below the others

   Values are per 100 g and are copied as published, only rounded to one decimal. Rows that cannot be right are dropped, never repaired. */
import fs from 'fs';
import path from 'path';
import zlib from 'zlib';
import vm from 'vm';
import readline from 'readline';
import {Readable} from 'stream';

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
const EXPORT = 'https://openfoodfacts-ds.s3.eu-west-3.amazonaws.com/en.openfoodfacts.org.products.csv.gz';
/* the rest of the world: what many people scan, and a lower bar where the names are in English */
const known = (scans, countries) => scans>=40 || (scans>=20 && /en:(united-states|united-kingdom|canada|australia|ireland|world)/.test(countries||""));
const prices = fs.existsSync(file('prices.json')) ? read('prices.json') : {}, bare = c => c.replace(/^0+/, '');
async function off(name){ /* about 1.5 GB, read as a stream */
  if(fs.existsSync(file(name))) return;
  const r = await fetch(EXPORT, {headers:UA}); if(!r.ok) throw new Error(r.status+' '+EXPORT);
  let col = null; const list = [];
  for await(const line of readline.createInterface({input:Readable.fromWeb(r.body).pipe(zlib.createGunzip()), crlfDelay:Infinity})){
    const a = line.split('\t'); if(!col){ col = {}; a.forEach((x, i) => { col[x] = i; }); continue; }
    const at = k => a[col[k]]||'', code = a[0]; if(!/^\d+$/.test(code) || !at('energy-kcal_100g')) continue;
    const p = prices[bare(code)], here = !!p || at('countries_tags').includes('en:israel') || code.startsWith('729') || /[א-ת]/.test(at('product_name')), scans = +at('unique_scans_n')||0;
    if(!here && !known(scans, at("countries_tags"))) continue;
    const o = {code, il:here, s:scans}; if(p){ o.pn = p[0]; o.pm = p[1]; }
    ['product_name','brands','serving_quantity','energy-kcal_100g','proteins_100g','carbohydrates_100g','fat_100g','fiber_100g','alcohol_100g'].forEach(k => { if(at(k)) o[k] = at(k); });
    list.push(o);
  }
  fs.writeFileSync(file(name), JSON.stringify(list));
}
await Promise.all([
  gov('foods.json', 'c3cb0630-0650-46c1-a068-82d575c094b2'),
  gov('units.json', '98fb46fe-e8de-4067-94d2-b0a8ea4269da'),
  gov('unitw.json', '755d28c0-75f7-40e1-9c8c-ecdd106f9b2d'),
  off('export.json')
]);

/* ---- checks and cleaning ---- */
const num = v => v===null || v===undefined || v==='' || !isFinite(+v) ? null : +v;
const r1 = x => Math.round(x*10)/10;
const tidy = s => String(s||'').replace(/&quot;/g,'"').replace(/&amp;/g,'&').replace(/&#0?39;/g,"'").replace(/&[lg]t;|[<>]/g,' ')
  .replace(/[\u0591-\u05C7\u200B-\u200F\u202A-\u202E\u2066-\u2069\uFEFF]/g,'').replace(/[׳`´‘’]/g,"'").replace(/[״“”„]/g,'"').replace(/שוקלד/g,'שוקולד').replace(/''/g,'"')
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
  "אלפרו":["alpro"], "ברילה":["barilla"], "הרשי'ס":["hershey's","hershey s","hershey"], "לינדט":["lindt","lindt & sprüngli"], "טובלרון":["toblerone"], "סניקרס":["snickers"], "טוויקס":["twix"], "באונטי":["bounty"], "מארס":["mars"], "ריסס":["reese's","reese s","reese"], "האריבו":["haribo"], "מנטוס":["mentos"], "ריטר ספורט":["ritter sport"], "האגן דאז":["häagen dazs","haagen dazs"], "דוריטוס":["doritos"], "צ'יטוס":["cheetos"], "לייס":["lay's","lays","lay s"], "מונסטר":["monster energy","monster"], "גטורייד":["gatorade"], "נסקפה":["nescafé","nescafe"], "נסקוויק":["nesquik"], "מקויטיס":["mcvitie's","mcvities","mcvitie s"], "פילדלפיה":["philadelphia"], "פרזידנט":["président","president"], "בייביבל":["babybel","mini babybel"], "קווסט":["quest","quest nutrition"], "צ'ובאני":["chobani"], "פאגה":["fage"], "אוטלי":["oatly"], "מגי":["maggi"], "דה צ'קו":["de cecco"], "קליף":["clif","clif bar"], "קינד":["kind"], "ויטביקס":["weetabix"], "קוואקר":["quaker","quaker oats"], "טבסקו":["tabasco"], "קיקומן":["kikkoman"], "סקיפי":["skippy"], "הייניקן":["heineken"], "קדבורי":["cadbury"], "ביונד מיט":["beyond meat"], "אימפוסיבל":["impossible"], "וולקרס":["walkers"], "קירקלנד":["kirkland signature","kirkland"], "טריידר ג'וס":["trader joe's","trader joe s","trader joes"], "פיטנס":["fitness"], "נייצ'ר ואלי":["nature valley"], "מקס ברנר":["max brenner"], "קיבוץ עינת":["kibbutz einat","kibutz einat","עינת"], "מיי פרוטאין":["myprotein","my protein"], "פיליפס":["philips"], "בונדואל":["bonduelle"]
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
const drop = {0:{}, 1:{}, 2:{}, 3:{}}, examples = {}, count = (s, why, name) => { drop[s][why] = (drop[s][why]||0)+1; (examples[s+' '+why] = examples[s+' '+why]||[]).push(name); };
const rows = [], seen = new Map(), total = {0:0, 1:0, 2:0, 3:0};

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
const all = read('export.json').sort((a,b) => b.s-a.s), products = all.filter(x => x.il), world = all.filter(x => !x.il);
const he = {}; if(fs.existsSync(file('he_names.json'))) Object.entries(read('he_names.json')).forEach(([c, n]) => { he[bare(c)] = n; });
const till = s => tidy(String(s||'').replace(/([א-ת])(\d)/g,'$1 $2').replace(/([א-ת])([A-Za-z]{2})/g,'$1 $2').replace(/(\d)\s*(ג|גר|מל)(?![א-ת])/g,'$1 גרם').replace(/(^|\s)מעד\./g,'$1מעדן ').replace(/(^|\s)יוג\./g,'$1יוגורט ').replace(/(^|\s)שוק\./g,'$1שוקולד ').replace(/(^|\s)גב\./g,'$1גבינה ').replace(/([א-ת])\.(?=[א-ת])/g,'$1. '));
const PACK = /[\s,(]*(?:\d+\s*[xX*×]\s*)?\d+(?:\.\d+)?\s*(?:גרם|גר'?|ג'|ק"ג|קג|מ"ל|מל|ליטר|kg|gr?|grams?|ml|cl|l|oz)\.?\)?(?![\p{L}\p{N}%])/giu;
for(const [S, x] of products.map(x => [1, x]).concat(world.map(x => [2, x]))){
  total[S]++;
  /* the product's own Hebrew name, else its name, else the short till name of the price files with its abbreviations opened */
  const heb = /[א-ת]{2}/, full = tidy(he[bare(x.code)]), own = heb.test(full) ? full : tidy(x.product_name); x.pn = till(x.pn);
  const raw = /[א-ת]/.test(own) || !/[א-ת]/.test(x.pn||'') ? own || tidy(x.pn) : tidy(x.pn)+(own.length>2 && own.length<40 ? ' ('+own+')' : '');
  if(!raw || !/\p{L}{2}/u.test(raw)){ count(S,'no name',''); continue; }
  const n = x, k = num(n['energy-kcal_100g']), p = num(n.proteins_100g), c = num(n.carbohydrates_100g), f = num(n.fat_100g);
  const why = wrong(k, p, c, f, num(n.fiber_100g), num(n.alcohol_100g) ? num(n.alcohol_100g)*0.79 : 0, 0, raw);
  if(why){ count(S,why,raw+' '+[k,p,c,f].join('/')); continue; }
  let name = tidy(raw.replace(PACK,' ')); if(!/\p{L}{2}/u.test(name)) name = raw;
  if(name.length>80) name = tidy(name.slice(0,80).replace(/\s\S*$/,''));
  let brand = brandOf([x.brands || (x.pm && x.pm!=='לא ידוע' ? x.pm : '')]);
  if(/^(מאדן|מעדן|madan)$/i.test(brand)){ name += ' (מעדן)'; brand = ''; } /* the kind of food was typed as the brand */
  const made = brand;
  if(brand && name.toLowerCase().includes(brand.toLowerCase())) brand = '';
  if(!/[\u0590-\u05FFA-Za-z]{2}/.test(name)){ count(S,'name in another script',name); continue; }
  const id = key(name+' '+brand);
  if(seen.has(id)){ count(S,'duplicate',name); continue; }
  const sq = num(x.serving_quantity), row = {n:name, b:brand, k:r1(k), p:r1(p), c:r1(c), f:r1(f), s:S, u:sq>=3 && sq<=420 && sq!==100 ? [['מנה', r1(sq)]] : [], en:'', made, pop:S===1 ? Math.min(9, x.s) : 0};
  seen.set(id, row); rows.push(row);
}

/* official tables of other countries; a barcode that is already in the export is not read twice */
if(fs.existsSync(file('open.json'))){
  const have = new Set(all.map(x => bare(x.code)));
  for(const x of [].concat(read('open.json').foods || read('open.json'))){
    total[3]++;
    if(x.barcode && have.has(bare(String(x.barcode)))){ count(3,'already in the export',x.name); continue; }
    const en = tidy(x.name), name = tidy(x.name_he) || en, k = num(x.kcal), p = num(x.protein), c = num(x.carbs), f = num(x.fat);
    const why = [k,p,c,f].some(v => v===null) ? 'missing macros' : k<0 || k>902 || p<0 || c<0 || f<0 || p+c+f>106 ? 'impossible values' : ''; if(why){ count(3,why,name); continue; }
    let brand = brandOf([x.brand||'']); const made = brand; if(brand && name.toLowerCase().includes(brand.toLowerCase())) brand = '';
    const id = key(name+' '+brand); if(seen.has(id)){ count(3,'duplicate',name); continue; }
    const sq = num(x.serving_g), row = {n:name.slice(0,80), b:brand, k:r1(k), p:r1(p), c:r1(c), f:r1(f), s:3, u:sq>=3 && sq<=420 && sq!==100 ? [['מנה', r1(sq)]] : [], en:name===en ? '' : en.toLowerCase(), made, pop:0};
    seen.set(id, row); rows.push(row);
  }
}

/* the same product entered twice: same values, no two different brands, and one name says nothing the other does not */
const NOISE = new Set(words('בטעם עם של גרם אריזה מוצר ב ו the with of flavor flavour טעם'));
const bucket = {}, gone = new Set();
rows.filter(r => r.s>0).forEach(r => { r.set = new Set(words(r.n+' '+r.b).filter(w => !NOISE.has(w) && !/^\d+%?$/.test(w))); r.bw = new Set(words(r.b)); (bucket[[r.p,r.c,r.f].join('/')] = bucket[[r.p,r.c,r.f].join('/')]||[]).push(r); });
const less = (a, b) => [...a.set].every(w => b.set.has(w) || a.bw.has(w));
Object.values(bucket).forEach(l => l.forEach((a, i) => l.slice(i+1).forEach(b => {
  if(gone.has(a) || gone.has(b) || Math.abs(a.k-b.k)>3 || (a.made && b.made && a.made!==b.made) || a.p+a.c+a.f<1) return;
  const ab = less(a, b), ba = less(b, a); if(!ab && !ba) return;
  const q = r => (/[א-ת]/.test(r.n) ? 2 : 0)+(r.b ? 1 : 0), dropIt = ab && ba ? (q(a)<q(b) ? a : b) : ab ? a : b, keep = dropIt===a ? b : a; if(keep.s>dropIt.s) keep.s = dropIt.s;
  if(dropIt.set.size-[...dropIt.bw].filter(w => dropIt.set.has(w)).length<1) return;
  if(!keep.u.length) keep.u = dropIt.u; if(!keep.made) keep.b = dropIt.b; keep.pop = Math.max(keep.pop, dropIt.pop);
  gone.add(dropIt); count(dropIt.s,'same product entered twice',dropIt.n+' · '+dropIt.b+'  ==>  '+keep.n+' · '+keep.b);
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
const json = '{"v":1,"date":"'+new Date().toISOString().slice(0,10)+'","sources":["משרד הבריאות","Open Food Facts (ODbL)","USDA FoodData Central (CC0)","Anses Ciqual 2020 (CC BY 4.0)","CoFID 2021 (OGL 3.0)","Canadian Nutrient File (OGL Canada)"],"units":'+JSON.stringify(units)+',"brands":'+JSON.stringify(brands)+',"alias":'+JSON.stringify(alias)+',"rows":[\n'+packed.map(r => JSON.stringify(r)).join(',\n')+'\n]}\n';
fs.writeFileSync(out, json);
fs.writeFileSync(file('dropped.json'), JSON.stringify(examples, null, 1));
[0,1,2,3].forEach(s => console.log(['Ministry of Health','Open Food Facts','Open Food Facts, world','Other official tables'][s], 'read', total[s], 'kept', rows.filter(r => r.s===s).length, 'dropped', JSON.stringify(drop[s])));
console.log('rows', rows.length, '| with units', rows.filter(r => r.u.length).length, '| raw', Buffer.byteLength(json), 'gzip', zlib.gzipSync(json).length);

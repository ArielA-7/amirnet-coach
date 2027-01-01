var SHELL_CACHE = "amirnet-shell-v1";
var IMG_CACHE = "amirnet-img-v1";
var FONT_CACHE = "amirnet-fonts-v1";

var COURSE_CACHE = "hw-courses-v1";

var SHELL_URLS = ["./", "./index.html", "./manifest.json"];

self.addEventListener("install", function(e){
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL_CACHE).then(function(c){ return c.addAll(SHELL_URLS); }).catch(function(){}));
});

self.addEventListener("activate", function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if(k !== SHELL_CACHE && k !== IMG_CACHE && k !== FONT_CACHE && k !== COURSE_CACHE){
          return caches.delete(k);
        }
      }));
    }).then(function(){ return self.clients.claim(); }) /* the page asks for the images once it is up */
  );
});

self.addEventListener("message", function(e){
  if(e.data && e.data.type === "start-precache"){
    e.waitUntil ? e.waitUntil(precacheAll(e.data.modes)) : precacheAll(e.data.modes);
  }
});

async function notifyClients(msg){
  var clients = await self.clients.matchAll();
  clients.forEach(function(c){ c.postMessage(msg); });
}

var precaching = false;
/* Saves every word photo and every course file (their drawings are inside them) for the modes this user has.
   Only what is missing or changed is fetched, and the page hears about it only when there is something to fetch. */
var COURSE_OF = {psycho:"psycho", hebnum:"psycho", market:"market", devops:"devops", lab:"devops", speech:"speech", calm:"calm", amirnet:"amirnet"};
async function precacheAll(modes){
  if(precaching) return;
  precaching = true;
  try{
    var can = function(m){ return !modes || modes.indexOf(m) !== -1; };
    var got = await Promise.all(["img-manifest.json", "courses-manifest.json"].map(function(f){ return fetch(f, {cache:"no-store"}).then(function(r){ if(!r.ok) throw 0; return r.json(); }); }));
    var urls = got[0], files = got[1];
    var imgs = await caches.open(IMG_CACHE), courses = await caches.open(COURSE_CACHE);
    var full = function(u){ return new URL(u, self.registration.scope).href; };
    var have = {}, wanted = {}; (await imgs.keys()).forEach(function(rq){ have[rq.url] = 1; });
    urls.forEach(function(u){ wanted[full(u)] = 1; });
    // Hebrew word photos that were withdrawn or replaced: remove them from the device too
    await Promise.all(Object.keys(have).filter(function(u){ return u.indexOf("/img/heb/") !== -1 && !wanted[u]; }).map(function(u){ return imgs.delete(u); }));
    var jobs = [], total = 0;
    Object.keys(files).forEach(function(f){ /* courses first: they are small and matter most */
      if(!can(COURSE_OF[f.split(/[._]/)[0]] || "")) return;
      total++; jobs.push({u:"courses/"+f, v:files[f]});
    });
    jobs = (await Promise.all(jobs.map(function(j){ return courses.match(j.u).then(function(h){ return h && h.headers.get("x-hw-ver") === j.v ? null : j; }); }))).filter(Boolean);
    urls.forEach(function(u){ if(!can(u.indexOf("img/heb/") === 0 ? "psycho" : "amirnet")) return; total++; if(!have[full(u)]) jobs.push({u:u}); });
    var failed = 0, n = 0, done = total - jobs.length, idx = 0;
    if(jobs.length) await notifyClients({type:"precache-start", total:total, done:done, missing:jobs.length});
    async function worker(){
      while(idx < jobs.length){
        var j = jobs[idx++];
        try{
          var r = await fetch(j.u, j.v ? {cache:"no-cache"} : {});
          if(!r.ok) throw 0;
          if(j.v) await courses.put(j.u, new Response(await r.arrayBuffer(), {headers:{"content-type":r.headers.get("content-type") || "text/plain", "x-hw-ver":j.v}}));
          else await imgs.put(j.u, r);
          done++; n++;
        }catch(e){ failed++; }
        if((n + failed) % 40 === 0) notifyClients({type:"precache-progress", done:done, total:total});
      }
    }
    await Promise.all([worker(), worker(), worker()]);
    await notifyClients({type:"precache-complete", total:total, done:done, downloaded:n, failed:failed});
  }catch(e){}
  finally{ precaching = false; }
}

function isImageRequest(url){
  return url.pathname.indexOf("/img/") !== -1;
}
function isFontHost(url){
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}
/* courses/speech.js looks for data-hw-offline and shows its own message with a retry button */
var TOOL_OFFLINE = '<!doctype html><html lang="he" dir="rtl" data-hw-offline><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>גלאי תקיעות</title></head>' +
  '<body style="font:16px/1.6 system-ui,sans-serif; padding:24px; text-align:center"><p>אין חיבור לאינטרנט, והגלאי עוד לא נשמר במכשיר. פותחים אותו פעם אחת עם רשת, ומאז הוא נפתח גם בלי.</p></body></html>';

self.addEventListener("fetch", function(e){
  var req = e.request;
  if(req.method !== "GET") return;
  var url = new URL(req.url);

  // images: cache-first, cache forever once viewed (and precached in bulk on activate)
  if(url.origin === self.location.origin && isImageRequest(url)){
    e.respondWith(
      caches.open(IMG_CACHE).then(function(cache){
        return cache.match(req).then(function(hit){
          if(hit) return hit;
          return fetch(req).then(function(res){
            if(res && res.ok) cache.put(req, res.clone());
            return res;
          }).catch(function(){ return hit; });
        });
      })
    );
    return;
  }

  // google fonts: stale-while-revalidate
  if(isFontHost(url)){
    e.respondWith(
      caches.open(FONT_CACHE).then(function(cache){
        return cache.match(req).then(function(hit){
          var fetchPromise = fetch(req).then(function(res){
            cache.put(req, res.clone());
            return res;
          }).catch(function(){ return hit; });
          return hit || fetchPromise;
        });
      })
    );
    return;
  }

  // stutter detector (its page and the face library it loads on demand): network-first with the same rules as the shell below,
  // saved with the courses under the path alone, so ?embed=1 and the plain address share one copy
  if(url.origin === self.location.origin && url.pathname.indexOf("/stutter/") !== -1){
    var key = url.origin + url.pathname;
    var kept = function(){ return caches.open(COURSE_CACHE).then(function(c){ return c.match(key); }); };
    var fresh = fetch(req, {cache:"no-cache"}).then(function(res){
      if(res && res.ok){
        var dup = res.clone();
        caches.open(COURSE_CACHE).then(function(c){ return c.put(key, dup); }).catch(function(){});
      }
      return res;
    });
    /* no saved copy and no network: the app shell must not open inside the frame, so the page gets a short notice instead */
    var best = fresh.then(function(res){ return res.ok ? res : kept().then(function(hit){ return hit || res; }); },
                          function(err){ return kept().then(function(hit){ if(hit) return hit; if(req.mode === "navigate") return new Response(TOOL_OFFLINE, {status:503, headers:{"content-type":"text/html; charset=utf-8"}}); throw err; }); });
    var late = new Promise(function(resolve){ setTimeout(function(){ kept().then(function(hit){ if(hit) resolve(hit); }, function(){}); }, 5000); });
    e.respondWith(Promise.race([best, late]));
    return;
  }

  // app shell (HTML / manifest / courses): network-first; the saved copy steps in when offline, on a server error, or after 5 seconds
  if(url.origin === self.location.origin){
    var nav = req.mode === "navigate";
    var saved = function(){
      var any = function(){ return caches.match(req, {ignoreSearch: nav}); };
      return (url.pathname.indexOf("/courses/") !== -1 ? caches.open(COURSE_CACHE).then(function(c){ return c.match(url.origin + url.pathname); }).then(function(h){ return h || any(); }) : any()).then(function(hit){ return hit || (nav ? caches.match("./index.html") : undefined); });
    };
    var net = fetch(req, {cache:"no-cache"}).then(function(res){
      if(res && res.ok && !/[?&](v|nc)=/.test(url.search)){
        var copy = res.clone();
        caches.open(SHELL_CACHE).then(function(cache){ return cache.put(req, copy); }).catch(function(){});
      }
      return res;
    });
    var good = net.then(function(res){ return res.ok ? res : saved().then(function(hit){ return hit || res; }); },
                        function(err){ return saved().then(function(hit){ if(hit) return hit; throw err; }); });
    var slow = new Promise(function(resolve){ setTimeout(function(){ saved().then(function(hit){ if(hit) resolve(hit); }, function(){}); }, 5000); });
    e.respondWith(Promise.race([good, slow]));
  }
});

var SHELL_CACHE = "amirnet-shell-v1";
var IMG_CACHE = "amirnet-img-v1";
var FONT_CACHE = "amirnet-fonts-v1";

var SHELL_URLS = ["./", "./index.html", "./manifest.json"];

self.addEventListener("install", function(e){
  self.skipWaiting();
  e.waitUntil(caches.open(SHELL_CACHE).then(function(c){ return c.addAll(SHELL_URLS); }).catch(function(){}));
});

self.addEventListener("activate", function(e){
  e.waitUntil(
    caches.keys().then(function(keys){
      return Promise.all(keys.map(function(k){
        if(k !== SHELL_CACHE && k !== IMG_CACHE && k !== FONT_CACHE && k !== "hw-voice-v1"){
          return caches.delete(k);
        }
      }));
    }).then(function(){ return self.clients.claim(); }) /* the page asks for the images once it is up */
  );
});

self.addEventListener("message", function(e){
  if(e.data && e.data.type === "start-precache"){
    e.waitUntil ? e.waitUntil(precacheAllImages()) : precacheAllImages();
  }
});

async function notifyClients(msg){
  var clients = await self.clients.matchAll();
  clients.forEach(function(c){ c.postMessage(msg); });
}

var precaching = false;
async function precacheAllImages(){
  if(precaching) return;
  precaching = true;
  try{
    var res = await fetch("img-manifest.json", {cache:"no-store"});
    if(!res.ok) return;
    var urls = await res.json();
    var cache = await caches.open(IMG_CACHE);
    // Hebrew word photos that were withdrawn or replaced: remove them from the device too
    try{
      var wanted = {}; urls.forEach(function(u){ wanted[new URL(u, self.registration.scope).href] = 1; });
      var cached = await cache.keys();
      await Promise.all(cached.map(function(rq){ if(rq.url.indexOf("/img/heb/") !== -1 && !wanted[rq.url]) return cache.delete(rq); }));
    }catch(e){}
    var total = urls.length, done = 0, downloaded = 0;
    var CONCURRENCY = 3;
    var idx = 0;
    await notifyClients({type:"precache-start", total: total});
    async function worker(){
      while(idx < urls.length){
        var url = urls[idx++];
        try{
          var hit = await cache.match(url);
          if(!hit){
            var r = await fetch(url);
            if(r && r.ok){ await cache.put(url, r); downloaded++; }
          }
        }catch(e){}
        done++;
        if(done % 40 === 0 || done === total){
          notifyClients({type:"precache-progress", done: done, total: total});
        }
      }
    }
    var workers = [];
    for(var i=0;i<CONCURRENCY;i++) workers.push(worker());
    await Promise.all(workers);
    notifyClients({type:"precache-complete", total: total, downloaded: downloaded});
  }catch(e){}
  finally{ precaching = false; }
}

function isImageRequest(url){
  return url.pathname.indexOf("/img/") !== -1;
}
function isFontHost(url){
  return url.hostname === "fonts.googleapis.com" || url.hostname === "fonts.gstatic.com";
}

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

  // app shell (HTML / manifest / courses): network-first; the saved copy steps in when offline, on a server error, or after 5 seconds
  if(url.origin === self.location.origin){
    var nav = req.mode === "navigate";
    var saved = function(){
      return caches.match(req, {ignoreSearch: nav}).then(function(hit){ return hit || (nav ? caches.match("./index.html") : undefined); });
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

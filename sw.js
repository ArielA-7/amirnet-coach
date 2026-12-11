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
        if(k !== SHELL_CACHE && k !== IMG_CACHE && k !== FONT_CACHE){
          return caches.delete(k);
        }
      }));
    }).then(function(){ return self.clients.claim(); })
  );
});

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

  // images: cache-first, cache forever once viewed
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

  // app shell (HTML / manifest): network-first, fall back to cache when offline
  if(url.origin === self.location.origin){
    e.respondWith(
      fetch(req).then(function(res){
        if(res && res.ok){
          var copy = res.clone();
          caches.open(SHELL_CACHE).then(function(cache){ cache.put(req, copy); });
        }
        return res;
      }).catch(function(){
        return caches.match(req).then(function(hit){
          return hit || caches.match("./index.html");
        });
      })
    );
  }
});

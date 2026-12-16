/**
 * Copyright 2018 Google Inc. All Rights Reserved.
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *     http://www.apache.org/licenses/LICENSE-2.0
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */

// If the loader is already loaded, just stop.
if (!self.define) {
  let registry = {};

  // Used for `eval` and `importScripts` where we can't get script URL by other means.
  // In both cases, it's safe to use a global var because those functions are synchronous.
  let nextDefineUri;

  const singleRequire = (uri, parentUri) => {
    uri = new URL(uri + ".js", parentUri).href;
    return registry[uri] || (
      
        new Promise(resolve => {
          if ("document" in self) {
            const script = document.createElement("script");
            script.src = uri;
            script.onload = resolve;
            document.head.appendChild(script);
          } else {
            nextDefineUri = uri;
            importScripts(uri);
            resolve();
          }
        })
      
      .then(() => {
        let promise = registry[uri];
        if (!promise) {
          throw new Error(`Module ${uri} didn’t register its module`);
        }
        return promise;
      })
    );
  };

  self.define = (depsNames, factory) => {
    const uri = nextDefineUri || ("document" in self ? document.currentScript.src : "") || location.href;
    if (registry[uri]) {
      // Module is already loading or loaded.
      return;
    }
    let exports = {};
    const require = depUri => singleRequire(depUri, uri);
    const specialDeps = {
      module: { uri },
      exports,
      require
    };
    registry[uri] = Promise.all(depsNames.map(
      depName => specialDeps[depName] || require(depName)
    )).then(deps => {
      factory(...deps);
      return exports;
    });
  };
}
define(['./workbox-afac4cd2'], (function (workbox) { 'use strict';

  self.skipWaiting();
  workbox.clientsClaim();
  /**
   * The precacheAndRoute() method efficiently caches and responds to
   * requests for URLs in the manifest.
   * See https://goo.gl/S9QRab
   */
  workbox.precacheAndRoute([{
    "url": "pwa-maskable-512x512.png",
    "revision": "ecee3c0b4802caa0b73ce19c50e4b38f"
  }, {
    "url": "pwa-512x512.png",
    "revision": "13a9747bef532670ab011c7d40ddc892"
  }, {
    "url": "pwa-192x192.png",
    "revision": "f1af93b2f32a8ac666fa7613d9a8816e"
  }, {
    "url": "index.html",
    "revision": "b86f9516f433fc899cf1f204aecfe6e5"
  }, {
    "url": "icon.svg",
    "revision": "25ed1491b8927a787f5b57feb9e3474d"
  }, {
    "url": "apple-touch-icon.png",
    "revision": "36633980635648a8a2ff2516f02a7f87"
  }, {
    "url": "src/assets/images/realistic_rain_alley_1797410111242.jpg",
    "revision": "df224120bdccddfd20f96b79d7a63652"
  }, {
    "url": "src/assets/images/realistic_astronaut_avatar_1797410112526.jpg",
    "revision": "45b990b2c1c221f6ba13f278416df491"
  }, {
    "url": "src/assets/images/realistic_actor_avatar_1797410111628.jpg",
    "revision": "edf1aef3fd44b2e907907b3b203a76dd"
  }, {
    "url": "src/assets/images/ghibli_sky_train_1797410110260.jpg",
    "revision": "1dcf821e0b3f73540aee31b3197140bc"
  }, {
    "url": "src/assets/images/ghibli_lantern_girl_1797410110250.jpg",
    "revision": "63b0e14cd9fb6bfee8483c0655fe810d"
  }, {
    "url": "src/assets/images/ghibli_clockmaker_avatar_1797410109467.jpg",
    "revision": "f9bfb734436394be2b64f3afe3063a99"
  }, {
    "url": "assets/workbox-window.prod.es5-Bd17z0YL.js",
    "revision": null
  }, {
    "url": "assets/index-DHEq49Qm.js",
    "revision": null
  }, {
    "url": "assets/index-D1mcNCId.css",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-16-15-43-53-39_320a9a695de7cdce83ed5281148d6f19_a9ead363.jpg",
    "revision": null
  }, {
    "url": "assets/aistudio/Screenshot_2026-12-16-15-42-43-35_320a9a695de7cdce83ed5281148d6f19_348cf7e0.jpg",
    "revision": null
  }, {
    "url": "apple-touch-icon.png",
    "revision": "36633980635648a8a2ff2516f02a7f87"
  }, {
    "url": "icon.svg",
    "revision": "25ed1491b8927a787f5b57feb9e3474d"
  }, {
    "url": "pwa-192x192.png",
    "revision": "f1af93b2f32a8ac666fa7613d9a8816e"
  }, {
    "url": "pwa-512x512.png",
    "revision": "13a9747bef532670ab011c7d40ddc892"
  }, {
    "url": "pwa-maskable-512x512.png",
    "revision": "ecee3c0b4802caa0b73ce19c50e4b38f"
  }, {
    "url": "manifest.webmanifest",
    "revision": "b32bb8fd06940cf987cde3d9a2f7a5f3"
  }], {});
  workbox.cleanupOutdatedCaches();
  workbox.registerRoute(new workbox.NavigationRoute(workbox.createHandlerBoundToURL("index.html"), {
    denylist: [/^\/api\//]
  }));
  workbox.registerRoute(/^https:\/\/fonts\.googleapis\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "google-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');
  workbox.registerRoute(/^https:\/\/fonts\.gstatic\.com\/.*/i, new workbox.CacheFirst({
    "cacheName": "gstatic-fonts-cache",
    plugins: [new workbox.ExpirationPlugin({
      maxEntries: 10,
      maxAgeSeconds: 31536000
    }), new workbox.CacheableResponsePlugin({
      statuses: [0, 200]
    })]
  }), 'GET');

}));

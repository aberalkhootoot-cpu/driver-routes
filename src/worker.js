// التشغيل على Cloudflare Workers: الصفحات من dist/ (assets)، والـ API هنا.
// البيانات في D1، والصور في KV.
import { createApp } from './app.js';
import { makeConfig } from './config.js';
import { d1Db, kvFiles } from './adapters/cloudflare.js';

let app;

export default {
  fetch(request, env, ctx) {
    if (!app) app = createApp({ db: d1Db(env.DB), files: kvFiles(env.PHOTOS), config: makeConfig(env) });
    return app.fetch(request, env, ctx);
  },
};

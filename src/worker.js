// التشغيل على Cloudflare Workers: الصفحات من dist/ (assets)، والـ API هنا.
// البيانات في D1، والصور في KV.
import { createApp } from './app.js';
import { makeConfig } from './config.js';
import { d1Db, kvFiles } from './adapters/cloudflare.js';

let app;

export default {
  fetch(request, env, ctx) {
    if (!app) {
      const config = makeConfig(env);
      // على Cloudflare لازم ADMIN_API_KEY يتحط كـ secret، ولحد ما يتحط لوحة الأوبريشن مقفولة.
      if (!env.ADMIN_API_KEY) config.adminApiKey = null;
      app = createApp({ db: d1Db(env.DB), files: kvFiles(env.PHOTOS), config });
    }
    return app.fetch(request, env, ctx);
  },
};

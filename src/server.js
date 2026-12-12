'use strict';
// التشغيل على Node (جهاز أو سيرفر أو Docker): npm start
const path = require('node:path');
const { serve } = require('@hono/node-server');
const { makeConfig } = require('./config');
const { openDb, fileStore } = require('./adapters/node');
const { createNodeHandler } = require('./node-app');

const root = path.join(__dirname, '..');
const config = makeConfig(process.env);
const port = Number(process.env.PORT || 3000);

if (config.adminApiKey === 'change-me') {
  console.warn('⚠️  ADMIN_API_KEY مش متغير. غيّره قبل التشغيل الحقيقي.');
}

const fetchHandler = createNodeHandler({
  db: openDb(process.env.DB_PATH || path.join(root, 'data', 'app.db')),
  files: fileStore(process.env.UPLOADS_DIR || path.join(root, 'uploads')),
  config,
});

serve({ fetch: fetchHandler, port }, () => {
  console.log(`✅ شغال على http://localhost:${port}`);
  console.log(`   تطبيق السواق:   http://localhost:${port}/`);
  console.log(`   لوحة الأوبريشن: http://localhost:${port}/admin`);
});

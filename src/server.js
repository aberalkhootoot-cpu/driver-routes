'use strict';
const config = require('./config');
const { openDb } = require('./db');
const { createApp } = require('./app');

if (config.adminApiKey === 'change-me') {
  console.warn('⚠️  ADMIN_API_KEY مش متغير. غيّره قبل التشغيل الحقيقي.');
}

const db = openDb(config.dbPath);
const app = createApp({ db, config });

app.listen(config.port, () => {
  console.log(`✅ شغال على http://localhost:${config.port}`);
  console.log(`   تطبيق السواق:   http://localhost:${config.port}/`);
  console.log(`   لوحة الأوبريشن: http://localhost:${config.port}/admin`);
});

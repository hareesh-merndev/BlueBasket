import { defineConfig } from 'vitest/config';

export default defineConfig({
  test: {
    fileParallelism: false, testTimeout: 30_000, hookTimeout: 60_000,
    env: {
      NODE_ENV: 'test',
      MONGODB_URI: process.env.TEST_MONGODB_URI || 'mongodb://127.0.0.1:27017/shop_test?replicaSet=rs0',
      JWT_ACCESS_SECRET: 'test-access-secret-that-is-long-enough-000', JWT_CHALLENGE_SECRET: 'test-challenge-secret-long-enough-00000',
      ENCRYPTION_KEY: '0'.repeat(64), PAYTM_STAGING_MID: 'TESTMID123', PAYTM_STAGING_KEY: 'abcdefghijklmnop',
      PAYTM_TEST_HOST: 'http://127.0.0.1:5999',
      CLOUDINARY_CLOUD_NAME: '', SMTP_HOST: '',
    },
  },
});

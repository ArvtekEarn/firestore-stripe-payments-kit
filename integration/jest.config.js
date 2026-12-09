module.exports = {
  rootDir: __dirname,
  testEnvironment: 'node',
  // firebase-admin 14 pulls in jose 6 (ESM only): let ts-jest turn it into CommonJS.
  transform: {
    '^.+\\.[tj]s$': ['ts-jest', { tsconfig: { allowJs: true, esModuleInterop: true, module: 'commonjs', target: 'ES2022' }, diagnostics: false }],
  },
  transformIgnorePatterns: ['/node_modules/(?!jose/)'],
  testMatch: ['<rootDir>/**/*.itest.ts'],
  testTimeout: 30000,
  maxWorkers: 1,
};

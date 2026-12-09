module.exports = {
  testEnvironment: 'node',
  transform: { '^.+\\.ts$': ['ts-jest', { tsconfig: '<rootDir>/tsconfig.json' }] },
  testMatch: ['<rootDir>/tests/**/*.test.ts'],
  moduleNameMapper: { '^firebase-functions$': '<rootDir>/tests/stubs/firebase-functions-logger.ts' },
};

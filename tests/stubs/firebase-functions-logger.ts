// Unit tests only: the real firebase-functions logger pulls in ESM-only auth deps that ts-jest can't load.
export const logger = { log: jest.fn(), info: jest.fn(), warn: jest.fn(), error: jest.fn(), debug: jest.fn() };

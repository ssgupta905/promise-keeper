module.exports = {
  testEnvironment: 'node',
  roots: ['<rootDir>/src/test'],
  transform: { '^.+\\.tsx?$': ['ts-jest', { tsconfig: 'tsconfig.test.json' }] },
};

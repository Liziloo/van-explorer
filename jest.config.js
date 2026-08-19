module.exports = {
  setupFiles: ['<rootDir>/tests/setup.js'],
  transform: {
    '^.+\\.js$': ['babel-jest', { presets: ['@babel/preset-env'] }],
  },
  testEnvironment: 'jsdom',
};

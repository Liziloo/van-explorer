import path from 'path';

export default {
  setupFiles: [path.resolve(__dirname, './tests/setup.js')],
  transform: {
    '^.+\\.js$': ['babel-jest', { presets: ['@babel/preset-env'] }]
  },
  testEnvironment: 'jsdom'
};

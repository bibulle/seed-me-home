const { NxAppWebpackPlugin } = require('@nx/webpack/app-plugin');

const production = process.env.NX_TASK_TARGET_CONFIGURATION === 'production';

module.exports = {
  plugins: [
    new NxAppWebpackPlugin({
      target: 'node',
      compiler: 'tsc',
      outputHashing: 'none',
      outputPath: '../../dist/apps/downloader',
      main: './src/main.ts',
      tsConfig: './tsconfig.app.json',
      assets: ['./src/assets'],
      ...(production && {
        optimization: true,
        extractLicenses: true,
        fileReplacements: [{ replace: './src/environments/environment.ts', with: './src/environments/environment.prod.ts' }],
      }),
    }),
  ],
};

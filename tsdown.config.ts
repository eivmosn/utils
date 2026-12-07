import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: ['./src/index.ts', './src/vue/index.ts'],
  format: {
    esm: {
      target: ['es2020'],
    },
  },
  // exports 由 package.json 手工维护：还要额外暴露 ./calendar、./date 等子路径
  exports: false,
  target: 'es2020',
  unbundle: true,
  root: './src',
  clean: true,
  dts: true,
  deps: {
    neverBundle: ['vue'],
  },
})

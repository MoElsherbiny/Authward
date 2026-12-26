import { defineConfig } from 'tsdown'

export default defineConfig({
  entry: {
    index: 'src/index.ts',
    redis: 'src/redis.ts',
    'social-providers/index': 'src/social-providers/index.ts',
  },
  format: 'esm',
  dts: true,
  platform: 'neutral',
  clean: true,
  sourcemap: true,
})

import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: Number(process.env.H5_PORT || 5174),
    host: '0.0.0.0',
    proxy: { '/api': `http://localhost:${process.env.PORT || 3000}` },
  },
});

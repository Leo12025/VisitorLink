import { defineConfig } from 'vite';
import vue from '@vitejs/plugin-vue';

export default defineConfig({
  plugins: [vue()],
  server: {
    port: Number(process.env.ADMIN_PORT || 5173),
    proxy: { '/api': `http://localhost:${process.env.PORT || 3000}` },
  },
});

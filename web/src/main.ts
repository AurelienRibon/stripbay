import '@fontsource-variable/schibsted-grotesk/wght.css';
import '@fontsource-variable/schibsted-grotesk/wght-italic.css';
import '@fontsource-variable/geist-mono/wght.css';
import './styles/tokens.css';
import './styles/base.css';
import './styles/controls.css';
import './styles/tones.css';
import './styles/prose.css';
import { createApp } from 'vue';
import App from './App.vue';
import { startLiveUpdates } from './composables/live';
import { applyTheme } from './composables/theme';
import { router } from './router';

applyTheme();
startLiveUpdates();
createApp(App).use(router).mount('#app');

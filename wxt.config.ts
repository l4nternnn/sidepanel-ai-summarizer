import tailwindcss from '@tailwindcss/vite';
import { defineConfig } from 'wxt';

const icons = {
  16: 'icon/16.png',
  32: 'icon/32.png',
  48: 'icon/48.png',
  128: 'icon/128.png',
};

export default defineConfig({
  modules: ['@wxt-dev/module-react'],
  manifestVersion: 3,
  vite: () => ({ plugins: [tailwindcss()] }),
  manifest: {
    default_locale: 'zh_CN',
    name: '__MSG_extensionName__',
    description: '__MSG_extensionDescription__',
    icons,
    permissions: ['storage', 'unlimitedStorage', 'contextMenus', 'tabs', 'scripting', 'sidePanel'],
    host_permissions: ['<all_urls>'],
    action: { default_title: '__MSG_actionTitle__', default_icon: icons },
    commands: {
      _execute_action: { suggested_key: { default: 'Alt+S' } },
    },
  },
});

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const { loader, themeEnvironment, settingsTheme, root } = require('./load-source.cjs');

test('first visit starts light before React renders, without saving it as a choice (owner 2026-12-16)', () => {
  const { theme, rootElement, styles, values } = themeEnvironment();
  theme.applyThemeAtStartup();
  assert.equal(theme.getThemeMode(), 'light');
  assert.equal(rootElement.classList.contains('light'), true);
  assert.equal(rootElement.classList.contains('dark'), false);
  assert.equal(rootElement.style.colorScheme, 'light');
  assert.equal(styles.get('--background'), 'var(--background-light)');
  assert.equal(values.has('stakex_theme_mode'), false);
  assert.equal(styles.get('--brand-primary'), '#2460EB');
});

test('saved dark mode is applied and survives a new session', () => {
  const first = themeEnvironment();
  first.theme.setThemeMode('dark');
  assert.equal(first.values.get('stakex_theme_mode_version'), '4');
  const second = themeEnvironment(Object.fromEntries(first.values));
  second.theme.applyThemeAtStartup();
  assert.equal(second.rootElement.classList.contains('dark'), true);
  assert.equal(second.rootElement.style.colorScheme, 'dark');
  assert.equal(second.styles.get('--text'), 'var(--text-dark)');
});

test('a value saved under an older version (v2 was saved on every startup; v3 was picked on the Emerald Salon) is ignored and the visitor starts light', () => {
  for (const version of ['2', '3']) {
    const { theme, rootElement } = themeEnvironment({ stakex_theme_mode: 'dark', stakex_theme_mode_version: version });
    theme.applyThemeAtStartup();
    assert.equal(rootElement.classList.contains('light'), true, version);
    assert.equal(rootElement.classList.contains('dark'), false, version);
  }
});

test('invalid stored mode safely falls back to light', () => {
  const { theme } = themeEnvironment({ stakex_theme_mode: 'automatic', stakex_theme_mode_version: '4' });
  assert.equal(theme.getThemeMode(), 'light');
});

test('the default admin picks reaches a visitor who has not picked, now and on the next visit, without becoming their choice', () => {
  const first = themeEnvironment();
  first.theme.applyThemeAtStartup();
  first.theme.setSiteDefaultThemeMode('dark');
  assert.equal(first.rootElement.classList.contains('dark'), true);
  assert.equal(first.rootElement.classList.contains('light'), false);
  assert.equal(first.theme.getThemeMode(), 'dark');
  assert.equal(first.values.has('stakex_theme_mode'), false);
  const second = themeEnvironment(Object.fromEntries(first.values));
  second.theme.applyThemeAtStartup();
  assert.equal(second.rootElement.classList.contains('dark'), true, 'the next visit paints dark before the settings arrive');
});

test("the visitor's own pick beats the default admin picks", () => {
  const first = themeEnvironment();
  first.theme.setThemeMode('light');
  first.theme.setSiteDefaultThemeMode('dark');
  assert.equal(first.rootElement.classList.contains('light'), true);
  const second = themeEnvironment(Object.fromEntries(first.values));
  second.theme.applyThemeAtStartup();
  assert.equal(second.rootElement.classList.contains('light'), true);
  assert.equal(second.theme.getThemeMode(), 'light');
});

test('admin clearing the default, or a mode that is not light or dark, brings visitors back to light', () => {
  const { theme, rootElement, values } = themeEnvironment();
  theme.setSiteDefaultThemeMode('dark');
  theme.setSiteDefaultThemeMode(undefined);
  assert.equal(rootElement.classList.contains('light'), true);
  assert.equal(values.has('stakex_theme_site_default'), false);
  theme.setSiteDefaultThemeMode('dark');
  theme.setSiteDefaultThemeMode('system');
  assert.equal(rootElement.classList.contains('light'), true);
  assert.equal(theme.getThemeMode(), 'light');
});

test('reading the same admin default again does not switch the mode again', () => {
  const { theme, globals } = themeEnvironment();
  theme.applyThemeAtStartup();
  let switches = 0;
  globals.window.addEventListener('theme-mode-change', () => { switches++; });
  theme.setSiteDefaultThemeMode('dark');
  theme.setSiteDefaultThemeMode('dark');
  theme.setSiteDefaultThemeMode(null);
  theme.setSiteDefaultThemeMode(null);
  assert.equal(switches, 2);
});

test('with blocked storage the admin default still applies for this page load', () => {
  const { theme, rootElement } = themeEnvironment({}, true);
  assert.doesNotThrow(() => theme.applyThemeAtStartup());
  assert.doesNotThrow(() => theme.setSiteDefaultThemeMode('dark'));
  assert.equal(rootElement.classList.contains('dark'), true);
  assert.equal(theme.getThemeMode(), 'dark');
});

test('switching dark back to light resets every semantic palette variable', () => {
  const { theme, styles, rootElement } = themeEnvironment();
  theme.setThemeMode('dark');
  const keys = Array.from(styles.keys());
  theme.setThemeMode('light');
  for (const key of keys) assert.match(styles.get(key), /light/, key);
  assert.equal(rootElement.classList.contains('dark'), false);
  assert.equal(rootElement.classList.contains('light'), true);
});

test('mode event is emitted after styles, classes and preference are updated', () => {
  const { theme, globals, rootElement, values, styles } = themeEnvironment();
  let count = 0;
  globals.window.addEventListener('theme-mode-change', event => {
    count++;
    assert.equal(event.detail.mode, 'dark');
    assert.equal(values.get('stakex_theme_mode'), 'dark');
    assert.equal(values.get('stakex_theme_mode_version'), '4');
    assert.equal(rootElement.classList.contains('dark'), true);
    assert.equal(styles.get('--surface'), 'var(--surface-dark)');
  });
  theme.setThemeMode('dark');
  assert.equal(count, 1);
});

test('blocked browser storage still allows repeated light/dark switching', () => {
  const { theme, rootElement } = themeEnvironment({}, true);
  assert.doesNotThrow(() => theme.applyThemeAtStartup());
  assert.equal(rootElement.classList.contains('light'), true);
  theme.toggleThemeMode();
  assert.equal(rootElement.classList.contains('dark'), true);
  theme.toggleThemeMode();
  assert.equal(rootElement.classList.contains('light'), true);
});

test('mode switches preserve configured whitelabel brand', () => {
  const { theme, styles } = themeEnvironment({ stakex_brand_theme: JSON.stringify({ '--brand-primary': '#a52e46' }) });
  theme.applyThemeAtStartup();
  theme.setThemeMode('dark');
  theme.setThemeMode('light');
  assert.equal(styles.get('--brand-primary'), '#a52e46');
});

test('malformed saved brand falls back without blocking startup', () => {
  const { theme, styles } = themeEnvironment({ stakex_brand_theme: '{bad json' });
  theme.applyThemeAtStartup();
  assert.equal(styles.get('--brand-primary'), '#2460EB');
});

test('server-side theme lookup and initialization do not require a DOM', () => {
  const theme = loader()('src/lib/theme.ts');
  assert.equal(theme.getThemeMode(), 'light');
  assert.doesNotThrow(() => theme.applyThemeAtStartup());
  assert.doesNotThrow(() => theme.toggleThemeMode());
});

test('legacy dark-only whitelabel palettes cannot force the light mode dark', () => {
  const environment = themeEnvironment();
  environment.theme.setThemeMode('light');
  const apply = settingsTheme(environment);
  apply({ whitelabelTheme: { primary: '#a52e46', bgPage: '#090909', textPrimary: '#ffffff', border: '#333333' } });
  assert.equal(environment.styles.get('--background'), '#F4F6FA');
  assert.equal(environment.styles.get('--text'), '#18243A');
  assert.equal(environment.styles.get('--brand-primary'), '#a52e46');
});

test('configured whitelabel light and dark palettes track the selected mode', () => {
  const environment = themeEnvironment();
  const apply = settingsTheme(environment);
  const parsed = { whitelabelTheme: { primary: '#a52e46', light: { bgPage: '#faf5f5', textPrimary: '#201010' }, dark: { bgPage: '#201010', textPrimary: '#faf5f5' } } };
  environment.theme.setThemeMode('dark');
  apply(parsed);
  assert.equal(environment.styles.get('--background'), '#201010');
  assert.equal(environment.styles.get('--text'), '#faf5f5');
  environment.theme.setThemeMode('light');
  apply(parsed);
  assert.equal(environment.styles.get('--background'), '#faf5f5');
  assert.equal(environment.styles.get('--text'), '#201010');
  assert.equal(environment.styles.get('--brand-primary'), '#a52e46');
});

test('legacy dark palette remains available when dark is explicitly selected', () => {
  const environment = themeEnvironment();
  environment.theme.setThemeMode('dark');
  settingsTheme(environment)({ whitelabelTheme: { bgPage: '#090909', textPrimary: '#ffffff' } });
  assert.equal(environment.styles.get('--background'), '#090909');
  assert.equal(environment.styles.get('--text'), '#ffffff');
});

test('applyTheme hands the player theme to applyPlayerTheme, even without a legacy whitelabel theme', () => {
  const environment = themeEnvironment();
  const apply = settingsTheme(environment);
  const playerTheme = { colors: { action: '#1D4ED8' } };
  apply({ whitelabelTheme: null, playerTheme });
  apply({ playerTheme: null });
  apply({});
  assert.deepEqual(apply.playerThemeCalls, [playerTheme, null, undefined]);
});

test('index.html paints the mode theme.ts will apply, before any script loads', () => {
  const html = fs.readFileSync(path.join(root, 'index.html'), 'utf8');
  assert.match(html, /<html[^>]+class="light"/);
  const inline = html.match(/<script>([\s\S]*?)<\/script>/)?.[1];
  assert.ok(inline, 'index.html has the first-paint script');
  const version = fs.readFileSync(path.join(root, 'src/lib/theme.ts'), 'utf8').match(/THEME_MODE_VERSION = '(\d+)'/)[1];
  const picked = (mode, v = version) => ({ stakex_theme_mode: mode, stakex_theme_mode_version: v });
  const site = mode => ({ stakex_theme_site_default: mode });
  const cases = [{}, site('dark'), site('light'), site('system'), picked('dark'), picked('light'), { ...picked('light'), ...site('dark') },
    { ...picked('dark'), ...site('light') }, picked('dark', '2'), { ...picked('dark', '2'), ...site('dark') }, { ...picked('automatic'), ...site('dark') }];
  for (const blocked of [false, true]) {
    for (const saved of cases) {
      const documentElement = { className: 'light', style: { colorScheme: 'light' } };
      const localStorage = { getItem(key) { if (blocked) throw new Error('Storage unavailable'); return saved[key] ?? null; } };
      vm.runInNewContext(inline, { window: { localStorage }, document: { documentElement } });
      const expected = themeEnvironment(saved, blocked).theme.getThemeMode();
      assert.equal(documentElement.className, expected, `${JSON.stringify(saved)} blocked=${blocked}`);
      assert.equal(documentElement.style.colorScheme, expected);
    }
  }
});

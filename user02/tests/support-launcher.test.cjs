// The floating live chat button (ui-shared SupportChat through PlayerSupportChat). Owner 2026-12-16: a click on it
// opens two options beside it, Live Chat and WhatsApp (the tenant's WhatsApp support number, as in the footer).
const test = require('node:test');
const assert = require('node:assert/strict');
const { JSDOM } = require('jsdom');
const dom = new JSDOM('<!doctype html><html><body></body></html>', { url: 'http://localhost/' });
Object.defineProperties(globalThis, {
  window: { configurable: true, value: dom.window }, document: { configurable: true, value: dom.window.document },
  navigator: { configurable: true, value: dom.window.navigator }, HTMLElement: { configurable: true, value: dom.window.HTMLElement },
  Event: { configurable: true, value: dom.window.Event }, CustomEvent: { configurable: true, value: dom.window.CustomEvent },
});
dom.window.HTMLDialogElement.prototype.showModal = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.show = function () { this.open = true; };
dom.window.HTMLDialogElement.prototype.close = function () { this.open = false; };
dom.window.matchMedia = query => ({ matches: false, media: query, addEventListener() {}, removeEventListener() {} });
const React = require('react');
const { MemoryRouter } = require('react-router-dom');
const { cleanup, fireEvent, render, waitFor, within } = require('@testing-library/react');
const { loader } = require('./load-source.cjs');

function spy() { const fn = (...args) => { fn.calls.push(args); }; fn.calls = []; return fn; }

function launcher({ whatsapp = '+91 98765-43210', chatEnabled = true } = {}) {
  const openAuthModal = spy();
  const client = {
    publicStatus: async () => ({ settings: { enabled: chatEnabled, title: 'Live support' } }),
    request: async () => { throw new Error('signed out'); },
    connect: () => () => {},
    image: async () => { throw new Error('no image'); },
  };
  const stubs = {
    '@/lib/auth': { useAuth: () => ({ isAuthenticated: false, user: null, openAuthModal, logout() {} }) },
    '@/lib/tokenService': { tokenService: { getToken: () => null } },
    '@/lib/whitelabel': { getWhitelabelId: () => 'tenant-a' },
    '@/hooks/useAppSettings': { useAppIdentity: () => ({ whatsappSupportPhone: whatsapp }) },
    '../../../ui-shared/support/client': { createSupportClient: () => client, supportEndpoint: value => value },
  };
  const globals = {
    window: dom.window, document: dom.window.document, Event: dom.window.Event, CustomEvent: dom.window.CustomEvent,
    URLSearchParams: dom.window.URLSearchParams, setTimeout, clearTimeout, setInterval, clearInterval,
  };
  const PlayerSupportChat = loader(stubs, globals)('src/components/PlayerSupportChat.tsx').default;
  const view = render(React.createElement(MemoryRouter, null, React.createElement(PlayerSupportChat)));
  return { ...view, openAuthModal };
}
test.afterEach(() => { cleanup(); document.body.innerHTML = ''; document.body.style.overflow = ''; });

test('the chat button opens Live Chat and WhatsApp beside it, each with its icon (owner 2026-12-16)', async () => {
  const view = launcher();
  const button = await waitFor(() => view.getByRole('button', { name: 'Contact support' }));
  assert.equal(button.getAttribute('aria-expanded'), 'false');
  assert.equal(view.queryByRole('group', { name: 'Support options' }), null, 'the options stay closed until the button is clicked');
  fireEvent.click(button);
  assert.equal(button.getAttribute('aria-expanded'), 'true');
  const options = view.getByRole('group', { name: 'Support options' });
  const chat = await waitFor(() => within(options).getByRole('button', { name: 'Live Chat' }));
  const whatsapp = within(options).getByRole('link', { name: 'WhatsApp' });
  assert.equal(whatsapp.getAttribute('href'), 'https://wa.me/919876543210', 'the footer rule: digits only');
  assert.equal(whatsapp.getAttribute('target'), '_blank');
  assert.match(whatsapp.getAttribute('rel'), /noopener/);
  assert.ok(chat.querySelector('svg') && whatsapp.querySelector('svg'), 'each option shows its icon');
  assert.deepEqual([...options.querySelectorAll('button, a')].map(node => node.textContent.trim()), ['Live Chat', 'WhatsApp']);
  fireEvent.click(chat);
  assert.deepEqual(view.openAuthModal.calls, [['login']], 'Live Chat opens the chat (sign-in first when signed out)');
  assert.equal(view.queryByRole('group', { name: 'Support options' }), null, 'picking an option closes them');
  assert.equal(button.getAttribute('aria-expanded'), 'false');
});

test('Escape, a second click and a click outside close the options; Escape gives focus back to the button', async () => {
  const view = launcher();
  const button = await waitFor(() => view.getByRole('button', { name: 'Contact support' }));
  fireEvent.click(button);
  assert.ok(view.getByRole('group', { name: 'Support options' }));
  button.focus();
  fireEvent.keyDown(document, { key: 'Escape' });
  assert.equal(view.queryByRole('group', { name: 'Support options' }), null);
  assert.equal(document.activeElement, button);
  fireEvent.click(button);
  fireEvent.click(button);
  assert.equal(view.queryByRole('group', { name: 'Support options' }), null, 'the button toggles them');
  fireEvent.click(button);
  fireEvent.pointerDown(document.body);
  assert.equal(view.queryByRole('group', { name: 'Support options' }), null, 'a click elsewhere closes them');
});

test('without a WhatsApp number (or with fewer than 8 digits) the button opens the chat straight away, as before', async () => {
  for (const whatsapp of [null, '', '12345']) {
    const view = launcher({ whatsapp });
    const button = await waitFor(() => view.getByRole('button', { name: 'Open live chat' }));
    fireEvent.click(button);
    assert.deepEqual(view.openAuthModal.calls, [['login']], String(whatsapp));
    assert.equal(view.queryByRole('group', { name: 'Support options' }), null);
    view.unmount();
  }
});

test('with live chat switched off the button stays for WhatsApp alone', async () => {
  const view = launcher({ chatEnabled: false });
  const button = await waitFor(() => view.getByRole('button', { name: 'Contact support' }));
  await new Promise(resolve => setTimeout(resolve, 0));
  fireEvent.click(button);
  const options = view.getByRole('group', { name: 'Support options' });
  assert.equal(within(options).queryByRole('button', { name: 'Live Chat' }), null);
  assert.equal(within(options).getByRole('link', { name: 'WhatsApp' }).getAttribute('href'), 'https://wa.me/919876543210');
});

// Owner 2026-12-16 ("icon center me hone chaiye"): on desktop design-a.css shows the button again after
// panel-refresh.css hid it. It must keep the shared button's inline-flex (centred), not inline-block, or the glyph sits
// at the left edge.
test('the desktop rule that shows the chat button keeps its glyph centred', () => {
  const css = require('node:fs').readFileSync(require('node:path').resolve(__dirname, '../src/styles/design-a.css'), 'utf8');
  const rule = /\.gw-support-widget > \.gw-chat-launcher \{([^}]*)\}/.exec(css);
  assert.equal(Boolean(rule), true, 'design-a.css shows the launcher on desktop');
  assert.match(rule[1], /display:\s*inline-flex/);
});

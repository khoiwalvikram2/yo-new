// The floating live chat button (ui-shared SupportChat through PlayerSupportChat). Owner 2026-12-28: a click on it
// opens live chat straight away; user02 no longer offers WhatsApp beside it (the footer strip still links WhatsApp).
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

// Owner 2026-12-28 ("sirf ek hi option ... live chat wale button pr click kre to direct live chat open ho jana chahiye"):
// the button is live chat only. A WhatsApp number no longer adds a menu beside it; the footer keeps its WhatsApp link.
test('a click on the chat button opens live chat straight away, with or without a WhatsApp number (owner 2026-12-28)', async () => {
  for (const whatsapp of ['+91 98765-43210', null, '', '12345']) {
    const view = launcher({ whatsapp });
    const button = await waitFor(() => view.getByRole('button', { name: 'Open live chat' }));
    assert.equal(button.getAttribute('aria-haspopup'), 'dialog', String(whatsapp));
    fireEvent.click(button);
    assert.deepEqual(view.openAuthModal.calls, [['login']], 'live chat opens at once (sign-in first when signed out): ' + whatsapp);
    assert.equal(view.queryByRole('group', { name: 'Support options' }), null, 'no options menu: ' + whatsapp);
    assert.equal(document.querySelector('a[href^="https://wa.me/"]'), null, 'no WhatsApp option: ' + whatsapp);
    assert.equal(view.queryByText('WhatsApp'), null);
    view.unmount();
  }
});

test('with live chat switched off there is no floating button, even with a WhatsApp number', async () => {
  const view = launcher({ chatEnabled: false });
  await new Promise(resolve => setTimeout(resolve, 0));
  await new Promise(resolve => setTimeout(resolve, 0));
  assert.equal(document.querySelector('.gw-chat-launcher'), null);
  assert.equal(document.querySelector('a[href^="https://wa.me/"]'), null);
  view.unmount();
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

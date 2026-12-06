// Components of the owner panel stylesheet: type, cards, buttons, badges, notices,
// forms, tables, disclosure, dialogs and toasts. Every colour is a token from
// design-tokens.ts, so the light and dark themes share these rules.
export const COMPONENTS_CSS = `
* { box-sizing: border-box; }
body { margin: 0; background: var(--bg); color: var(--ink); font: 15px/1.55 var(--font);
  background-image: radial-gradient(ellipse 90% 45% at 50% -12%, var(--accent-soft), transparent 70%);
  background-attachment: fixed; -webkit-text-size-adjust: 100%; -webkit-font-smoothing: antialiased; }
h1, h2, h3, h4 { margin: 0; line-height: 1.22; color: var(--ink); letter-spacing: -.02em; }
h3 { font-size: 16.5px; font-weight: 700; margin-bottom: 10px; }
h4 { font-size: 14px; font-weight: 650; margin: 16px 0 8px; }
p { margin: 0 0 10px; }
p:last-child { margin-bottom: 0; }
.page-head { margin: 2px 0 24px; padding-bottom: 16px; border-bottom: 1px solid var(--line); }
.page-head h2 { font-size: 28px; font-weight: 750; letter-spacing: -.03em; margin-bottom: 6px; }
.page-head p { color: var(--ink-2); margin: 0; max-width: 64ch; font-size: 14.5px; }
.inbox-head { padding-bottom: 0; border-bottom: 0; }
.inbox-head h2 { margin-bottom: 0; }
.muted { color: var(--ink-2); }
.small { font-size: 13px; }
.row { display: flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.between { justify-content: space-between; }
.stack > * + * { margin-top: 12px; }
.lead { font-size: 16px; margin: 0 0 6px; }
.sub-title { font-size: 12.5px; font-weight: 700; text-transform: uppercase; letter-spacing: .04em; color: var(--ink-2); margin: 16px 0 8px; }
section, .card { background: var(--surface); border: 1px solid var(--line); border-radius: var(--r);
  padding: 20px 22px; margin-bottom: 18px; box-shadow: var(--shadow), inset 0 1px 0 rgb(255 255 255 / .04); }
section:last-child { margin-bottom: 0; }
a { color: var(--accent); font-weight: 600; text-underline-offset: 3px; }

button, .button { font: inherit; font-size: 14px; font-weight: 600; display: inline-flex; align-items: center;
  justify-content: center; gap: 8px; min-height: var(--touch); padding: 8px 16px; border-radius: var(--r-sm);
  border: 1px solid var(--line-strong); background: var(--surface); color: var(--ink); cursor: pointer;
  transition: background-color .15s var(--ease), border-color .15s var(--ease), color .15s var(--ease), transform .1s var(--ease), box-shadow .15s var(--ease); }
button:hover:not(:disabled) { background: var(--surface-2); border-color: var(--ink-2); }
button:active:not(:disabled) { transform: scale(.985); }
button.primary { background: var(--accent); border-color: var(--accent); color: var(--accent-ink);
  box-shadow: 0 2px 8px -2px rgb(0 0 0 / .28), inset 0 1px 0 rgb(255 255 255 / .22); }
button.primary:hover:not(:disabled) { background: var(--accent-hover); border-color: var(--accent-hover); }
button.danger { color: var(--bad); border-color: var(--bad-line); background: transparent; }
button.danger:hover:not(:disabled) { background: var(--bad-bg); border-color: var(--bad); }
button.quiet { background: transparent; border-color: transparent; color: var(--accent); }
button.quiet:hover:not(:disabled) { background: var(--accent-soft); border-color: transparent; }
button.active { border-color: var(--accent); box-shadow: inset 0 0 0 1px var(--accent); }
/* A disabled control keeps its colour family and readable text; it is only dimmed
   and loses the pointer, so it still reads as the same button. */
button:disabled { opacity: .62; cursor: not-allowed; }
button.primary:disabled { background: var(--surface-2); border-color: var(--line-strong); color: var(--ink-2); opacity: 1; box-shadow: none; }
.icon { width: 20px; height: 20px; flex: none; fill: none; stroke: currentColor; stroke-width: 2;
  stroke-linecap: round; stroke-linejoin: round; }
:focus-visible { outline: 3px solid var(--focus); outline-offset: 2px; }

.badge { display: inline-flex; align-items: center; gap: 6px; min-height: 26px; padding: 2px 10px;
  border-radius: var(--r-pill); font-size: 12.5px; font-weight: 600; white-space: nowrap;
  background: var(--surface-2); color: var(--ink-2); border: 1px solid var(--line); }
.badge .icon { width: 14px; height: 14px; stroke-width: 2.4; }
.badge.count { background: var(--accent); color: var(--accent-ink); border-color: transparent; font-variant-numeric: tabular-nums; }
.badge.info { background: var(--accent-soft); color: var(--accent-soft-ink); border-color: transparent; }
.badge.warn { background: var(--warn-bg); color: var(--warn); border-color: transparent; }
.badge.bad { background: var(--bad-bg); color: var(--bad); border-color: transparent; }
.badge.good { background: var(--ok-bg); color: var(--ok); border-color: transparent; }
.live-dot { width: 8px; height: 8px; border-radius: 50%; background: currentColor; display: inline-block; }

.notice { display: flex; gap: 10px; align-items: flex-start; border-radius: var(--r-sm); padding: 12px 14px;
  border: 1px solid var(--line); background: var(--surface-2); color: var(--ink); margin-bottom: 14px; }
.notice .icon { width: 18px; height: 18px; margin-top: 1px; }
.notice-body { flex: 1; min-width: 0; }
.notice-body > * + * { margin-top: 8px; }
.notice.warn { background: var(--warn-bg); color: var(--ink); border-color: transparent; }
.notice.warn .icon { color: var(--warn); }
.notice.bad { background: var(--bad-bg); color: var(--ink); border-color: transparent; }
.notice.bad .icon { color: var(--bad); }
.notice.good { background: var(--ok-bg); color: var(--ink); border-color: transparent; }
.notice.good .icon { color: var(--ok); }

.item { display: flex; flex-direction: column; gap: 8px; padding: 16px 0; border-top: 1px solid var(--line); }
.item:first-child { border-top: 0; padding-top: 0; }
.item.request { border: 1px solid var(--line); border-top-width: 1px; border-left: 4px solid var(--line-strong);
  border-radius: var(--r); padding: 16px; margin-bottom: 12px; background: var(--surface); box-shadow: var(--shadow); }
.item.request:last-child { margin-bottom: 0; }
.item > p, .request-head + p { margin: 0; }
.request-actions + p { margin-top: 2px; }
.lead { margin: 0; }
.item.request[data-risk="look"] { border-left-color: var(--accent); }
.item.request[data-risk="small"] { border-left-color: var(--ok); }
.item.request[data-risk="big"] { border-left-color: var(--warn); }
.item.request[data-risk="destructive"] { border-left-color: var(--bad); }
.request-head { display: flex; flex-wrap: wrap; gap: 8px; align-items: center; justify-content: space-between; }
.request-meta { color: var(--ink-2); font-size: 13px; margin: 0; }
.request-actions { display: flex; flex-wrap: wrap; gap: 8px; margin-top: 4px; }
.command { font-family: var(--mono); font-size: 15px; font-weight: 600; color: var(--ink); background: var(--surface-2);
  border: 1px solid var(--line); border-radius: var(--r-sm); padding: 2px 8px; word-break: break-word; }
.command-line { margin: 0; }
.plain-list { margin: 0; padding-left: 20px; }
.plain-list li + li { margin-top: 8px; }

/* Needs you: one list of cards under one heading each. The cards carry the only
   border, so nothing sits inside a bordered container. */
.group { margin-bottom: 24px; }
.group:last-child { margin-bottom: 0; }
.group + .group { margin-top: 24px; }
.group-title { display: flex; align-items: center; gap: 8px; font-size: 16px; margin-bottom: 12px; }
.approval-title { font-size: 21px; margin: 12px 0 8px; }
.update-meta { margin-bottom: 10px; }
.request-list { display: flex; flex-direction: column; gap: 12px; }
.workspace-sections { display: grid; min-width: 0; gap: 24px; }
.workspace-sections > .group, .workspace-sections > section { margin-block: 0; }
.workspace-secret-form { display: grid; min-width: 0; gap: 12px; }
.workspace-secret-retention { display: grid; gap: 8px; }
.item.request-card, .request-card { display: flex; flex-direction: column; gap: 10px; padding: 18px 20px; margin: 0;
  background: var(--surface); border: 1px solid var(--line); border-left: 4px solid var(--line-strong);
  border-radius: var(--r); box-shadow: var(--shadow), inset 0 1px 0 rgb(255 255 255 / .04);
  transition: border-color .15s var(--ease), transform .15s var(--ease), box-shadow .15s var(--ease); }
.item.request-card:hover, .request-card:hover { border-color: var(--line-strong); }
.item.request-card { padding-top: 18px; }
.item.request-card[data-risk="look"] { border-left-color: var(--accent); }
.item.request-card[data-risk="small"] { border-left-color: var(--ok); }
.item.request-card[data-risk="big"] { border-left-color: var(--warn); }
.item.request-card[data-risk="destructive"] { border-left-color: var(--bad); }
.assistant-tag { display: inline-flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 650; color: var(--ink-2); }
.assistant-tag .icon { width: 18px; height: 18px; color: var(--accent); }

/* Approval rows in Needs you. The risk badge is the only coloured status. */
.item.request-card.approval-card { gap: 14px; padding: clamp(14px, 3vw, 22px); border-left: 1px solid var(--line); }
.approval-card .request-head { align-items: flex-start; gap: 8px 16px; }
.approval-card-heading { min-width: 0; }
.approval-card-heading h4 { font-size: 19px; font-weight: 700; margin: 0; overflow-wrap: anywhere; }
.approval-card-origin { column-gap: 8px; margin-top: 6px; }
.approval-card-host { font-size: 13.5px; overflow-wrap: anywhere; }
.approval-card .command-block { margin: 0; padding: 10px 12px; box-shadow: none; }
.approval-card .cmd-line { gap: 2px 6px; }
:is(.approval-card, .approval-review) .cmd-line::before { content: none; }
:is(.approval-card, .approval-review) .cmd-tok { padding-inline: 0; color: var(--ink); }
:is(.approval-card, .approval-review) .cmd-bin { color: var(--accent); }
:is(.approval-card, .approval-review) :is(.cmd-flag, .cmd-key) { color: var(--ink-2); }
:is(.approval-card, .approval-review) .cmd-url { color: var(--accent); }
.approval-context dl { gap: 4px 12px; }
.approval-context dt { font-size: 13px; font-weight: 600; }
.approval-context dd, .approval-context p { white-space: pre-wrap; overflow-wrap: anywhere; margin: 0; }
.approval-context .approval-context-label { margin-bottom: 6px; font-size: 13px; font-weight: 700; }
.approval-context-label span { color: var(--ink-2); font-weight: 400; }
.approval-review .approval-context { margin: 14px 0; padding-top: 12px; border-top: 1px solid var(--line); }
.approval-card-footer { display: flex; flex-wrap: wrap; align-items: center; justify-content: space-between;
  gap: 8px 16px; border-top: 1px solid var(--line); padding-top: 12px; }
.approval-card-footer .request-actions { margin-top: 0; }

.chips { display: flex; flex-wrap: wrap; gap: 6px; }
.chip { font-family: var(--mono); font-size: 13px; padding: 4px 10px; border-radius: var(--r-pill); background: var(--surface-2);
  border: 1px solid var(--line); word-break: break-all; }
.command-block { background: var(--bg); border: 1px solid var(--line); border-radius: var(--r-sm);
  padding: 13px 16px; box-shadow: inset 0 2px 6px rgb(0 0 0 / .16); }
.cmd-line { display: flex; flex-wrap: wrap; align-items: baseline; gap: 3px 6px; font-family: var(--mono);
  font-size: 13.5px; line-height: 1.65; overflow-wrap: anywhere; }
.cmd-line::before { content: "$"; color: var(--ink-2); opacity: .7; margin-right: 4px; user-select: none; font-weight: 700; }
.cmd-item { display: inline; max-width: 100%; }
.cmd-tok { border-radius: 4px; padding: 1px 3px; transition: background-color .12s var(--ease); }
.cmd-tok:hover { background: var(--accent-soft); }
.cmd-bin { color: var(--accent); font-weight: 700; }
.cmd-sub { color: var(--ink); font-weight: 650; }
.cmd-flag { color: var(--warn); font-weight: 600; }
.cmd-key { color: var(--untrusted); font-weight: 600; }
.cmd-val { color: var(--ink); }
.cmd-url { color: var(--accent); text-decoration: underline; text-decoration-style: dotted; text-underline-offset: 2px; }
.cmd-path { color: var(--ok); }
.cmd-arg { color: var(--ink); }
.cmd-empty { color: var(--ink-2); font-style: italic; }
.untrusted { border: 1px dashed var(--untrusted); background: var(--untrusted-bg); border-radius: var(--r-sm); padding: 12px 14px; }
.untrusted .label { color: var(--untrusted); font-weight: 700; font-size: 12px; text-transform: uppercase; letter-spacing: .04em; }
.untrusted p { white-space: pre-wrap; word-break: break-word; margin: 6px 0 0; }

details { margin-top: 10px; }
details > summary { cursor: pointer; list-style: none; color: var(--accent); font-weight: 600; min-height: 44px;
  display: inline-flex; align-items: center; gap: 8px; border-radius: 6px; }
details > summary::-webkit-details-marker { display: none; }
details > summary::after { content: ""; width: 7px; height: 7px; border-right: 2px solid currentColor;
  border-bottom: 2px solid currentColor; transform: rotate(45deg) translateY(-2px); transition: transform .15s var(--ease); }
details[open] > summary::after { transform: rotate(225deg) translateY(-2px); }
details[open] > summary { margin-bottom: 8px; }
.details, .advanced { margin-top: 12px; }
.more-options > summary { margin-top: 2px; }
.option-row { display: grid; gap: 4px; }
.option-row > button { justify-self: start; }
.why { margin-top: 6px; }

table { width: 100%; border-collapse: collapse; font-size: 14px; }
th, td { text-align: left; padding: 12px 8px; border-bottom: 1px solid var(--line); vertical-align: top; }
th { color: var(--ink-2); font-weight: 600; font-size: 12.5px; }
td .why { font-size: 14px; }

code, .mono { font-family: var(--mono); font-size: 13.5px; word-break: break-all; }
pre.copy { font-family: var(--mono); font-size: 13px; background: var(--surface-2); border: 1px solid var(--line);
  border-radius: var(--r-sm); padding: 12px; white-space: pre-wrap; word-break: break-all; margin: 8px 0; }
dl { display: grid; grid-template-columns: max-content minmax(0, 1fr); gap: 10px 18px; margin: 0; align-items: baseline; }
dt { color: var(--ink-2); font-size: 14px; }
dd { margin: 0; word-break: break-word; }

.field + .field { margin-top: 14px; }
label { display: block; font-weight: 600; font-size: 14px; margin-bottom: 6px; color: var(--ink); }
label .hint { font-weight: 400; color: var(--ink-2); }
input, select, textarea { font: inherit; font-size: 16px; width: 100%; min-height: var(--touch); padding: 10px 13px;
  border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--bg); color: var(--ink);
  transition: border-color .15s var(--ease), background-color .15s var(--ease), box-shadow .15s var(--ease); }
input:focus, select:focus, textarea:focus { background: var(--surface); border-color: var(--accent);
  box-shadow: 0 0 0 3px var(--accent-soft); }
input[type="radio"], input[type="checkbox"] { width: 20px; height: 20px; min-height: 20px; margin: 0; accent-color: var(--accent); }
textarea { min-height: 120px; font-family: var(--mono); font-size: 14px; }
textarea.masked { -webkit-text-security: disc; text-security: disc; }
fieldset { border: 1px solid var(--line); border-radius: var(--r-sm); padding: 12px 14px; margin: 14px 0 0; }
legend { font-weight: 650; padding: 0 6px; }

/* Radio rows: the control and its words side by side, the whole row tappable. */
.radio-group { display: flex; flex-direction: column; gap: 10px; margin-top: 8px; }
.radio-row { display: flex; gap: 12px; align-items: flex-start; min-height: var(--touch); margin: 0; padding: 14px;
  border: 1px solid var(--line-strong); border-radius: var(--r-sm); background: var(--surface); color: var(--ink);
  font-weight: 500; cursor: pointer; }
.radio-row:hover { background: var(--surface-2); }
.radio-row input { margin-top: 3px; flex: none; }
.radio-row.selected { border-color: var(--accent); background: var(--accent-soft);
  box-shadow: inset 0 0 0 1px var(--accent); }
.radio-text { display: flex; flex-direction: column; min-width: 0; }
.radio-title { font-size: 15px; font-weight: 650; color: var(--ink); }
.radio-detail { font-size: 13.5px; color: var(--ink-2); margin-top: 2px; font-weight: 400; }
.check-row { display: flex; gap: 12px; align-items: center; min-height: var(--touch); margin: 0; padding: 6px 4px;
  font-weight: 500; font-size: 15px; cursor: pointer; }
.check-row input { flex: none; }
.copy-control { display: inline-flex; flex-wrap: wrap; gap: 10px; align-items: center; }
.plain-steps { margin: 0; padding-left: 20px; }
.plain-steps > li + li { margin-top: 12px; }
.plain-steps .copy { margin-top: 8px; }
.removed-list { margin-top: 16px; }
.removed-list h4 { margin-top: 0; }
.assistant-card .assistant-name { font-size: 16px; font-weight: 700; color: var(--ink); }
.assistant-card .assistant-tag { font-size: 16px; color: var(--ink); }

.context-switcher { margin-bottom: 16px; padding: 12px 14px; background: var(--surface); border: 1px solid var(--line);
  border-radius: var(--r); }
.context-switcher label { margin: 0; }
.context-switcher select { width: auto; flex: 1 1 200px; max-width: 100%; }

.empty { text-align: center; padding: 28px 12px; }
.empty .empty-mark { width: 56px; height: 56px; border-radius: 50%; background: var(--ok-bg); color: var(--ok);
  display: grid; place-items: center; margin: 0 auto 14px; }
.empty .empty-mark .icon { width: 28px; height: 28px; }
.empty h3 { margin-bottom: 6px; font-size: 18px; }
.empty p { color: var(--ink-2); max-width: 46ch; margin: 0 auto; }
.empty .row { justify-content: center; margin-top: 16px; }

.owner-dialog { position: fixed; inset: auto 0 0; margin: 0 auto; color: var(--ink);
  background: var(--surface); border: 1px solid var(--line); border-radius: 18px 18px 0 0;
  padding: 10px 20px calc(20px + env(safe-area-inset-bottom)); width: 100%; max-width: 580px; max-height: 90dvh;
  overflow: auto; overscroll-behavior: contain; box-shadow: 0 -10px 40px rgb(0 0 0 / .25); }
.owner-dialog::backdrop { background: rgb(8 12 20 / .62); }
.owner-dialog::before { content: ""; display: block; width: 40px; height: 4px; border-radius: 4px;
  background: var(--line-strong); margin: 0 auto 14px; }
.owner-dialog h2 { font-size: 22px; margin-bottom: 10px; }
.update-dialog > p { margin: 0 0 18px; }
.update-confirm { display: grid; gap: 16px; }
.update-confirm label { margin: 0; }
.update-package-hash { overflow-wrap: anywhere; }
.update-dialog-actions { display: flex; flex-wrap: wrap; gap: 10px; padding-top: 4px; }
@media (max-width: 719px) {
  .owner-dialog.update-dialog { width: calc(100% - 24px);
    inset-block-end: 10px; border-radius: 18px; padding-inline: 16px; }
  .update-dialog-actions > button { flex: 1 1 115px; }
}
@media (min-width: 720px) {
  .owner-dialog { inset: 0; margin: auto; height: fit-content; border-radius: var(--r-lg); padding: 24px; }
  .owner-dialog::before { display: none; }
}

.toast { position: fixed; left: 12px; right: 12px; bottom: calc(var(--tabbar-h) + env(safe-area-inset-bottom) + 8px);
  z-index: 40; max-width: 560px; margin: 0 auto; display: flex; gap: 12px; align-items: center;
  justify-content: space-between; background: var(--ink); color: var(--bg); border-radius: var(--r); padding: 12px 12px 12px 16px;
  box-shadow: 0 10px 30px rgb(0 0 0 / .25); }
.toast p { margin: 0; font-size: 15px; font-weight: 550; }
.toast button { min-height: 44px; background: transparent; color: var(--bg); border-color: transparent; }
.toast button:hover:not(:disabled) { background: rgb(128 128 128 / .2); }
@media (min-width: 900px) { .toast { bottom: 24px; } }

/* A machine's inventory name inside a sentence: one chip, the same on every screen. */
.machine { display: inline-block; font-family: var(--mono); font-size: .88em; line-height: 1.45; padding: 1px 7px;
  margin: 0 1px; border-radius: 6px; background: var(--surface-2); border: 1px solid var(--line);
  color: var(--ink); white-space: nowrap; font-weight: 600; vertical-align: baseline; }
.assistant-id { color: var(--ink-2); font-weight: 500; font-size: 14px; word-break: break-all; }
.plain-list-bare { list-style: none; margin: 0; padding: 0; }
.wizard-step { font-size: 13px; font-weight: 650; color: var(--ink-2); margin: 0 0 2px; }
.wizard-title { font-size: 17px; margin-bottom: 8px; }

/* Intents: one row per decision, the status word on the right, the rest under it. */
.intent-row { display: flex; flex-direction: column; gap: 6px; padding: 12px 0; border-top: 1px solid var(--line); }
.intent-row:first-child { border-top: 0; padding-top: 4px; }
.intent-row .why { margin-top: 0; }

/* Pairing: one code, large and centred, with the time left under it, like a phone
   pairing screen. The code is set in the monospace face so each character is clear. */
.pair-card { text-align: center; background: var(--surface-2); border: 1px solid var(--line-strong);
  border-radius: var(--r); padding: 20px 16px; }
.pair-title { font-size: 14px; font-weight: 650; color: var(--ink-2); margin: 0 0 10px; }
.pair-code { font-family: var(--mono); font-size: 34px; font-weight: 700; line-height: 1.2; letter-spacing: .1em;
  color: var(--ink); margin: 0; word-break: keep-all; user-select: all; }
.pair-timer { font-size: 14px; font-weight: 600; color: var(--ink-2); margin: 10px 0 0; }
.pair .copy { font-size: 14px; }
@media (max-width: 480px) { .pair-code { font-size: clamp(24px, 9vw, 30px); letter-spacing: .06em; } }

.sr-only { position: absolute; width: 1px; height: 1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; }

.app-settings { container: app-settings / inline-size; }
.app-setting {
  display: grid; grid-template-columns: auto minmax(0, 1fr);
  column-gap: .75rem; row-gap: .75rem; align-items: start;
  padding-block: 1rem;
}
.app-setting + .app-setting { border-block-start: 1px solid var(--line); }
.app-setting:last-child { padding-block-end: 0; }
.app-setting-icon {
  display: grid; place-items: center; inline-size: 2.5rem; block-size: 2.5rem;
  border-radius: var(--r-sm); background: var(--accent-soft); color: var(--accent-soft-ink);
}
.app-setting-heading { display: flex; flex-wrap: wrap; gap: .3rem .6rem; align-items: center; }
.app-setting-heading h4 { margin: 0; font-size: .9375rem; text-wrap: balance; }
.app-setting-copy p { margin: .25rem 0 0; color: var(--ink-2); font-size: .875rem; text-wrap: pretty; }
.app-setting-action { grid-column: 2; }
.app-setting-action button { inline-size: 100%; min-block-size: 44px; }
.app-setting-feedback { grid-column: 1 / -1; }
.app-setting-feedback .notice { margin: 0; }
@container app-settings (min-width: 36rem) {
  .app-setting { grid-template-columns: auto minmax(0, 1fr) auto; align-items: center; }
  .app-setting-action { grid-column: 3; }
  .app-setting-action button { inline-size: auto; }
}
`;
